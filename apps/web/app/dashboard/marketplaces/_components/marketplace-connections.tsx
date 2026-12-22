"use client";

import type { Ref } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  CircleMinus,
  Clock,
  ExternalLink,
  Loader2,
  Megaphone,
  Percent,
  Plus,
  RefreshCw,
  SearchX,
  Store,
  Trash2,
  WifiOff,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  getMarketplaceConnectionFeatures,
  type MarketplaceCode as ProductMarketplaceCode,
} from "@/lib/marketplace-product-availability";
import type {
  CompanySummary,
  MarketplaceAccountSummary,
  MarketplaceAdsConnectionUserStatus,
  MarketplaceCode,
} from "@/lib/api/marketplace-resources";
import {
  RowActionsMenu,
  type RowAction,
} from "../../_components/row-actions-menu";

export interface MarketplaceConfig {
  id: MarketplaceCode;
  name: string;
  description: string;
  logo: string;
  logoClassName: string;
}

export const MARKETPLACES: MarketplaceConfig[] = [
  {
    id: "MERCADO_LIVRE",
    name: "Mercado Livre",
    description: "Vendas, catálogo e publicidade pela integração oficial.",
    logo: "/marketplaces/mercadolivre-logo.png",
    logoClassName: "bg-transparent",
  },
  {
    id: "SHOPEE",
    name: "Shopee",
    description: "Loja, pedidos e uma conexão separada para Shopee Ads.",
    logo: "/marketplaces/shoppe-logo.png",
    logoClassName: "bg-white",
  },
];

export const CONNECTION_REASONS = [
  "CONNECTED",
  "REQUIRES_TAX",
  "USER_CANCELLED",
  "STATE_EXPIRED",
  "SHOP_MISMATCH",
  "PERMISSION_DENIED",
  "ACCOUNT_INELIGIBLE",
  "PROVIDER_UNAVAILABLE",
  "UNEXPECTED",
] as const;

export type ConnectionReason = (typeof CONNECTION_REASONS)[number];
export type ConnectionSurface = "CORE" | "ADS";
export type ConnectionResult = "SUCCESS" | "ERROR";

export interface ConnectionCallbackFeedback {
  surface: ConnectionSurface;
  result: ConnectionResult;
  reason: ConnectionReason;
  marketplace: string | null;
  marketplaceAccountId: string | null;
  legacy: boolean;
}

type SearchParamsReader = { get: (name: string) => string | null };

function isOne(value: string | null): boolean {
  return value === "1" || value === "true";
}

export function parseConnectionCallback(
  searchParams: SearchParamsReader,
): ConnectionCallbackFeedback | null {
  const surface = searchParams.get("connectionSurface");
  const result = searchParams.get("connectionResult");
  const reason = searchParams.get("connectionReason");
  const marketplace = searchParams.get("marketplace");
  const marketplaceAccountId = searchParams.get("marketplaceAccountId");

  if (
    (surface === "CORE" || surface === "ADS") &&
    (result === "SUCCESS" || result === "ERROR") &&
    CONNECTION_REASONS.some((value) => value === reason)
  ) {
    return {
      surface,
      result,
      reason: reason as ConnectionReason,
      marketplace,
      marketplaceAccountId,
      legacy: false,
    };
  }

  const setupTax = searchParams.get("setupTax");
  if (setupTax) {
    return {
      surface: "CORE",
      result: "SUCCESS",
      reason: "REQUIRES_TAX",
      marketplace,
      marketplaceAccountId: setupTax,
      legacy: true,
    };
  }
  if (isOne(searchParams.get("adsConnected"))) {
    return {
      surface: "ADS",
      result: "SUCCESS",
      reason: "CONNECTED",
      marketplace: marketplace ?? "SHOPEE",
      marketplaceAccountId,
      legacy: true,
    };
  }
  if (isOne(searchParams.get("connected"))) {
    return {
      surface: "CORE",
      result: "SUCCESS",
      reason: "CONNECTED",
      marketplace,
      marketplaceAccountId,
      legacy: true,
    };
  }
  return null;
}

