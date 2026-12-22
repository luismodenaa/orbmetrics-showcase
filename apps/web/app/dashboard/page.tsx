import { cookies } from "next/headers";
import { Suspense } from "react";
import { SyncStatusBanner } from "./_components/sync-status-banner";
import { DashboardHeader } from "./_components/dashboard-header";
import { PageHeader } from "./_components/page-header";
import { DashboardConnectEmptyState } from "./_components/dashboard-connect-empty-state";
import { InitialSyncScreen } from "./_components/initial-sync-screen";
import { TaxSetupRequiredScreen } from "./_components/tax-setup-required-screen";
import { MarketplaceActionRequiredScreen } from "./_components/marketplace-action-required-screen";
import { MissingProductCostsNotice } from "./_components/missing-product-costs-notice";
import { ProfitCompositionPopover } from "./_components/profit-composition-popover";
import { ShippingCostAlertNotice } from "./_components/shipping-cost-alert-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricStrip } from "./_components/metric-strip";
import { RevenueProfitChart } from "./_components/revenue-profit-chart";
import { ReputationCard } from "./_components/reputation-card";
import { fetchAdsLiveCost } from "@/lib/api/ads";
import {
  fetchDashboardOverview,
  resolveDashboardPeriod,
} from "./_lib/dashboard-server-data";
import type {
  DashboardAccountAward,
  DashboardMissingProductCostsNotice,
  DashboardPeriod,
  DashboardShippingCostAlert,
  SellerReputationData,
  SyncStatusRow,
} from "@/lib/types/dashboard";

// ─── Fetchers ─────────────────────────────────────────────────────────────────

async function fetchSyncStatus(token: string): Promise<SyncStatusRow[]> {
  const res = await fetch(
    `${process.env.BACKEND_URL}/marketplace-accounts/sync-status`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (!res.ok) {
    throw Object.assign(
      new Error(`marketplace-accounts/sync-status: ${res.status}`),
      {
        status: res.status,
      },
    );
  }
  return (await res.json()) ?? [];
}

async function fetchReputation(
  token: string,
  companyId?: string,
  marketplace?: string,
  marketplaceAccountId?: string,
): Promise<SellerReputationData[]> {
  const url = new URL(
    `${process.env.BACKEND_URL}/marketplace-accounts/reputation`,
  );
  if (marketplaceAccountId) {
    url.searchParams.set("marketplaceAccountId", marketplaceAccountId);
  }
  if (companyId) url.searchParams.set("companyId", companyId);
  if (marketplace) url.searchParams.set("marketplace", marketplace);
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(`marketplace-accounts/reputation: ${res.status}`),
      {
        status: res.status,
      },
    );
  }
  return res.json();
}

async function fetchAccountAwards(
  token: string,
  companyId?: string,
  marketplace?: string,
  marketplaceAccountId?: string,
): Promise<DashboardAccountAward[]> {
  const url = new URL(`${process.env.BACKEND_URL}/dashboard/account-awards`);
  if (marketplace) {
    url.searchParams.set("marketplace", marketplace);
  }
  if (companyId) url.searchParams.set("companyId", companyId);
  if (marketplaceAccountId) {
    url.searchParams.set("marketplaceAccountId", marketplaceAccountId);
  }
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`dashboard/account-awards: ${res.status}`), {
      status: res.status,
    });
  }
  return res.json();
}

async function fetchMissingProductCostsNotice(
  token: string,
  period: DashboardPeriod,
  dateFrom?: string,
  dateTo?: string,
  companyId?: string,
  marketplace?: string,
  marketplaceAccountId?: string,
): Promise<DashboardMissingProductCostsNotice> {
  const url = new URL(
    `${process.env.BACKEND_URL}/dashboard/missing-costs-notice`,
  );
  if (dateFrom && dateTo) {
    url.searchParams.set("dateFrom", dateFrom);
    url.searchParams.set("dateTo", dateTo);
  } else {
    url.searchParams.set("period", period);
  }
  if (marketplace) {
    url.searchParams.set("marketplace", marketplace);
  }
  if (companyId) url.searchParams.set("companyId", companyId);
  if (marketplaceAccountId) {
    url.searchParams.set("marketplaceAccountId", marketplaceAccountId);
  }
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(`dashboard/missing-costs-notice: ${res.status}`),
      {
        status: res.status,
      },
    );
  }
  return res.json();
}

