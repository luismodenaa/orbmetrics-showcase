"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Tag,
  AlertCircle,
  Plus,
  LayoutGrid,
  Trophy,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "../../_components/page-header";
import { KpiCard } from "../../_components/kpi-card";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { useDashboardFilters } from "../../_hooks/use-dashboard-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { PromotionCard } from "./_components/promotion-card";
import { PromotionMarginEfficiencyKpiCard } from "./_components/promotion-margin-efficiency-kpi-card";
import { SelectCampaignAccountDialog } from "./_components/select-campaign-account-dialog";
import { PromotionProcessingDrawer } from "./_components/promotion-processing-drawer";
import { PromotionProcessingSection } from "./_components/promotion-processing-section";
import { usePromotionMutations } from "./_hooks/use-promotion-mutations";
import {
  getPlatformPromotionClassification,
  isLightningPromotion,
  isPlatformPromotion,
  isSellerPromotion,
  PLATFORM_PROMOTION_CLASSIFICATIONS,
  PLATFORM_PROMOTION_CLASSIFICATION_LABELS,
} from "./_lib/promotion-business-rules";
import type { PlatformPromotionClassification } from "./_lib/promotion-business-rules";
import type {
  Promotion,
  PromotionPerformanceOverviewResponse,
  PromotionsListResponse,
} from "@/lib/types/promotions";
import { PROMOTION_TYPE_LABELS } from "@/lib/types/promotions";
import type { Notification } from "@/lib/types/notification";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import { userHasScreenPermission } from "@/lib/permissions";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { getAvailableMarketplacesForFeature } from "@/lib/marketplace-product-availability";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";

type PromotionTabFilter = "all" | "seller" | PlatformPromotionClassification;

const SELLER_LISTABLE_STATUSES = new Set(["started", "pending", "finished"]);
const PLATFORM_LISTABLE_STATUSES = new Set(["started", "pending"]);
const PROMOTION_STATUS_SORT_ORDER: Record<string, number> = {
  started: 0,
  pending: 1,
  candidate: 2,
  finished: 3,
};

const PROMOTION_TABS: { key: PromotionTabFilter; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "seller", label: "Criadas por você" },
  ...PLATFORM_PROMOTION_CLASSIFICATIONS,
];

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2,
  });
}

function formatBRLShort(v: number) {
  return v >= 1000
    ? `R$ ${(v / 1000).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      })} mil`
    : formatBRL(v);
}

function formatInteger(v: number) {
  return v.toLocaleString("pt-BR");
}