export function requiresInitialTaxSetup(
  account: MarketplaceAccountSummary,
): boolean {
  return (
    account.isActive &&
    !account.actionRequiredReason &&
    !account.lastSyncAt &&
    account.taxConfiguredAt === null
  );
}

export type MarketplaceAccountPriority =
  "action-required" | "pending" | "active" | "disconnected";

export function getMarketplaceAccountPriority(
  account: MarketplaceAccountSummary,
): MarketplaceAccountPriority {
  if (
    account.billingSuspendedAt ||
    account.actionRequiredReason ||
    account.tokenStatus === "invalid" ||
    account.syncStatus === "error"
  ) {
    return "action-required";
  }
  if (!account.isActive) return "disconnected";
  if (
    requiresInitialTaxSetup(account) ||
    account.syncStatus === "syncing" ||
    account.syncStatus === "pending"
  ) {
    return "pending";
  }
  return "active";
}

const PRIORITY_ORDER: Record<MarketplaceAccountPriority, number> = {
  "action-required": 0,
  pending: 1,
  active: 2,
  disconnected: 3,
};

function normalized(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export function filterAndSortMarketplaceAccounts(
  accounts: MarketplaceAccountSummary[],
  search: string,
  companyId: string,
): MarketplaceAccountSummary[] {
  const query = normalized(search.trim());
  return accounts
    .filter((account) => {
      if (companyId && account.companyId !== companyId) return false;
      if (!query) return true;
      return normalized(
        `${account.sellerName ?? ""} ${account.externalId}`,
      ).includes(query);
    })
    .sort((left, right) => {
      const priorityDifference =
        PRIORITY_ORDER[getMarketplaceAccountPriority(left)] -
        PRIORITY_ORDER[getMarketplaceAccountPriority(right)];
      if (priorityDifference !== 0) return priorityDifference;
      return (left.sellerName ?? left.externalId).localeCompare(
        right.sellerName ?? right.externalId,
        "pt-BR",
      );
    });
}

export function resolveAdsCallbackAccountId(
  callback: ConnectionCallbackFeedback | null,
  accounts: MarketplaceAccountSummary[],
  statuses: MarketplaceAdsConnectionUserStatus[],
): string | null {
  if (!callback || callback.surface !== "ADS") return null;
  const explicit = callback.marketplaceAccountId;
  if (
    explicit &&
    accounts.some(
      (account) => account.id === explicit && account.marketplace === "SHOPEE",
    )
  ) {
    return explicit;
  }
  const activeStatusIds = statuses
    .filter((status) => status.connected)
    .map((status) => status.marketplaceAccountId)
    .filter((id) =>
      accounts.some(
        (account) => account.id === id && account.marketplace === "SHOPEE",
      ),
    );
  if (activeStatusIds.length === 1) return activeStatusIds[0] ?? null;
  const activeShopeeAccounts = accounts.filter(
    (account) => account.marketplace === "SHOPEE" && account.isActive,
  );
  return activeShopeeAccounts.length === 1
    ? (activeShopeeAccounts[0]?.id ?? null)
    : null;
}

export function formatLastSync(value: string | null, timezone: string): string {
  if (!value) return "Ainda não sincronizada";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(value));
  } catch {
    return "Data indisponível";
  }
}

