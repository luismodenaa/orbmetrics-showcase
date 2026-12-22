"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CreditCard, Percent, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import {
  fetchCompanies,
  fetchMarketplaceAccounts,
  fetchMarketplaceAdsConnections,
  type CompanySummary,
  type MarketplaceAccountSummary,
  type MarketplaceAdsConnectionUserStatus,
  type MarketplaceCode,
} from "@/lib/api/marketplace-resources";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { useAuthStore } from "@/store/auth.store";
import { DashboardLoadErrorState } from "../_components/dashboard-load-error-state";
import { DashboardFilterSearchInput } from "../_components/dashboard-filter-search-input";
import { DashboardFilterSelect } from "../_components/dashboard-filter-select";
import { FilterToolbar } from "../_components/filter-toolbar";
import { PageHeader } from "../_components/page-header";
import type { RowAction } from "../_components/row-actions-menu";
import {
  ConnectionDrawer,
  ManageCompaniesLink,
  MARKETPLACES,
  MarketplaceConnectionsEmptyFilters,
  MarketplaceConnectionsEmptyState,
  MarketplaceConnectionsSkeleton,
  MarketplaceSection,
  ShopeeAdsConnectionControl,
  ShopeeAdsPreflightDrawer,
  filterAndSortMarketplaceAccounts,
  parseConnectionCallback,
  requiresInitialTaxSetup,
  resolveAdsCallbackAccountId,
  type ConnectionCallbackFeedback,
} from "./_components/marketplace-connections";
import {
  TaxConfigDrawer,
  getBreakdownTotal,
  parsePercentInput,
  usesTaxBreakdown,
  type TaxConfigForm,
  type TaxRegime,
} from "./_components/tax-config-drawer";
import { useShopeeAdsStatusPolling } from "./_hooks/use-shopee-ads-status-polling";

const SHOPEE_ADS_ENABLED =
  process.env.NEXT_PUBLIC_SHOPEE_ADS_ENABLED === "true";
type PendingConfirmation =
  | { kind: "base"; account: MarketplaceAccountSummary }
  | { kind: "ads"; account: MarketplaceAccountSummary };

function buildTaxForm(account: MarketplaceAccountSummary): TaxConfigForm {
  const percent = (value: number | null) =>
    value == null ? "" : value.toFixed(2);
  return {
    taxRegime: (account.taxRegime ?? "SIMPLES_NACIONAL") as TaxRegime,
    taxRatePercent: percent(account.taxRatePercent),
    taxConfigNotes: account.taxConfigNotes ?? "",
    taxIrpjPercent: percent(account.taxIrpjPercent),
    taxCsllPercent: percent(account.taxCsllPercent),
    taxPisPercent: percent(account.taxPisPercent),
    taxCofinsPercent: percent(account.taxCofinsPercent),
    taxIcmsPercent: percent(account.taxIcmsPercent),
    taxIssPercent: percent(account.taxIssPercent),
  };
}

function callbackErrorMessage(
  callback: ConnectionCallbackFeedback,
): string | null {
  if (callback.result === "SUCCESS") return null;
  return {
    CONNECTED: "A conexão não foi concluída. Tente novamente.",
    REQUIRES_TAX:
      "A conexão foi salva, mas a configuração fiscal está pendente.",
    USER_CANCELLED:
      "A autorização foi cancelada. Nenhuma conexão foi alterada.",
    STATE_EXPIRED: "A autorização expirou. Inicie a conexão novamente.",
    SHOP_MISMATCH:
      "Você autorizou outra loja na Shopee. Escolha a loja vinculada a esta conexão e tente novamente.",
    PERMISSION_DENIED:
      "O marketplace não concedeu as permissões necessárias. Revise a autorização e tente novamente.",
    ACCOUNT_INELIGIBLE:
      "Esta conta não está elegível para concluir a conexão agora.",
    PROVIDER_UNAVAILABLE:
      "O marketplace está temporariamente indisponível. Tente novamente mais tarde.",
    UNEXPECTED:
      "Ocorreu um erro inesperado durante a conexão. Tente novamente.",
  }[callback.reason];
}

export default function MarketplacesPage() {
  return (
    <Suspense fallback={<MarketplaceConnectionsSkeleton />}>
      <MarketplacesPageInner />
    </Suspense>
  );
}

function MarketplacesPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const isSupportAccess = user?.authPurpose === "support_access";
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const callbackHandledRef = useRef(false);
  const callbackAlertRef = useRef<HTMLDivElement>(null);
  const globalCallbackAlertRef = useRef<HTMLParagraphElement>(null);
  const adsStatusRequestRef = useRef<Promise<
    MarketplaceAdsConnectionUserStatus[]
  > | null>(null);

  const [accounts, setAccounts] = useState<MarketplaceAccountSummary[]>([]);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [adsConnections, setAdsConnections] = useState<
    MarketplaceAdsConnectionUserStatus[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [companiesError, setCompaniesError] = useState<string | null>(null);
  const [adsStatusError, setAdsStatusError] = useState(false);
  const [adsStatusesLoading, setAdsStatusesLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [connectionDrawerOpen, setConnectionDrawerOpen] = useState(false);
  const [connectionCompanyId, setConnectionCompanyId] = useState("");
  const [connectionMarketplace, setConnectionMarketplace] =
    useState<MarketplaceCode>("MERCADO_LIVRE");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [taxDrawerAccountId, setTaxDrawerAccountId] = useState<string | null>(
    null,
  );
  const [taxForms, setTaxForms] = useState<Record<string, TaxConfigForm>>({});
  const [adsPreflightAccountId, setAdsPreflightAccountId] = useState<
    string | null
  >(null);
  const [adsPreflightError, setAdsPreflightError] = useState<string | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [accountErrors, setAccountErrors] = useState<
    Record<string, string | null | undefined>
  >({});
  const [adsActionErrors, setAdsActionErrors] = useState<
    Record<string, string | null | undefined>
  >({});
  const [callbackFeedback, setCallbackFeedback] =
    useState<ConnectionCallbackFeedback | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);

  const loadAdsConnections = useCallback(() => {
    if (!SHOPEE_ADS_ENABLED || isSupportAccess) {
      setAdsConnections([]);
      setAdsStatusError(false);
      setAdsStatusesLoading(false);
      return Promise.resolve([]);
    }
    if (adsStatusRequestRef.current) return adsStatusRequestRef.current;

    setAdsStatusesLoading(true);
    const request = (async () => {
      try {
        const values = await fetchMarketplaceAdsConnections();
        setAdsConnections(values);
        setAdsStatusError(false);
        return values;
      } catch {
        setAdsConnections([]);
        setAdsStatusError(true);
        return [];
      } finally {
        adsStatusRequestRef.current = null;
        setAdsStatusesLoading(false);
      }
    })();
    adsStatusRequestRef.current = request;
    return request;
  }, [isSupportAccess]);

  const loadResources = useCallback(async () => {
    setLoading(true);
    const [accountsResult, companiesResult] = await Promise.allSettled([
      fetchMarketplaceAccounts(),
      fetchCompanies(),
    ]);
    if (accountsResult.status === "fulfilled") {
      setAccounts(accountsResult.value);
      setAccountsError(null);
      setTaxForms(
        Object.fromEntries(
          accountsResult.value.map((account) => [
            account.id,
            buildTaxForm(account),
          ]),
        ),
      );
    } else {
      setAccounts([]);
      setTaxForms({});
      setTaxDrawerAccountId(null);
      setAccountsError(
        accountsResult.reason instanceof Error
          ? accountsResult.reason.message
          : "Não foi possível carregar as contas conectadas.",
      );
    }
    if (companiesResult.status === "fulfilled") {
      setCompanies(companiesResult.value);
      setCompaniesError(null);
      setCompanyFilter((current) =>
        companiesResult.value.some((company) => company.id === current)
          ? current
          : "",
      );
    } else {
      setCompanies([]);
      setCompanyFilter("");
      setCompaniesError(
        companiesResult.reason instanceof Error
          ? companiesResult.reason.message
          : "Não foi possível carregar as empresas.",
      );
    }
    if (accountsResult.status === "fulfilled") await loadAdsConnections();
    setLoading(false);
  }, [loadAdsConnections]);

  useEffect(() => {
    void loadResources();
  }, [loadResources]);

  const adsByAccountId = useMemo(
    () =>
      Object.fromEntries(
        adsConnections.map((connection) => [
          connection.marketplaceAccountId,
          connection,
        ]),
      ) as Record<string, MarketplaceAdsConnectionUserStatus>,
    [adsConnections],
  );
  const companiesById = useMemo(
    () =>
      Object.fromEntries(
        companies.map((company) => [company.id, company.name]),
      ),
    [companies],
  );
  const filteredAccounts = useMemo(
    () => filterAndSortMarketplaceAccounts(accounts, search, companyFilter),
    [accounts, companyFilter, search],
  );
  const callbackTargetAccountId = useMemo(
    () =>
      resolveAdsCallbackAccountId(callbackFeedback, accounts, adsConnections),
    [accounts, adsConnections, callbackFeedback],
  );

  useEffect(() => {
    if (loading || accountsError || callbackHandledRef.current) return;
    const callback = parseConnectionCallback(searchParams);
    if (!callback) return;
    callbackHandledRef.current = true;
    setCallbackFeedback(callback);
    if (callback.result === "SUCCESS" && callback.surface === "CORE") {
      if (callback.reason === "REQUIRES_TAX") {
        toast.success(
          "Conta conectada. Configure os impostos para iniciar a importação.",
        );
        const account = accounts.find(
          (item) => item.id === callback.marketplaceAccountId,
        );
        if (account && requiresInitialTaxSetup(account))
          setTaxDrawerAccountId(account.id);
      } else toast.success("Conta conectada com sucesso.");
    }
    if (callback.result === "SUCCESS" && callback.surface === "ADS")
      toast.success(
        "Shopee Ads conectado. Estamos importando os últimos 7 dias em segundo plano.",
      );
    if (callback.result === "SUCCESS" && callback.surface === "ADS")
      void loadAdsConnections();
    router.replace("/dashboard/marketplaces");
  }, [
    accounts,
    accountsError,
    loadAdsConnections,
    loading,
    router,
    searchParams,
  ]);

  useEffect(() => {
    if (
      callbackFeedback?.result === "ERROR" &&
      callbackFeedback.reason === "SHOP_MISMATCH" &&
      callbackTargetAccountId
    )
      callbackAlertRef.current?.focus();
  }, [callbackFeedback, callbackTargetAccountId]);

  useEffect(() => {
    if (callbackFeedback?.result !== "ERROR") return;
    if (callbackFeedback.reason === "SHOP_MISMATCH" && callbackTargetAccountId)
      return;
    globalCallbackAlertRef.current?.focus();
  }, [callbackFeedback, callbackTargetAccountId]);

  const shouldPollAdsStatus = adsConnections.some(
    (connection) =>
      connection.connected &&
      (connection.syncStatus === "IMPORTING" ||
        connection.syncStatus === "RETRYING"),
  );

  useShopeeAdsStatusPolling({
    enabled: shouldPollAdsStatus && !isSupportAccess,
    onRefresh: loadAdsConnections,
  });

  function openConnectionDrawer(marketplace?: MarketplaceCode) {
    if (marketplace) setConnectionMarketplace(marketplace);
    setConnectionCompanyId(
      companies.length === 1 ? (companies[0]?.id ?? "") : companyFilter,
    );
    setConnectionError(null);
    setConnectionDrawerOpen(true);
  }

  async function connectMarketplace() {
    if (companies.length > 1 && !connectionCompanyId) {
      setConnectionError("Selecione a empresa que receberá esta conta.");
      return;
    }
    setBusyId(`connect:${connectionMarketplace}`);
    setConnectionError(null);
    capturePosthogEvent(POSTHOG_WEB_EVENTS.marketplaceConnectStarted, {
      marketplace: connectionMarketplace,
    });
    try {
      const query = connectionCompanyId
        ? `?companyId=${encodeURIComponent(connectionCompanyId)}`
        : "";
      const response = await fetch(
        `/api/auth/${connectionMarketplace}/url${query}`,
      );
      const payload = (await response.json().catch(() => null)) as {
        authUrl?: string;
        error?: string;
        message?: string;
      } | null;
      if (!response.ok || !payload?.authUrl) {
        setConnectionError(
          payload?.message ??
            payload?.error ??
            "Não foi possível iniciar a conexão.",
        );
        capturePosthogEvent(POSTHOG_WEB_EVENTS.marketplaceConnectFailed, {
          marketplace: connectionMarketplace,
          error_type: "auth_url",
        });
        return;
      }
      window.location.href = payload.authUrl;
    } catch {
      setConnectionError("Erro de conexão. Tente novamente.");
      capturePosthogEvent(POSTHOG_WEB_EVENTS.marketplaceConnectFailed, {
        marketplace: connectionMarketplace,
        error_type: "network",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function reconnectAccount(account: MarketplaceAccountSummary) {
    setBusyId(account.id);
    setAccountErrors((current) => ({ ...current, [account.id]: null }));
    try {
      const response = await fetch(
        `/api/auth/${account.marketplace}/url?companyId=${encodeURIComponent(account.companyId)}`,
      );
      const payload = (await response.json().catch(() => null)) as {
        authUrl?: string;
        error?: string;
        message?: string;
      } | null;
      if (!response.ok || !payload?.authUrl) {
        setAccountErrors((current) => ({
          ...current,
          [account.id]:
            payload?.message ??
            payload?.error ??
            "Não foi possível reconectar.",
        }));
        return;
      }
      window.location.href = payload.authUrl;
    } catch {
      setAccountErrors((current) => ({
        ...current,
        [account.id]: "Erro de conexão. Tente novamente.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDisconnect() {
    if (!pendingConfirmation) return;
    const { account, kind } = pendingConfirmation;
    setBusyId(`${kind}:${account.id}`);
    try {
      const response =
        kind === "base"
          ? await fetch(`/api/marketplace-accounts/${account.id}`, {
              method: "DELETE",
            })
          : await fetch("/api/auth/SHOPEE/ads/disconnect", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ marketplaceAccountId: account.id }),
            });
      if (!response.ok && response.status !== 204) {
        const message =
          kind === "base"
            ? "Não foi possível desconectar esta conta."
            : "Não foi possível desconectar o Shopee Ads.";
        if (kind === "base")
          setAccountErrors((current) => ({
            ...current,
            [account.id]: message,
          }));
        else
          setAdsActionErrors((current) => ({
            ...current,
            [account.id]: message,
          }));
        return;
      }
      setPendingConfirmation(null);
      toast.success(
        kind === "base"
          ? "Conta desconectada. O histórico foi preservado."
          : "Shopee Ads desconectado. A conexão da loja foi preservada.",
      );
      if (kind === "base") await loadResources();
      else await loadAdsConnections();
    } catch {
      const message = "Erro de conexão. Tente novamente.";
      if (kind === "base")
        setAccountErrors((current) => ({ ...current, [account.id]: message }));
      else
        setAdsActionErrors((current) => ({
          ...current,
          [account.id]: message,
        }));
    } finally {
      setBusyId(null);
    }
  }

  async function continueAdsConnection() {
    const account = accounts.find((item) => item.id === adsPreflightAccountId);
    if (!account) return;
    setBusyId(`ads:${account.id}`);
    setAdsPreflightError(null);
    try {
      const response = await fetch(
        `/api/auth/SHOPEE/ads/url?marketplaceAccountId=${encodeURIComponent(account.id)}`,
      );
      const payload = (await response.json().catch(() => null)) as {
        authUrl?: string;
        error?: string;
        message?: string;
      } | null;
      if (!response.ok || !payload?.authUrl) {
        setAdsPreflightError(
          payload?.message ??
            payload?.error ??
            "Não foi possível iniciar a conexão Shopee Ads.",
        );
        return;
      }
      window.location.href = payload.authUrl;
    } catch {
      setAdsPreflightError("Erro de conexão. Tente novamente.");
    } finally {
      setBusyId(null);
    }
  }

  async function validateRequiredAction(account: MarketplaceAccountSummary) {
    setBusyId(account.id);
    setAccountErrors((current) => ({ ...current, [account.id]: null }));
    try {
      const response = await fetch(
        `/api/marketplace-accounts/${account.id}/action-required/validate`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!response.ok) {
        setAccountErrors((current) => ({
          ...current,
          [account.id]:
            payload?.message ?? "Não foi possível validar a liberação agora.",
        }));
        return;
      }
      toast.success("Acesso liberado. A sincronização será retomada.");
      await loadResources();
    } catch {
      setAccountErrors((current) => ({
        ...current,
        [account.id]: "Erro de conexão. Tente novamente.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  function openTaxDrawer(account: MarketplaceAccountSummary) {
    capturePosthogEvent(POSTHOG_WEB_EVENTS.onboardingTaxSetupStarted, {
      marketplace_account_id: account.id,
      marketplace: account.marketplace,
    });
    setTaxForms((current) => ({
      ...current,
      [account.id]: buildTaxForm(account),
    }));
    setTaxDrawerAccountId(account.id);
    setAccountErrors((current) => ({ ...current, [account.id]: null }));
  }

  function changeTaxForm(accountId: string, patch: Partial<TaxConfigForm>) {
    setTaxForms((current) => ({
      ...current,
      [accountId]: {
        ...(current[accountId] ?? {
          taxRegime: "SIMPLES_NACIONAL",
          taxRatePercent: "",
          taxConfigNotes: "",
          taxIrpjPercent: "",
          taxCsllPercent: "",
          taxPisPercent: "",
          taxCofinsPercent: "",
          taxIcmsPercent: "",
          taxIssPercent: "",
        }),
        ...patch,
      },
    }));
  }

  async function saveTaxConfig(account: MarketplaceAccountSummary) {
    const form = taxForms[account.id] ?? buildTaxForm(account);
    const rate = usesTaxBreakdown(form.taxRegime)
      ? getBreakdownTotal(form)
      : parsePercentInput(form.taxRatePercent);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setAccountErrors((current) => ({
        ...current,
        [account.id]: "Informe uma alíquota válida entre 0% e 100%.",
      }));
      return;
    }
    const breakdown = usesTaxBreakdown(form.taxRegime)
      ? {
          taxIrpjPercent: parsePercentInput(form.taxIrpjPercent),
          taxCsllPercent: parsePercentInput(form.taxCsllPercent),
          taxPisPercent: parsePercentInput(form.taxPisPercent),
          taxCofinsPercent: parsePercentInput(form.taxCofinsPercent),
          taxIcmsPercent: parsePercentInput(form.taxIcmsPercent),
          taxIssPercent: parsePercentInput(form.taxIssPercent),
        }
      : {};
    if (
      Object.values(breakdown).some(
        (value) => !Number.isFinite(value) || value < 0 || value > 100,
      )
    ) {
      setAccountErrors((current) => ({
        ...current,
        [account.id]: "Preencha a composição com percentuais válidos.",
      }));
      return;
    }
    setBusyId(`tax:${account.id}`);
    setAccountErrors((current) => ({ ...current, [account.id]: null }));
    try {
      const response = await fetch(
        `/api/marketplace-accounts/${account.id}/tax-config`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taxRegime: form.taxRegime,
            taxRatePercent: rate,
            taxConfigNotes: form.taxConfigNotes.trim() || undefined,
            ...breakdown,
          }),
        },
      );
      if (!response.ok) {
        setAccountErrors((current) => ({
          ...current,
          [account.id]: "Não foi possível salvar a configuração fiscal.",
        }));
        return;
      }
      setTaxDrawerAccountId(null);
      capturePosthogEvent(POSTHOG_WEB_EVENTS.onboardingTaxSetupCompleted, {
        marketplace_account_id: account.id,
        marketplace: account.marketplace,
      });
      toast.success("Configuração fiscal salva.");
      await loadResources();
    } catch {
      setAccountErrors((current) => ({
        ...current,
        [account.id]: "Erro de conexão. Tente novamente.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  function actionsFor(account: MarketplaceAccountSummary): RowAction[] {
    const actions: RowAction[] = [];
    if (account.billingSuspendedAt)
      actions.push({
        label: "Gerenciar assinatura",
        icon: CreditCard,
        onSelect: () => router.push("/dashboard/subscription"),
      });
    else if (!account.isActive || account.tokenStatus === "invalid")
      actions.push({
        label: "Reconectar conta",
        icon: RefreshCw,
        onSelect: () => void reconnectAccount(account),
        disabled: busyId === account.id,
      });
    if (account.isActive && !account.actionRequiredReason)
      actions.push({
        label: requiresInitialTaxSetup(account)
          ? "Configurar impostos"
          : "Editar impostos",
        icon: Percent,
        onSelect: () => openTaxDrawer(account),
      });
    if (account.isActive || account.billingSuspendedAt)
      actions.push({
        label: "Desconectar conta",
        icon: Trash2,
        onSelect: () => setPendingConfirmation({ kind: "base", account }),
        tone: "danger",
        disabled: busyId === `base:${account.id}`,
      });
    return actions;
  }

  const taxAccount =
    accounts.find((account) => account.id === taxDrawerAccountId) ?? null;
  const taxMarketplace = taxAccount
    ? MARKETPLACES.find(
        (marketplace) => marketplace.id === taxAccount.marketplace,
      )
    : null;
  const adsPreflightAccount =
    accounts.find((account) => account.id === adsPreflightAccountId) ?? null;
  const hasFilters = Boolean(search || companyFilter);
  const globalCallbackError = callbackFeedback
    ? callbackErrorMessage(callbackFeedback)
    : null;
  const callbackIsLocalizedMismatch = Boolean(
    callbackFeedback?.reason === "SHOP_MISMATCH" && callbackTargetAccountId,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conexões de marketplaces"
        description="Gerencie lojas, vínculos de empresa e sincronização de cada marketplace."
        actions={
          !isSupportAccess ? (
            <Button
              className="min-h-11 sm:min-h-9"
              disabled={Boolean(companiesError)}
              onClick={() => openConnectionDrawer()}
            >
              <Plus aria-hidden="true" />
              Conectar conta
            </Button>
          ) : null
        }
      />
      {isSupportAccess ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          Modo suporte ativo. As conexões estão disponíveis somente para
          leitura.
        </p>
      ) : null}
      {globalCallbackError && !callbackIsLocalizedMismatch ? (
        <p
          ref={globalCallbackAlertRef}
          role="alert"
          tabIndex={-1}
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {globalCallbackError}
        </p>
      ) : null}
      {companiesError ? (
        <DashboardLoadErrorState
          compact
          title="Empresas temporariamente indisponíveis"
          description="As contas continuam visíveis, mas nomes, filtro e novas conexões dependem da recuperação desta consulta."
          retrying={loading}
          onRetry={() => void loadResources()}
        />
      ) : null}

      <FilterToolbar ariaLabel="Buscar e filtrar conexões">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <DashboardFilterSearchInput
            value={search}
            onChange={setSearch}
            onClear={() => setSearch("")}
            placeholder="Buscar por nome ou código da conta…"
            className="relative min-w-0 flex-1 sm:min-w-64"
          />
          <DashboardFilterSelect
            aria-label="Filtrar conexões por empresa"
            value={companyFilter}
            onChange={setCompanyFilter}
            disabled={Boolean(companiesError)}
            options={[
              { value: "", label: "Todas as empresas" },
              ...companies.map((company) => ({
                value: company.id,
                label: company.name,
              })),
            ]}
            className="w-full sm:w-auto sm:min-w-48"
          />
          <ManageCompaniesLink />
          {hasFilters ? (
            <Button
              variant="ghost"
              className="min-h-11 sm:min-h-9"
              onClick={() => {
                setSearch("");
                setCompanyFilter("");
              }}
            >
              <X aria-hidden="true" />
              Limpar filtros
            </Button>
          ) : null}
        </div>
      </FilterToolbar>

      {accountsError ? (
        <DashboardLoadErrorState
          title="Não foi possível carregar as contas conectadas"
          description="A listagem não foi tratada como vazia. Tente novamente para recuperar conexões, impostos e sincronização."
          retrying={loading}
          onRetry={() => void loadResources()}
        />
      ) : loading ? (
        <MarketplaceConnectionsSkeleton />
      ) : accounts.length === 0 ? (
        <MarketplaceConnectionsEmptyState
          isSupportAccess={isSupportAccess}
          connectDisabled={Boolean(companiesError)}
          onConnect={() => openConnectionDrawer()}
        />
      ) : hasFilters && filteredAccounts.length === 0 ? (
        <MarketplaceConnectionsEmptyFilters
          onClear={() => {
            setSearch("");
            setCompanyFilter("");
          }}
        />
      ) : (
        <div className="space-y-4">
          {MARKETPLACES.map((marketplace) => (
            <MarketplaceSection
              key={marketplace.id}
              marketplace={marketplace}
              accounts={filteredAccounts.filter(
                (account) => account.marketplace === marketplace.id,
              )}
              companiesById={companiesById}
              timezone={timezone}
              isSupportAccess={isSupportAccess}
              accountBusyId={busyId}
              accountErrors={accountErrors}
              actionsFor={actionsFor}
              addAccountDisabled={Boolean(companiesError)}
              onAddAccount={openConnectionDrawer}
              onValidateRequiredAction={(account) =>
                void validateRequiredAction(account)
              }
              renderAds={(account) => {
                if (!SHOPEE_ADS_ENABLED || account.marketplace !== "SHOPEE")
                  return null;
                const callbackReason =
                  callbackTargetAccountId === account.id
                    ? (callbackFeedback?.reason ?? null)
                    : null;
                return (
                  <ShopeeAdsConnectionControl
                    account={account}
                    status={adsByAccountId[account.id] ?? null}
                    statusError={adsStatusError}
                    actionError={adsActionErrors[account.id]}
                    callbackReason={callbackReason}
                    callbackAlertRef={
                      callbackReason === "SHOP_MISMATCH"
                        ? callbackAlertRef
                        : undefined
                    }
                    loading={
                      adsStatusesLoading || busyId === `ads:${account.id}`
                    }
                    isSupportAccess={isSupportAccess}
                    timezone={timezone}
                    onConnect={() => {
                      setAdsPreflightAccountId(account.id);
                      setAdsPreflightError(null);
                    }}
                    onDisconnect={() =>
                      setPendingConfirmation({ kind: "ads", account })
                    }
                    onRetryStatus={() => void loadAdsConnections()}
                  />
                );
              }}
            />
          ))}
        </div>
      )}

      <ConnectionDrawer
        open={connectionDrawerOpen && !isSupportAccess}
        companies={companies}
        companyId={connectionCompanyId}
        marketplace={connectionMarketplace}
        busy={busyId === `connect:${connectionMarketplace}`}
        error={connectionError}
        onCompanyChange={setConnectionCompanyId}
        onMarketplaceChange={setConnectionMarketplace}
        onOpenChange={(open) => {
          setConnectionDrawerOpen(open);
          if (!open) setConnectionError(null);
        }}
        onConnect={() => void connectMarketplace()}
      />
      <ShopeeAdsPreflightDrawer
        open={Boolean(adsPreflightAccount && !isSupportAccess)}
        account={adsPreflightAccount}
        companyName={
          adsPreflightAccount
            ? (companiesById[adsPreflightAccount.companyId] ?? "Empresa")
            : ""
        }
        busy={
          Boolean(adsPreflightAccount) &&
          busyId === `ads:${adsPreflightAccount?.id}`
        }
        error={adsPreflightError}
        onOpenChange={(open) => {
          if (!open) {
            setAdsPreflightAccountId(null);
            setAdsPreflightError(null);
          }
        }}
        onContinue={() => void continueAdsConnection()}
      />

      {taxAccount && taxMarketplace && !isSupportAccess ? (
        <TaxConfigDrawer
          open
          accountName={
            taxAccount.sellerName ?? `Conta ${taxAccount.externalId}`
          }
          marketplaceName={taxMarketplace.name}
          form={taxForms[taxAccount.id] ?? buildTaxForm(taxAccount)}
          pendingTaxSetup={requiresInitialTaxSetup(taxAccount)}
          taxConfiguredAt={taxAccount.taxConfiguredAt}
          saving={busyId === `tax:${taxAccount.id}`}
          error={accountErrors[taxAccount.id] ?? null}
          onChange={(patch) => changeTaxForm(taxAccount.id, patch)}
          onSave={() => void saveTaxConfig(taxAccount)}
          onClose={() => {
            setTaxForms((current) => ({
              ...current,
              [taxAccount.id]: buildTaxForm(taxAccount),
            }));
            setTaxDrawerAccountId(null);
            setAccountErrors((current) => ({
              ...current,
              [taxAccount.id]: null,
            }));
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingConfirmation)}
        title={
          pendingConfirmation?.kind === "ads"
            ? "Desconectar Shopee Ads?"
            : "Desconectar conta?"
        }
        description={
          pendingConfirmation?.kind === "ads"
            ? "Somente a autorização de publicidade será removida. A conexão da loja continuará ativa."
            : pendingConfirmation?.account.billingSuspendedAt
              ? "O histórico será mantido, mas esta conta deixará de ser reativada automaticamente quando a assinatura for regularizada."
              : "A sincronização será interrompida e o histórico já importado será mantido."
        }
        confirmLabel="Desconectar"
        variant="destructive"
        busy={Boolean(
          pendingConfirmation &&
          busyId ===
            `${pendingConfirmation.kind}:${pendingConfirmation.account.id}`,
        )}
        onOpenChange={(open) => !open && setPendingConfirmation(null)}
        onConfirm={() => void confirmDisconnect()}
      />
    </div>
  );
}