async function fetchShippingCostAlert(
  token: string,
  period: DashboardPeriod,
  dateFrom?: string,
  dateTo?: string,
  companyId?: string,
  marketplace?: string,
  marketplaceAccountId?: string,
): Promise<DashboardShippingCostAlert> {
  const url = new URL(
    `${process.env.BACKEND_URL}/dashboard/shipping-cost-alert`,
  );
  if (dateFrom && dateTo) {
    url.searchParams.set("dateFrom", dateFrom);
    url.searchParams.set("dateTo", dateTo);
  } else {
    url.searchParams.set("period", period);
  }
  if (marketplace) url.searchParams.set("marketplace", marketplace);
  if (companyId) url.searchParams.set("companyId", companyId);
  if (marketplaceAccountId) {
    url.searchParams.set("marketplaceAccountId", marketplaceAccountId);
  }
  const response = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw Object.assign(
      new Error(`dashboard/shipping-cost-alert: ${response.status}`),
      { status: response.status },
    );
  }
  return response.json();
}

function readErrorStatus(error: unknown): number | null {
  return typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : null;
}

function formatBRL(value: number | null | undefined): string {
  return typeof value === "number"
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
}

function formatAdsCost(value: number | null | undefined): string {
  return typeof value === "number"
    ? `Ads − ${formatBRL(Math.abs(value))}`
    : "Ads indisponível";
}

function formatAdsCompositionLabel(value: number | null | undefined): string {
  return typeof value === "number"
    ? `Gasto com Ads: menos ${formatBRL(Math.abs(value))}. Ver composição da margem após Ads`
    : "Gasto com Ads indisponível. Ver composição da margem após Ads";
}

function formatCount(value: number | null | undefined): string {
  return typeof value === "number" ? value.toLocaleString("pt-BR") : "—";
}

function formatPercent(value: number | null | undefined): string {
  return typeof value === "number"
    ? `${value.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}% do faturamento`
    : "Margem indisponível";
}

function buildMissingCostsHref({
  marketplace,
  companyId,
  marketplaceAccountId,
}: {
  marketplace?: string;
  companyId?: string;
  marketplaceAccountId?: string;
}): string {
  const params = new URLSearchParams({
    listingStatus: "active",
    noCost: "true",
  });
  if (marketplace) {
    params.set("marketplace", marketplace);
  }
  if (companyId) params.set("companyId", companyId);
  if (marketplaceAccountId) {
    params.set("marketplaceAccountId", marketplaceAccountId);
  }
  return `/dashboard/products?${params.toString()}`;
}