function fiscalLabel(account: MarketplaceAccountSummary): string {
  if (!account.taxRegime || account.taxRatePercent === null) return "Pendente";
  const regimes: Record<string, string> = {
    SIMPLES_NACIONAL: "Simples Nacional",
    LUCRO_PRESUMIDO: "Lucro Presumido",
    LUCRO_REAL: "Lucro Real",
  };
  const rate = account.taxRatePercent.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${regimes[account.taxRegime] ?? account.taxRegime} · ${rate}%`;
}

function ConnectionStatusBadge({
  account,
}: {
  account: MarketplaceAccountSummary;
}) {
  if (account.billingSuspendedAt) {
    return (
      <Badge variant="outline" className="bg-warning/10 text-warning">
        <AlertCircle aria-hidden="true" /> Acesso suspenso
      </Badge>
    );
  }
  if (account.actionRequiredReason) {
    return (
      <Badge variant="outline" className="bg-warning/10 text-warning">
        <AlertCircle aria-hidden="true" /> Ação necessária
      </Badge>
    );
  }
  if (account.tokenStatus === "invalid") {
    return (
      <Badge variant="destructive">
        <AlertCircle aria-hidden="true" /> Reconexão necessária
      </Badge>
    );
  }
  if (!account.isActive) {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        <WifiOff aria-hidden="true" /> Desconectada
      </Badge>
    );
  }
  if (requiresInitialTaxSetup(account)) {
    return (
      <Badge variant="outline" className="bg-warning/10 text-warning">
        <Percent aria-hidden="true" /> Fiscal pendente
      </Badge>
    );
  }
  if (account.syncStatus === "syncing") {
    return (
      <Badge variant="outline" className="bg-primary/10 text-primary">
        <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
        Sincronizando
      </Badge>
    );
  }
  if (account.syncStatus === "error") {
    return (
      <Badge variant="destructive">
        <AlertCircle aria-hidden="true" /> Erro de sincronização
      </Badge>
    );
  }
  if (account.syncStatus === "completed") {
    return (
      <Badge variant="outline" className="bg-success/10 text-success">
        <CheckCircle2 aria-hidden="true" /> Ativa
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="bg-warning/10 text-warning">
      <Clock aria-hidden="true" /> Pendente
    </Badge>
  );
}

function ResourceAccordion({ marketplace }: { marketplace: MarketplaceCode }) {
  const resources = getMarketplaceConnectionFeatures(
    marketplace as ProductMarketplaceCode,
  );
  const available = resources.filter(
    (resource) => resource.status === "available",
  );
  const later = resources.filter((resource) => resource.status !== "available");

  return (
    <Accordion className="border-t border-border px-4 sm:px-5">
      <AccordionItem value="resources" className="border-0">
        <AccordionTrigger className="min-h-11 py-3 hover:no-underline">
          Recursos da integração
        </AccordionTrigger>
        <AccordionContent className="pb-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-foreground">Disponíveis</p>
              <ul className="mt-2 space-y-2">
                {available.map((resource) => (
                  <li
                    key={resource.feature}
                    className="flex items-start gap-2 text-sm text-muted-foreground"
                  >
                    <Check
                      className="mt-0.5 size-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                    {resource.label}
                  </li>
                ))}
              </ul>
            </div>
            {later.length > 0 ? (
              <div>
                <p className="text-xs font-medium text-foreground">
                  Disponibilidade futura
                </p>
                <ul className="mt-2 space-y-2">
                  {later.map((resource) => (
                    <li
                      key={resource.feature}
                      className="flex items-start gap-2 text-sm text-muted-foreground"
                    >
                      <CircleMinus
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      {resource.label}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

export interface ShopeeAdsConnectionControlProps {
  account: MarketplaceAccountSummary;
  status: MarketplaceAdsConnectionUserStatus | null | undefined;
  statusError?: boolean;
  actionError?: string | null;
  callbackReason?: ConnectionReason | null;
  callbackAlertRef?: Ref<HTMLDivElement>;
  loading: boolean;
  isSupportAccess: boolean;
  timezone: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onRetryStatus: () => void;
}

export function ShopeeAdsConnectionControl({
  account,
  status,
  statusError = false,
  actionError,
  callbackReason,
  callbackAlertRef,
  loading,
  isSupportAccess,
  timezone,
  onConnect,
  onDisconnect,
  onRetryStatus,
}: ShopeeAdsConnectionControlProps) {
  const callbackMismatch = callbackReason === "SHOP_MISMATCH";
  const connected = Boolean(status?.connected);
  const needsReconnect = status?.syncStatus === "RECONNECT_REQUIRED";
  const importing = connected && status?.syncStatus === "IMPORTING";
  const retrying = connected && status?.syncStatus === "RETRYING";
  const ready = connected && status?.syncStatus === "READY";
  const supportStatusUnavailable =
    isSupportAccess && status === null && !statusError;
  const baseEligible =
    account.isActive &&
    !account.billingSuspendedAt &&
    !account.actionRequiredReason &&
    account.tokenStatus !== "invalid";

  let statusLabel = "Não conectada";
  if (supportStatusUnavailable) statusLabel = "Status indisponível";
  else if (needsReconnect) statusLabel = "Reconecte o Shopee Ads";
  else if (retrying) statusLabel = "A importação será retomada";
  else if (importing) statusLabel = "Importando dados";
  else if (ready) statusLabel = "Ativa";

  const actions: RowAction[] = [];
  if (connected) {
    actions.push({
      label: "Desconectar Ads",
      icon: Trash2,
      onSelect: onDisconnect,
      tone: "danger",
      disabled: loading,
    });
  }

  return (
    <div className="mt-4 border-l-2 border-border pl-3 sm:ml-4 sm:pl-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Megaphone
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-foreground">Shopee Ads</p>
              <span aria-live="polite">
                {!statusError ? (
                  <Badge
                    variant="outline"
                    className={cn(
                      ready && "bg-success/10 text-success",
                      (importing || retrying) && "bg-warning/10 text-warning",
                      needsReconnect && "bg-destructive/10 text-destructive",
                      supportStatusUnavailable && "text-muted-foreground",
                    )}
                  >
                    {needsReconnect ? (
                      <WifiOff aria-hidden="true" />
                    ) : retrying ? (
                      <AlertCircle aria-hidden="true" />
                    ) : importing ? (
                      <Clock aria-hidden="true" />
                    ) : ready ? (
                      <CheckCircle2 aria-hidden="true" />
                    ) : (
                      <CircleMinus aria-hidden="true" />
                    )}
                    {statusLabel}
                  </Badge>
                ) : null}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Código da loja:{" "}
              <code className="font-mono text-foreground">
                {account.externalId}
              </code>
            </p>
            {ready && status?.lastSyncAt ? (
              <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                Dados atualizados em{" "}
                {formatLastSync(status.lastSyncAt, timezone)}.
              </p>
            ) : importing ? (
              <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                Estamos importando os últimos 7 dias em segundo plano.
              </p>
            ) : retrying ? (
              <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                A conexão está ativa. A importação será retomada
                automaticamente.
              </p>
            ) : null}
            {isSupportAccess ? (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                O status do Ads não é consultado no modo suporte. A conexão da
                loja permanece somente para leitura.
              </p>
            ) : !baseEligible ? (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Ative e regularize a conexão da loja antes de gerenciar Ads.
              </p>
            ) : null}
          </div>
        </div>

        {!isSupportAccess && baseEligible ? (
          <div className="flex min-h-11 shrink-0 items-center gap-2">
            {statusError ? (
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={loading}
                onClick={onRetryStatus}
              >
                {loading ? (
                  <Loader2
                    className="motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                Tentar novamente
              </Button>
            ) : callbackMismatch || !connected || needsReconnect ? (
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={loading}
                onClick={onConnect}
              >
                {loading ? (
                  <Loader2
                    className="motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ExternalLink aria-hidden="true" />
                )}
                {callbackMismatch
                  ? "Tentar novamente"
                  : needsReconnect
                    ? "Reconectar Ads"
                    : "Conectar Ads"}
              </Button>
            ) : null}
            {actions.length > 0 ? (
              <div className="[&>button]:max-sm:size-11">
                <RowActionsMenu
                  actions={actions}
                  label={`Ações da conexão Shopee Ads de ${account.sellerName ?? account.externalId}`}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {statusError ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Não foi possível consultar o status do Shopee Ads. A conexão da loja
          continua disponível.
        </div>
      ) : null}
      {callbackMismatch ? (
        <div
          ref={callbackAlertRef}
          role="alert"
          tabIndex={-1}
          className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Você autorizou outra loja na Shopee. Para continuar, escolha{" "}
          <strong>{account.sellerName ?? `Conta ${account.externalId}`}</strong>
          , código <strong>{account.externalId}</strong>. Para usar outra loja,
          conecte-a primeiro como uma nova conta na OrbMetrics.
        </div>
      ) : null}
      {actionError ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}
    </div>
  );
}

interface MarketplaceAccountRowProps {
  account: MarketplaceAccountSummary;
  companyName: string;
  timezone: string;
  isSupportAccess: boolean;
  busy: boolean;
  accountError?: string | null;
  actions: RowAction[];
  ads?: React.ReactNode;
  onValidateRequiredAction: () => void;
}

function MarketplaceAccountRow({
  account,
  companyName,
  timezone,
  isSupportAccess,
  busy,
  accountError,
  actions,
  ads,
  onValidateRequiredAction,
}: MarketplaceAccountRowProps) {
  const primaryAction = actions.find((action) => action.tone !== "danger");
  const secondaryActions = primaryAction
    ? actions.filter((action) => action !== primaryAction)
    : actions;
  const PrimaryActionIcon = primaryAction?.icon;

  return (
    <article className="px-4 py-4 sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">
            {account.sellerName ?? `Conta ${account.externalId}`}
          </p>
          <div className="mt-2" aria-live="polite">
            <ConnectionStatusBadge account={account} />
          </div>
        </div>
        {!isSupportAccess && actions.length > 0 ? (
          <div className="flex shrink-0 items-center gap-2">
            {primaryAction && PrimaryActionIcon ? (
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onSelect}
              >
                <PrimaryActionIcon aria-hidden="true" />
                <span className="hidden sm:inline">{primaryAction.label}</span>
                <span className="sm:hidden">Resolver</span>
              </Button>
            ) : null}
            {secondaryActions.length > 0 ? (
              <div className="[&>button]:max-sm:size-11">
                <RowActionsMenu
                  actions={secondaryActions}
                  label={`Outras ações de ${account.sellerName ?? account.externalId}`}
                />
              </div>
            ) : null}
          </div>
        ) : isSupportAccess ? (
          <span className="text-xs text-muted-foreground">Somente leitura</span>
        ) : null}
      </div>

      <dl className="mt-4 grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">
            {account.marketplace === "SHOPEE"
              ? "Código da loja"
              : "Código do vendedor"}
          </dt>
          <dd className="mt-1 break-all font-mono text-xs text-foreground">
            {account.externalId}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Empresa</dt>
          <dd className="mt-1 text-foreground">{companyName}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            Última sincronização
          </dt>
          <dd className="mt-1 text-foreground">
            {formatLastSync(account.lastSyncAt, timezone)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Fiscal</dt>
          <dd
            className={cn(
              "mt-1 text-foreground",
              (!account.taxRegime || account.taxRatePercent === null) &&
                "text-warning",
            )}
          >
            {fiscalLabel(account)}
          </dd>
        </div>
      </dl>

      {account.isActive &&
      account.syncStatus === "syncing" &&
      account.syncProgress > 0 ? (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>Sincronização inicial</span>
            <span className="tabular-nums">{account.syncProgress}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Progresso da sincronização inicial"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={account.syncProgress}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${Math.min(100, account.syncProgress)}%` }}
            />
          </div>
        </div>
      ) : null}

      {account.billingSuspendedAt ? (
        <div className="mt-4 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground">
          A conta foi pausada por acesso de assinatura. Regularize o plano para
          que a reativação automática seja preservada.
        </div>
      ) : null}

      {account.actionRequiredReason ? (
        <div className="mt-4 rounded-lg border border-warning/30 bg-warning/10 px-3 py-3">
          <p className="text-sm font-medium text-foreground">
            Finalize o cadastro na Central do Vendedor
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            A Shopee ainda não liberou pedidos e anúncios para esta loja.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="min-h-11 sm:min-h-9"
              render={
                <a
                  href="https://shopee.com.br/seller/login"
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              <ExternalLink aria-hidden="true" /> Abrir Central do Vendedor
            </Button>
            {!isSupportAccess ? (
              <Button
                className="min-h-11 sm:min-h-9"
                disabled={busy}
                onClick={onValidateRequiredAction}
              >
                {busy ? (
                  <Loader2
                    className="motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                Já finalizei, validar
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {accountError ? (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {accountError}
        </p>
      ) : null}
      {ads}
    </article>
  );
}

export interface MarketplaceSectionProps {
  marketplace: MarketplaceConfig;
  accounts: MarketplaceAccountSummary[];
  companiesById: Record<string, string>;
  timezone: string;
  isSupportAccess: boolean;
  accountBusyId: string | null;
  accountErrors: Record<string, string | null | undefined>;
  actionsFor: (account: MarketplaceAccountSummary) => RowAction[];
  renderAds: (account: MarketplaceAccountSummary) => React.ReactNode;
  addAccountDisabled?: boolean;
  onAddAccount: (marketplace: MarketplaceCode) => void;
  onValidateRequiredAction: (account: MarketplaceAccountSummary) => void;
}

export function MarketplaceSection({
  marketplace,
  accounts,
  companiesById,
  timezone,
  isSupportAccess,
  accountBusyId,
  accountErrors,
  actionsFor,
  renderAds,
  addAccountDisabled = false,
  onAddAccount,
  onValidateRequiredAction,
}: MarketplaceSectionProps) {
  const disconnected = accounts.filter(
    (account) => getMarketplaceAccountPriority(account) === "disconnected",
  );
  const visible = accounts.filter(
    (account) => getMarketplaceAccountPriority(account) !== "disconnected",
  );

  const renderAccount = (account: MarketplaceAccountSummary) => (
    <MarketplaceAccountRow
      key={account.id}
      account={account}
      companyName={companiesById[account.companyId] ?? "Empresa"}
      timezone={timezone}
      isSupportAccess={isSupportAccess}
      busy={accountBusyId === account.id}
      accountError={accountErrors[account.id]}
      actions={actionsFor(account)}
      ads={renderAds(account)}
      onValidateRequiredAction={() => onValidateRequiredAction(account)}
    />
  );

  return (
    <section
      aria-labelledby={`marketplace-${marketplace.id}`}
      className="overflow-hidden rounded-xl border border-border bg-card"
    >
      <header className="flex items-start gap-3 px-4 py-4 sm:px-5">
        <div
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-xl border border-border p-1.5",
            marketplace.logoClassName,
          )}
        >
          <Image
            src={marketplace.logo}
            alt=""
            width={36}
            height={36}
            className="size-full object-contain"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2
              id={`marketplace-${marketplace.id}`}
              className="text-base font-semibold text-foreground"
            >
              {marketplace.name}
            </h2>
            <span className="text-xs text-muted-foreground">
              {accounts.length} {accounts.length === 1 ? "conta" : "contas"}
            </span>
          </div>
          <p className="mt-1 text-sm leading-5 text-muted-foreground">
            {marketplace.description}
          </p>
        </div>
        {!isSupportAccess ? (
          <Button
            variant="outline"
            className="min-h-11 shrink-0 sm:min-h-9"
            aria-label="Adicionar conta"
            disabled={addAccountDisabled}
            onClick={() => onAddAccount(marketplace.id)}
          >
            <Plus aria-hidden="true" />
            <span className="hidden sm:inline">Adicionar conta</span>
            <span className="sm:hidden">Adicionar</span>
          </Button>
        ) : null}
      </header>

      <ResourceAccordion marketplace={marketplace.id} />

      <div className="divide-y divide-border border-t border-border">
        {visible.length > 0 ? visible.map(renderAccount) : null}
        {accounts.length === 0 ? (
          <div className="px-4 py-8 text-center sm:px-5">
            <p className="text-sm font-medium text-foreground">
              Nenhuma conta conectada
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Use “Conectar conta” no topo para adicionar uma loja.
            </p>
          </div>
        ) : null}
        {disconnected.length > 0 ? (
          <Accordion className="px-4 sm:px-5">
            <AccordionItem value="disconnected" className="border-0">
              <AccordionTrigger className="min-h-11 py-3 hover:no-underline">
                Contas desconectadas ({disconnected.length})
              </AccordionTrigger>
              <AccordionContent className="-mx-4 border-t border-border pb-0 sm:-mx-5">
                <div className="divide-y divide-border">
                  {disconnected.map(renderAccount)}
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        ) : null}
      </div>
    </section>
  );
}

export function MarketplaceConnectionsEmptyState({
  isSupportAccess,
  connectDisabled = false,
  onConnect,
}: {
  isSupportAccess: boolean;
  connectDisabled?: boolean;
  onConnect: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
      <p className="text-sm font-semibold text-foreground">
        Nenhuma conta conectada
      </p>
      <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
        Conecte uma loja para começar a importar vendas, catálogo e dados de
        publicidade disponíveis.
      </p>
      {!isSupportAccess ? (
        <Button
          className="mt-4 min-h-11 sm:min-h-9"
          disabled={connectDisabled}
          onClick={onConnect}
        >
          <Plus aria-hidden="true" />
          Conectar primeira conta
        </Button>
      ) : null}
    </div>
  );
}

export function MarketplaceConnectionsEmptyFilters({
  onClear,
}: {
  onClear: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
      <SearchX
        className="mx-auto size-6 text-muted-foreground"
        aria-hidden="true"
      />
      <p className="mt-3 text-sm font-semibold text-foreground">
        Nenhuma conexão encontrada
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        Ajuste a busca ou selecione outra empresa.
      </p>
      <Button
        variant="outline"
        className="mt-4 min-h-11 sm:min-h-9"
        onClick={onClear}
      >
        Limpar filtros
      </Button>
    </div>
  );
}

export function MarketplaceConnectionsSkeleton() {
  return (
    <div
      aria-label="Carregando conexões"
      aria-busy="true"
      className="space-y-4"
    >
      {[0, 1].map((item) => (
        <div key={item} className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-start gap-3">
            <Skeleton className="size-11 shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-full max-w-sm" />
            </div>
          </div>
          <div className="mt-6 space-y-3 border-t border-border pt-4">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface ConnectionDrawerProps {
  open: boolean;
  companies: CompanySummary[];
  companyId: string;
  marketplace: MarketplaceCode;
  busy: boolean;
  error: string | null;
  onCompanyChange: (companyId: string) => void;
  onMarketplaceChange: (marketplace: MarketplaceCode) => void;
  onOpenChange: (open: boolean) => void;
  onConnect: () => void;
}

export function ConnectionDrawer({
  open,
  companies,
  companyId,
  marketplace,
  busy,
  error,
  onCompanyChange,
  onMarketplaceChange,
  onOpenChange,
  onConnect,
}: ConnectionDrawerProps) {
  const companyRequired = companies.length > 1;
  const canConnect = !busy && (!companyRequired || Boolean(companyId));

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DrawerContent
          title="Conectar conta"
          description="Escolha o marketplace e a empresa que receberá esta conexão."
        >
          <div className="space-y-6">
            <fieldset>
              <legend className="text-sm font-medium text-foreground">
                Marketplace
              </legend>
              <div className="mt-2 grid gap-2">
                {MARKETPLACES.map((option) => {
                  const selected = marketplace === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onMarketplaceChange(option.id)}
                      className={cn(
                        "flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        selected
                          ? "border-primary bg-primary/10"
                          : "border-border bg-background hover:bg-muted",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-lg border border-border p-1",
                          option.logoClassName,
                        )}
                      >
                        <Image
                          src={option.logo}
                          alt=""
                          width={28}
                          height={28}
                          className="size-full object-contain"
                        />
                      </span>
                      <span>
                        <span className="block text-sm font-medium text-foreground">
                          {option.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          Autorização oficial via OAuth
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <label
                htmlFor="connection-company"
                className="text-sm font-medium text-foreground"
              >
                Empresa{companyRequired ? " (obrigatória)" : ""}
              </label>
              {companyRequired ? (
                <select
                  id="connection-company"
                  required
                  value={companyId}
                  onChange={(event) => onCompanyChange(event.target.value)}
                  className="mt-2 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Selecione uma empresa</option>
                  {companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="mt-2 flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-foreground">
                  <Building2
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {companies[0]?.name ?? "Empresa principal"}
                </div>
              )}
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                className="min-h-11 sm:min-h-9"
                disabled={!canConnect}
                onClick={onConnect}
              >
                {busy ? (
                  <Loader2
                    className="motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ExternalLink aria-hidden="true" />
                )}
                Continuar para{" "}
                {MARKETPLACES.find((item) => item.id === marketplace)?.name}
              </Button>
            </div>
          </div>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

export function ShopeeAdsPreflightDrawer({
  open,
  account,
  companyName,
  busy,
  error,
  onOpenChange,
  onContinue,
}: {
  open: boolean;
  account: MarketplaceAccountSummary | null;
  companyName: string;
  busy: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onContinue: () => void;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      {open && account ? (
        <DrawerContent
          title="Conectar Shopee Ads"
          description="Confirme a loja antes de abrir a autorização da Shopee."
        >
          <div className="space-y-5">
            <div className="rounded-xl border border-border bg-background p-4">
              <div className="flex items-start gap-3">
                <Store
                  className="mt-0.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {account.sellerName ?? `Conta ${account.externalId}`}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {companyName}
                  </p>
                </div>
              </div>
              <dl className="mt-4 border-t border-border pt-4">
                <dt className="text-xs text-muted-foreground">
                  Código da loja
                </dt>
                <dd className="mt-1 break-all font-mono text-sm text-foreground">
                  {account.externalId}
                </dd>
              </dl>
            </div>

            <p className="text-sm leading-6 text-muted-foreground">
              Conecte a publicidade da loja{" "}
              <strong className="font-medium text-foreground">
                {account.sellerName ?? `Conta ${account.externalId}`}
              </strong>
              . Na Shopee, escolha esta mesma loja, código{" "}
              <strong className="font-medium text-foreground">
                {account.externalId}
              </strong>
              . Outra loja será recusada para evitar que dados de contas
              diferentes sejam misturados. Para usar outra loja, conecte-a
              primeiro à OrbMetrics e depois ative o Shopee Ads nela.
            </p>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                className="min-h-11 sm:min-h-9"
                disabled={busy}
                onClick={onContinue}
              >
                {busy ? (
                  <Loader2
                    className="motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ExternalLink aria-hidden="true" />
                )}
                Continuar para Shopee Ads
              </Button>
            </div>
          </div>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

export function ManageCompaniesLink() {
  return (
    <Button
      variant="ghost"
      className="min-h-11 shrink-0 sm:min-h-9"
      render={<Link href="/dashboard/empresas" />}
    >
      <Building2 aria-hidden="true" /> Gerenciar empresas
    </Button>
  );
}