function formatPercent(v: number) {
  return `${v.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function formatDiscountShareDetail(
  percent: number,
  percentClassName?: string,
) {
  const accent =
    percentClassName ??
    (percent > 0 ? "text-foreground" : "text-muted-foreground");

  return (
    <span className="flex items-center gap-1.5 text-sm">
      <span className={cn("font-bold tabular-nums", accent)}>
        {formatPercent(percent)}
      </span>
      <span className="font-normal text-muted-foreground">do desconto</span>
    </span>
  );
}

function formatEfficiency(v: number | null) {
  if (v === null) return "—";
  return `${v.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  })}x`;
}

function formatDateShort(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

type OverviewChartDatum = PromotionPerformanceOverviewResponse["points"][number] & {
  dateLabel: string;
  marginPercent: number;
};

interface OverviewTooltipPayload {
  payload?: OverviewChartDatum;
}

function OverviewPerformanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: OverviewTooltipPayload[];
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div
      className="min-w-56 rounded-lg border border-border bg-card p-3 text-xs shadow-lg"
      style={{ pointerEvents: "none" }}
    >
      <p className="mb-2 font-semibold text-foreground">{point.dateLabel}</p>
      <div className="space-y-1.5 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#6366f1]" />
            Receita bruta
          </span>
          <span className="font-medium tabular-nums text-foreground">
            {formatBRL(point.revenue)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#10b981]" />
            Margem de contribuição
          </span>
          <span className="text-right font-medium tabular-nums text-foreground">
            {formatBRL(point.grossProfit)}
            <span className="ml-1 text-muted-foreground">
              ({formatPercent(point.marginPercent)})
            </span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
            Unidades
          </span>
          <span className="font-medium tabular-nums text-foreground">
            {formatInteger(point.unitsCount)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1.5">
          <span>Pedidos</span>
          <span className="font-medium tabular-nums text-foreground">
            {formatInteger(point.ordersCount)}
          </span>
        </div>
      </div>
    </div>
  );
}

function isListablePromotion(promotion: Promotion): boolean {
  if (isSellerPromotion(promotion.type)) {
    return SELLER_LISTABLE_STATUSES.has(promotion.status);
  }

  if (promotion.status === "finished") {
    return Boolean(promotion.has_participation);
  }

  return PLATFORM_LISTABLE_STATUSES.has(promotion.status);
}

function sortPromotionsByOrigin(promotions: Promotion[]): Promotion[] {
  return [...promotions].sort((a, b) => {
    const originDiff =
      Number(isPlatformPromotion(a.type)) - Number(isPlatformPromotion(b.type));
    if (originDiff !== 0) return originDiff;

    const statusDiff =
      (PROMOTION_STATUS_SORT_ORDER[a.status] ?? 99) -
      (PROMOTION_STATUS_SORT_ORDER[b.status] ?? 99);
    if (statusDiff !== 0) return statusDiff;

    const aDate = a.finish_date ? new Date(a.finish_date).getTime() : null;
    const bDate = b.finish_date ? new Date(b.finish_date).getTime() : null;

    if (aDate !== null && bDate === null) return -1;
    if (aDate === null && bDate !== null) return 1;
    if (aDate !== null && bDate !== null) {
      return a.status === "finished" ? bDate - aDate : aDate - bDate;
    }

    const nameDiff = a.name.localeCompare(b.name, "pt-BR");
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  });
}

async function fetchPromotions(
  scope: {
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
  signal?: AbortSignal,
): Promise<Promotion[]> {
  const params = new URLSearchParams();
  if (scope.companyId) params.set("companyId", scope.companyId);
  if (scope.marketplace) params.set("marketplace", scope.marketplace);
  if (scope.marketplaceAccountId) {
    params.set("marketplaceAccountId", scope.marketplaceAccountId);
  }
  const res = await fetch(
    `/api/promotions?${params.toString()}`,
    { cache: "no-store", signal },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? body?.error ?? "Erro ao carregar promoções.");
  }
  const data: PromotionsListResponse = await res.json();
  return data.results ?? [];
}

async function fetchPromotionOverview(
  scope: {
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
  period: DashboardPeriod,
  customRange?: { dateFrom: string; dateTo: string },
  signal?: AbortSignal,
): Promise<PromotionPerformanceOverviewResponse> {
  const params = new URLSearchParams();
  if (scope.companyId) params.set("companyId", scope.companyId);
  if (scope.marketplace) params.set("marketplace", scope.marketplace);
  if (scope.marketplaceAccountId) {
    params.set("marketplaceAccountId", scope.marketplaceAccountId);
  }
  if (customRange) {
    params.set("dateFrom", customRange.dateFrom);
    params.set("dateTo", customRange.dateTo);
  } else {
    params.set("period", period);
  }
  const res = await fetch(
    `/api/promotions/performance/overview?${params.toString()}`,
    { cache: "no-store", signal },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(
      body?.message ??
        body?.error ??
        "Erro ao carregar performance atribuída.",
    );
  }
  return res.json();
}

function PerformanceOverviewSection({
  overview,
  loading,
  error,
  onOpenCampaign,
}: {
  overview: PromotionPerformanceOverviewResponse | null;
  loading: boolean;
  error: string | null;
  onOpenCampaign: (promotionId: string, marketplaceAccountId: string) => void;
}) {
  const summary = overview?.summary ?? {
    revenue: 0,
    grossProfit: 0,
    profitMargin: 0,
    unitsCount: 0,
    ordersCount: 0,
    itemsCount: 0,
    discountTotal: 0,
    discountSeller: 0,
    discountMeli: 0,
    discountEfficiency: null,
    meliSharePercent: 0,
    campaignsWithSales: 0,
    campaignsWithoutSales: 0,
  };
  const hasPerformance = summary.revenue > 0 || summary.unitsCount > 0;
  const chartData: OverviewChartDatum[] = (overview?.points ?? []).map((point) => ({
    ...point,
    dateLabel: formatDateShort(point.date),
    marginPercent:
      point.revenue + point.discountMeli > 0
        ? (point.grossProfit / (point.revenue + point.discountMeli)) * 100
        : 0,
  }));
  const maxCampaignProfit = Math.max(
    ...((overview?.profitRanking ?? []).map((campaign) =>
      Math.abs(campaign.grossProfit),
    )),
    0,
  );
  const maxOriginRevenue = Math.max(
    ...((overview?.byOrigin ?? []).map((origin) => origin.revenue)),
    0,
  );
  const topCampaigns = (overview?.profitRanking ?? []).slice(0, 5);
  const lowMarginProducts = overview?.lowMarginProducts ?? [];
  const sellerSharePercent =
    summary.discountTotal > 0
      ? (summary.discountSeller / summary.discountTotal) * 100
      : 0;

  const metrics = [
    {
      label: "Receita",
      value: formatBRL(summary.revenue),
      tooltip: METRIC_TOOLTIPS.promotionRevenue,
    },
    {
      label: "Desconto vendedor",
      value: formatBRL(summary.discountSeller),
      detail: formatDiscountShareDetail(
        sellerSharePercent,
        summary.discountSeller > 0
          ? "text-amber-600 dark:text-amber-400"
          : "text-muted-foreground",
      ),
      tooltip: METRIC_TOOLTIPS.promotionSellerDiscount,
      isCost: summary.discountSeller > 0,
    },
    {
      label: "Co-Participação Marketplace",
      value: formatBRL(summary.discountMeli),
      detail: formatDiscountShareDetail(
        summary.meliSharePercent,
        summary.meliSharePercent > 0
          ? "text-blue-600 dark:text-blue-400"
          : "text-muted-foreground",
      ),
      tooltip: METRIC_TOOLTIPS.promotionMeliSubsidy,
    },
  ];

  return (
    <section className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-3 text-sm text-muted-foreground">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          loading={loading && !overview}
          {...metrics[0]}
        />
        <KpiCard
          loading={loading && !overview}
          {...metrics[1]}
        />
        <KpiCard
          loading={loading && !overview}
          {...metrics[2]}
        />
        <PromotionMarginEfficiencyKpiCard
          loading={loading && !overview}
          marginValue={formatBRL(summary.grossProfit)}
          marginPercent={formatPercent(summary.profitMargin)}
          efficiencyValue={formatEfficiency(summary.discountEfficiency)}
          isPositiveMargin={summary.grossProfit >= 0}
        />
      </div>

      <Card>
          <CardHeader className="border-b border-border/60 px-4 pb-3 pt-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Evolução
                  </p>
                  <MetricTooltip {...METRIC_TOOLTIPS.promotionOverviewEvolution} />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  Receita, margem de contribuição e unidades atribuídas
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2 py-1">
                  <span className="h-2 w-2 rounded-full bg-[#6366f1]" />
                  Receita bruta
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2 py-1">
                  <span className="h-2 w-2 rounded-full bg-[#10b981]" />
                  Margem de contribuição
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2 py-1">
                  <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
                  Unidades
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            {loading && !overview ? (
              <div className="h-[260px] animate-pulse rounded-lg bg-muted" />
            ) : !hasPerformance ? (
              <div className="flex h-[260px] items-center justify-center text-center text-sm text-muted-foreground">
                Ainda não há vendas atribuídas no período.
              </div>
            ) : (
              <div className="h-[260px] min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="promotionsOverviewRevenue"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0.03} />
                      </linearGradient>
                      <linearGradient
                        id="promotionsOverviewContribution"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient
                        id="promotionsOverviewUnits"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--color-border)"
                    />
                    <XAxis
                      dataKey="dateLabel"
                      tick={{
                        fontSize: 11,
                        fill: "var(--color-muted-foreground)",
                      }}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      yAxisId="currency"
                      tickFormatter={(value) => formatBRLShort(Number(value))}
                      tick={{
                        fontSize: 11,
                        fill: "var(--color-muted-foreground)",
                      }}
                      axisLine={false}
                      tickLine={false}
                      width={62}
                    />
                    <YAxis
                      yAxisId="units"
                      orientation="right"
                      tickFormatter={(value) => formatInteger(Number(value))}
                      tick={{
                        fontSize: 11,
                        fill: "var(--color-muted-foreground)",
                      }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      content={<OverviewPerformanceTooltip />}
                    />
                    <Area
                      type="monotone"
                      yAxisId="currency"
                      dataKey="revenue"
                      stroke="#6366f1"
                      strokeWidth={2.25}
                      fill="url(#promotionsOverviewRevenue)"
                      dot={false}
                      activeDot={{ r: 4, fill: "#6366f1" }}
                    />
                    <Area
                      type="monotone"
                      yAxisId="currency"
                      dataKey="grossProfit"
                      stroke="#10b981"
                      strokeWidth={2.25}
                      fill="url(#promotionsOverviewContribution)"
                      dot={false}
                      activeDot={{ r: 4, fill: "#10b981" }}
                    />
                    <Area
                      type="monotone"
                      yAxisId="units"
                      dataKey="unitsCount"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      fill="url(#promotionsOverviewUnits)"
                      dot={chartData.length <= 7}
                      activeDot={{ r: 4, fill: "#f59e0b" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
      </Card>

      <div className="grid gap-4 grid-cols-1 xl:grid-cols-3">
        <Card className="h-full">
          <CardHeader className="border-b border-border/60 px-4 pb-3 pt-4">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Comparativo
              </p>
              <MetricTooltip {...METRIC_TOOLTIPS.promotionOverviewByOrigin} />
            </div>
            <p className="text-sm font-semibold text-foreground">
              Por origem da campanha
            </p>
          </CardHeader>
          <CardContent className="space-y-4 p-4">
            {(overview?.byOrigin ?? []).map((origin) => {
              const width =
                maxOriginRevenue > 0
                  ? Math.max(8, (origin.revenue / maxOriginRevenue) * 100)
                  : 0;
              return (
                <div key={origin.origin} className="space-y-2">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {origin.label}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatInteger(origin.campaignsCount)} campanhas ·{" "}
                        {formatInteger(origin.unitsCount)} un.
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-foreground">
                        {formatBRL(origin.revenue)}
                      </p>
                      <p
                        className={cn(
                          "text-[11px]",
                          origin.grossProfit >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive",
                        )}
                      >
                        {formatPercent(origin.profitMargin)}
                      </p>
                    </div>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        origin.origin === "seller"
                          ? "bg-primary"
                          : "bg-blue-500",
                      )}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {!loading && (overview?.byOrigin ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Sem origem de campanha para comparar.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardHeader className="border-b border-border/60 px-4 pb-3 pt-4">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Ranking por lucro
                  </p>
                  <MetricTooltip {...METRIC_TOOLTIPS.promotionOverviewProfitRanking} />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  Campanhas mais lucrativas
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            {loading && !overview ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-12 animate-pulse rounded-lg bg-muted"
                  />
                ))}
              </div>
            ) : topCampaigns.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem campanhas com vendas atribuídas.
              </p>
            ) : (
              <div className="space-y-3">
                {topCampaigns.map((campaign) => {
                  const width =
                    maxCampaignProfit > 0
                      ? Math.max(
                          8,
                          (Math.abs(campaign.grossProfit) / maxCampaignProfit) *
                            100,
                        )
                      : 0;
                  const typeLabel =
                    isLightningPromotion(campaign.type, campaign.id)
                      ? PROMOTION_TYPE_LABELS.LIGHTNING
                      : PROMOTION_TYPE_LABELS[campaign.type] ?? campaign.type;
                  return (
                    <button
                      key={`${campaign.marketplaceAccountId}:${campaign.id}`}
                      type="button"
                      onClick={() =>
                        onOpenCampaign(campaign.id, campaign.marketplaceAccountId)
                      }
                      className="block w-full rounded-lg text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="space-y-1.5 p-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {campaign.name}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {typeLabel} · {formatInteger(campaign.unitsCount)} un.
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p
                              className={cn(
                                "text-sm font-semibold",
                                campaign.grossProfit >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-destructive",
                              )}
                            >
                              {formatBRL(campaign.grossProfit)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {formatBRL(campaign.revenue)}
                            </p>
                          </div>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              campaign.grossProfit >= 0
                                ? "bg-emerald-500"
                                : "bg-destructive",
                            )}
                            style={{ width: `${width}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardHeader className="border-b border-border/60 px-4 pb-3 pt-4">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Margem baixa
              </p>
              <MetricTooltip {...METRIC_TOOLTIPS.promotionOverviewLowMargin} />
            </div>
            <p className="text-sm font-semibold text-foreground">
              Produtos campeões em risco
            </p>
          </CardHeader>
          <CardContent className="p-4">
            {loading && !overview ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-10 animate-pulse rounded-lg bg-muted"
                  />
                ))}
              </div>
            ) : lowMarginProducts.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem produtos vendidos com margem baixa.
              </p>
            ) : (
              <div className="space-y-3">
                {lowMarginProducts.map((product) => (
                  <div
                    key={`${product.marketplaceAccountId ?? "unknown"}:${product.mlItemId}`}
                    className="flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {product.title ?? product.mlItemId}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatInteger(product.unitsCount)} un. · {product.mlItemId}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={cn(
                          "text-sm font-semibold",
                          product.profitMargin < 0
                            ? "text-destructive"
                            : "text-amber-600 dark:text-amber-400",
                        )}
                      >
                        {formatPercent(product.profitMargin)}
                      </p>
                      <p
                        className={cn(
                          "text-[11px]",
                          product.grossProfit >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive",
                        )}
                      >
                        {formatBRL(product.grossProfit)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

function isPlatformClassificationTab(
  filter: PromotionTabFilter,
): filter is PlatformPromotionClassification {
  return filter !== "all" && filter !== "seller";
}

function EmptyState({ filter }: { filter: PromotionTabFilter }) {
  const messages: Record<"all" | "seller", { title: string; body: string }> = {
    all: {
      title: "Nenhuma promoção encontrada",
      body: "O escopo selecionado não tem campanhas do vendedor nem campanhas de marketplace para exibir.",
    },
    seller: {
      title: "Nenhuma campanha do vendedor",
      body: "Não há campanhas do vendedor ativas, agendadas ou finalizadas.",
    },
  };

  const { title, body } = isPlatformClassificationTab(filter)
      ? {
        title: "Nenhuma campanha nesta classificação",
        body: `Não há campanhas de marketplace na classificação ${PLATFORM_PROMOTION_CLASSIFICATION_LABELS[filter]} para exibir.`,
      }
    : messages[filter];

  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted mb-4">
        <LayoutGrid className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="text-sm font-semibold text-foreground mb-1">{title}</p>
      <p className="text-xs text-muted-foreground max-w-xs">{body}</p>
    </div>
  );
}

export default function PromocoesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsString = searchParams.toString();
  const processingRequestId = searchParams.get("processamento");
  const {
    period,
    setPeriod,
    dateFrom,
    dateTo,
    isCustom,
    setCustomRange,
    marketplace,
    companyId,
    marketplaceAccountId,
    setScope,
    isPending,
  } = useDashboardFilters();
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "management.promotions", "write");
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [overview, setOverview] =
    useState<PromotionPerformanceOverviewResponse | null>(null);
  const [loadingPromotions, setLoadingPromotions] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [promotionFilter, setPromotionFilter] =
    useState<PromotionTabFilter>("all");
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const promotionsRequestRef = useRef<AbortController | null>(null);
  const overviewRequestRef = useRef<AbortController | null>(null);
  const {
    active: activeMutations,
    recent: recentMutations,
    loading: loadingMutations,
    refreshError: mutationRefreshError,
    refresh: refreshMutations,
  } = usePromotionMutations({
    companyId,
    marketplace,
    marketplaceAccountId,
  });

  // Keep the latest scope response authoritative when filters change quickly.
  const loadPromotions = useCallback(async () => {
    promotionsRequestRef.current?.abort();
    const controller = new AbortController();
    promotionsRequestRef.current = controller;
    setLoadingPromotions(true);
    setError(null);
    try {
      const data = await fetchPromotions({
        companyId,
        marketplace,
        marketplaceAccountId,
      }, controller.signal);
      setPromotions(data);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao carregar promoções. Tente novamente.",
      );
    } finally {
      if (promotionsRequestRef.current === controller) {
        setLoadingPromotions(false);
      }
    }
  }, [companyId, marketplace, marketplaceAccountId]);

  const loadOverview = useCallback(
    async (
      customRange?: { dateFrom: string; dateTo: string } | null,
    ) => {
      overviewRequestRef.current?.abort();
      const controller = new AbortController();
      overviewRequestRef.current = controller;
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const data = await fetchPromotionOverview(
          { companyId, marketplace, marketplaceAccountId },
          period,
          customRange ?? undefined,
          controller.signal,
        );
        setOverview(data);
      } catch (err) {
        if (controller.signal.aborted) return;
        setOverviewError(
          err instanceof Error
            ? err.message
            : "Erro ao carregar performance atribuída.",
        );
        setOverview(null);
      } finally {
        if (overviewRequestRef.current === controller) {
          setLoadingOverview(false);
        }
      }
    },
    [companyId, marketplace, marketplaceAccountId, period],
  );

  useEffect(() => {
    void loadPromotions();
    return () => promotionsRequestRef.current?.abort();
  }, [loadPromotions]);

  useEffect(() => {
    const customRange =
      dateFrom && dateTo ? { dateFrom, dateTo } : null;
    void loadOverview(customRange);
    return () => overviewRequestRef.current?.abort();
  }, [
    dateFrom,
    dateTo,
    loadOverview,
  ]);

  useEffect(() => {
    function handlePromotionNotification(event: Event) {
      const notification = (event as CustomEvent<Notification>).detail;
      if (!notification?.type.startsWith("PROMOTION_PROCESSING_")) return;
      if (
        marketplaceAccountId &&
        notification.data?.marketplaceAccountId !== marketplaceAccountId
      ) return;
      void loadPromotions();
      const customRange =
        dateFrom && dateTo
          ? { dateFrom, dateTo }
          : null;
      void loadOverview(customRange);
    }

    window.addEventListener("orbmetrics:notification", handlePromotionNotification);
    return () =>
      window.removeEventListener(
        "orbmetrics:notification",
        handlePromotionNotification,
      );
  }, [
    marketplaceAccountId,
    dateFrom,
    dateTo,
    loadPromotions,
    loadOverview,
  ]);

  const listablePromotions = useMemo(
    () => sortPromotionsByOrigin(promotions.filter(isListablePromotion)),
    [promotions],
  );
  const platformPromotions = useMemo(
    () => listablePromotions.filter((p) => isPlatformPromotion(p.type)),
    [listablePromotions],
  );
  const platformClassificationCounts = useMemo(() => {
    const counts = PLATFORM_PROMOTION_CLASSIFICATIONS.reduce(
      (acc, classification) => {
        acc[classification.key] = 0;
        return acc;
      },
      {} as Record<PlatformPromotionClassification, number>,
    );

    for (const promotion of platformPromotions) {
      const classification = getPlatformPromotionClassification(promotion);
      counts[classification] += 1;
    }

    return counts;
  }, [platformPromotions]);
  const filteredPromotions = useMemo(() => {
    if (promotionFilter === "all") {
      return listablePromotions;
    }
    if (promotionFilter === "seller") {
      return listablePromotions.filter((p) => isSellerPromotion(p.type));
    }
    return platformPromotions.filter(
      (p) => getPlatformPromotionClassification(p) === promotionFilter,
    );
  }, [listablePromotions, platformPromotions, promotionFilter]);

  const countByFilter = (filter: PromotionTabFilter) => {
    if (filter === "all") {
      return listablePromotions.length;
    }
    if (filter === "seller") {
      return listablePromotions.filter((p) => isSellerPromotion(p.type)).length;
    }
    return platformClassificationCounts[filter];
  };
  const openCreateCampaign = useCallback(() => {
    setAccountDialogOpen(true);
  }, []);
  const closeAccountDialog = useCallback(() => {
    setAccountDialogOpen(false);
  }, []);
  const createCampaignForAccount = useCallback(
    (accountId: string) => {
      setAccountDialogOpen(false);
      router.push(`/dashboard/gestao/promocoes/nova?accountId=${accountId}`);
    },
    [router],
  );
  const openDuplicateCampaign = (promotion: Promotion) => {
    const params = new URLSearchParams({
      accountId: promotion.marketplaceAccountId,
      from: "list",
    });
    router.push(
      `/dashboard/gestao/promocoes/${promotion.id}/duplicar?${params.toString()}`,
    );
  };
  const openParticipateCampaign = (promotion: Promotion) => {
    const params = new URLSearchParams({
      accountId: promotion.marketplaceAccountId,
      from: "list",
    });
    router.push(
      `/dashboard/gestao/promocoes/${promotion.id}/participar?${params.toString()}`,
    );
  };
  const openCampaignDetails = (
    promotionId: string,
    promotionMarketplaceAccountId: string,
  ) => {
    router.push(
      `/dashboard/gestao/promocoes/${promotionId}?accountId=${promotionMarketplaceAccountId}`,
    );
  };
  const openProcessing = useCallback(
    (requestId: string) => {
      const next = new URLSearchParams(searchParamsString);
      next.set("processamento", requestId);
      router.replace(`/dashboard/gestao/promocoes?${next.toString()}`, {
        scroll: false,
      });
    },
    [router, searchParamsString],
  );
  const closeProcessing = useCallback(() => {
    const next = new URLSearchParams(searchParamsString);
    next.delete("processamento");
    const query = next.toString();
    router.replace(
      `/dashboard/gestao/promocoes${query ? `?${query}` : ""}`,
      { scroll: false },
    );
  }, [router, searchParamsString]);
  const handleProcessingTerminal = useCallback(() => {
    void refreshMutations();
    void loadPromotions();
  }, [loadPromotions, refreshMutations]);

  return (
    <>
      <div className="space-y-6">
        <PageHeader
          icon={Tag}
          title="Promoções"
          description="Acompanhe promoções e performance de empresas, canais e contas em uma visão unificada."
          actions={
            canWrite ? (
              <Button size="sm" className="gap-1.5" onClick={openCreateCampaign}>
                <Plus className="w-4 h-4" />
                Criar campanha
              </Button>
            ) : null
          }
        />

        <GlobalFilterBar
          companyId={companyId}
          marketplace={marketplace}
          marketplaceAccountId={marketplaceAccountId}
          onScopeChange={setScope}
          scopeAllowedMarketplaces={getAvailableMarketplacesForFeature(
            "promotions",
          )}
          period={period}
          dateFrom={isCustom ? dateFrom : undefined}
          dateTo={isCustom ? dateTo : undefined}
          onPeriodChange={setPeriod}
          onCustomRangeApply={setCustomRange}
          isPending={isPending}
        />

        <PromotionProcessingSection
          active={activeMutations}
          recent={recentMutations}
          loading={loadingMutations}
          refreshError={mutationRefreshError}
          highlightedRequestId={processingRequestId}
          onOpen={openProcessing}
        />

        <PerformanceOverviewSection
          overview={overview}
          loading={loadingOverview}
          error={overviewError}
          onOpenCampaign={openCampaignDetails}
        />

        {/* Filter tabs */}
        <div className="flex items-center gap-1 border-b border-border/60 overflow-x-auto">
          {PROMOTION_TABS.map(({ key, label }) => {
            const count = countByFilter(key);
            const isActive = promotionFilter === key;
            return (
              <button
                key={key}
                onClick={() => setPromotionFilter(key)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer",
                  isActive
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
                )}
              >
                {label}
                {count > 0 && (
                  <span
                    className={cn(
                      "text-[10px] rounded-full px-1.5 py-0.5 font-semibold leading-none",
                      isActive
                        ? "bg-primary/15 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Error state */}
        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-3 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Content */}
        {loadingPromotions ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-52 rounded-xl border border-border bg-card animate-pulse"
              />
            ))}
          </div>
        ) : filteredPromotions.length === 0 ? (
          <EmptyState filter={promotionFilter} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPromotions.map((promotion) => (
              <PromotionCard
                key={`${promotion.marketplaceAccountId}:${promotion.id}`}
                promotion={promotion}
                accountId={promotion.marketplaceAccountId}
                canWrite={canWrite}
                onDuplicate={openDuplicateCampaign}
                onParticipate={openParticipateCampaign}
              />
            ))}
          </div>
        )}
      </div>

      <SelectCampaignAccountDialog
        open={accountDialogOpen}
        onClose={closeAccountDialog}
        onConfirm={createCampaignForAccount}
      />
      {processingRequestId && (
        <PromotionProcessingDrawer
          key={processingRequestId}
          requestId={processingRequestId}
          onClose={closeProcessing}
          onTerminal={handleProcessingTerminal}
        />
      )}
    </>
  );
}