function buildShippingCostHref(
  alert: DashboardShippingCostAlert | null,
  {
    marketplace,
    companyId,
    marketplaceAccountId,
  }: {
    marketplace?: string;
    companyId?: string;
    marketplaceAccountId?: string;
  },
): string {
  const params = new URLSearchParams({
    systemStatus: "CONFIRMED",
    direction: "INCREASE",
    reviewStatus: "PENDING",
  });
  if (alert) {
    params.set("dateFrom", alert.dateFrom);
    params.set("dateTo", alert.dateTo);
  }
  if (marketplace) params.set("marketplace", marketplace);
  if (companyId) params.set("companyId", companyId);
  if (marketplaceAccountId) {
    params.set("marketplaceAccountId", marketplaceAccountId);
  }
  return `/dashboard/gestao/fretes?${params.toString()}`;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    dateFrom?: string;
    dateTo?: string;
    marketplace?: string;
    companyId?: string;
    marketplaceAccountId?: string;
  }>;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get("orbmetrics_token")?.value ?? "";

  const params = await searchParams;
  const period = resolveDashboardPeriod(params.period);

  const dateFrom = params.dateFrom;
  const dateTo = params.dateTo;
  const marketplace = params.marketplace;
  const companyId = params.companyId;
  const marketplaceAccountId = params.marketplaceAccountId;
  const liveCostPromise = fetchAdsLiveCost({
    companyId,
    marketplace,
    marketplaceAccountId,
  }).catch(() => null);
  const missingCostsNoticePromise = fetchMissingProductCostsNotice(
    token,
    period,
    dateFrom,
    dateTo,
    companyId,
    marketplace,
    marketplaceAccountId,
  ).catch(() => null);
  const shippingCostAlertPromise = fetchShippingCostAlert(
    token,
    period,
    dateFrom,
    dateTo,
    companyId,
    marketplace,
    marketplaceAccountId,
  ).catch(() => null);

  const reputationPromise = fetchReputation(
    token,
    companyId,
    marketplace,
    marketplaceAccountId,
  ).catch(() => [] as SellerReputationData[]);
  const awardsPromise = fetchAccountAwards(
    token,
    companyId,
    marketplace,
    marketplaceAccountId,
  ).catch(() => [] as DashboardAccountAward[]);

  const dashboardFilters = {
    period,
    dateFrom,
    dateTo,
    companyId,
    marketplace,
    marketplaceAccountId,
  };
  const [overviewResult, syncStatusResult] = await Promise.allSettled([
    fetchDashboardOverview(token, dashboardFilters),
    fetchSyncStatus(token),
  ]);

  const firstError = [overviewResult, syncStatusResult].find(
    (result) => result.status === "rejected",
  );

  if (firstError?.status === "rejected") {
    const errorStatus = readErrorStatus(firstError.reason);
    return (
      <div className="space-y-6">
        <Suspense fallback={null}>
          <DashboardHeader
            liveCost={await liveCostPromise}
          />
        </Suspense>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {errorStatus === 400
                ? "Filtro do dashboard inválido"
                : "Não foi possível carregar o dashboard"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {errorStatus === 400
              ? "Revise a conta selecionada e tente novamente. O escopo informado não é mais válido para este usuário."
              : "O servidor não conseguiu responder o dashboard agora. Tente novamente em instantes."}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (
    overviewResult.status !== "fulfilled" ||
    syncStatusResult.status !== "fulfilled"
  ) {
    throw new Error(
      "Dashboard fetch results were not fulfilled after error handling",
    );
  }

  const overview = overviewResult.value;
  const syncStatus = syncStatusResult.value;
  const liveCost = await liveCostPromise;
  const missingCostsNotice = await missingCostsNoticePromise;
  const shippingCostAlert = await shippingCostAlertPromise;
  const reputation = await reputationPromise;
  const awards = await awardsPromise;
  const hasPartialProductCost = (missingCostsNotice?.count ?? 0) > 0;

  const activeAccounts = syncStatus.filter(
    (s: SyncStatusRow) => s.isActive !== false,
  );
  const accountsRequiringTaxSetup = activeAccounts.filter(
    (s: SyncStatusRow) => s.requiresTaxConfiguration,
  );
  const accountsRequiringMarketplaceAction = activeAccounts.filter(
    (s: SyncStatusRow) => Boolean(s.actionRequiredReason),
  );

  // ── 1. Nenhuma conta ativa conectada ──────────────────────────────────────
  if (activeAccounts.length === 0) {
    return <DashboardConnectEmptyState />;
  }

  if (accountsRequiringMarketplaceAction.length > 0 && !overview) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Visão geral"
          description="A conta conectada precisa de uma ação antes de carregar os dados."
        />
        <MarketplaceActionRequiredScreen
          accounts={accountsRequiringMarketplaceAction}
        />
      </div>
    );
  }

  if (accountsRequiringTaxSetup.length > 0 && !overview) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Visão geral"
          description="Conclua a configuração tributária para liberar os indicadores."
        />
        <TaxSetupRequiredScreen accounts={accountsRequiringTaxSetup} />
      </div>
    );
  }

  // ── 2. Sync inicial em andamento (primeira conexão, sem dados ainda) ──────
  const isInitialSync = activeAccounts.some(
    (s: SyncStatusRow) =>
      !s.requiresTaxConfiguration &&
      !s.actionRequiredReason &&
      (s.syncStatus === "syncing" || s.syncStatus === "pending") &&
      s.onboardingState !== "core_ready" &&
      !s.lastSyncAt,
  );

  if (isInitialSync && !overview) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Visão geral"
          description="Estamos preparando os primeiros dados da sua operação."
        />
        <InitialSyncScreen syncStatus={syncStatus} />
      </div>
    );
  }

  return (
    <div>
      {/* Header com seletor de período */}
      <Suspense fallback={null}>
        <DashboardHeader liveCost={liveCost} />
      </Suspense>

      <div className="mb-6 space-y-3">
        <SyncStatusBanner initialSyncStatus={syncStatus} />
        <ShippingCostAlertNotice
          alert={shippingCostAlert}
          href={buildShippingCostHref(shippingCostAlert, {
            companyId,
            marketplace,
            marketplaceAccountId,
          })}
        />
        <MissingProductCostsNotice
          notice={missingCostsNotice}
          href={buildMissingCostsHref({
            companyId,
            marketplace,
            marketplaceAccountId,
          })}
          scopeKey={marketplaceAccountId ?? companyId ?? marketplace ?? "all"}
        />
      </div>

      <div className="space-y-5">
        <MetricStrip
          items={[
            {
              label: "Faturamento",
              value: formatBRL(overview?.summary.totalRevenue),
              delta: overview?.summary.totalRevenueDelta,
            },
            {
              label: "Pedidos",
              value: formatCount(overview?.summary.totalOrders),
              delta: overview?.summary.totalOrdersDelta,
            },
            {
              label: "Margem de contribuição",
              value: formatBRL(overview?.summary.contributionProfit),
              delta: overview?.summary.contributionProfitDelta,
              supporting: formatPercent(overview?.summary.contributionMargin),
              action: (
                <ProfitCompositionPopover
                  trigger="Ver composição"
                  triggerLabel="Ver composição da margem de contribuição"
                  triggerTone="action"
                  fees={overview?.summary.fees}
                  shippingCosts={overview?.summary.shippingCosts}
                  productCost={overview?.summary.cmv}
                  taxes={overview?.summary.taxes}
                  contributionProfit={overview?.summary.contributionProfit}
                  adSpend={overview?.summary.adSpend}
                  netProfitAfterAds={overview?.summary.netProfitAfterAds}
                  hasPartialProductCost={hasPartialProductCost}
                />
              ),
              state:
                (overview?.summary.contributionProfit ?? 0) < 0
                  ? "danger"
                  : "positive",
            },
            {
              label: "Margem após Ads",
              value: formatBRL(overview?.summary.netProfitAfterAds),
              delta: overview?.summary.netProfitAfterAdsDelta,
              supporting: formatPercent(overview?.summary.netMarginAfterAds),
              action: (
                <ProfitCompositionPopover
                  trigger={formatAdsCost(overview?.summary.adSpend)}
                  triggerLabel={formatAdsCompositionLabel(
                    overview?.summary.adSpend,
                  )}
                  triggerTone="cost"
                  fees={overview?.summary.fees}
                  shippingCosts={overview?.summary.shippingCosts}
                  productCost={overview?.summary.cmv}
                  taxes={overview?.summary.taxes}
                  contributionProfit={overview?.summary.contributionProfit}
                  adSpend={overview?.summary.adSpend}
                  netProfitAfterAds={overview?.summary.netProfitAfterAds}
                  hasPartialProductCost={hasPartialProductCost}
                />
              ),
              state:
                (overview?.summary.netProfitAfterAds ?? 0) < 0
                  ? "danger"
                  : "positive",
            },
          ]}
        />

        <div
          className={
            reputation.length > 0 || awards.length > 0
              ? "grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"
              : "grid gap-5"
          }
        >
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Faturamento e lucro após Ads</CardTitle>
              <p className="text-sm text-muted-foreground">
                Evolução diária do resultado consolidado no período selecionado.
              </p>
            </CardHeader>
            <CardContent>
              <RevenueProfitChart data={overview?.chartData ?? []} />
            </CardContent>
          </Card>
          {reputation.length > 0 || awards.length > 0 ? (
            <ReputationCard reputation={reputation} awards={awards} variant="compact" />
          ) : null}
        </div>
      </div>
    </div>
  );
}
