"use client";

import type { ReactNode } from "react";
import { XCircle, RotateCcw, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { KpiCard } from "./kpi-card";
import { ProfitChart } from "./profit-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  MetricTooltip,
  type MetricTooltipProps,
} from "@/components/ui/metric-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import type {
  DashboardSummary,
  DashboardChartPoint,
} from "@/lib/types/dashboard";
import { cn } from "@/lib/utils";
import { kpiCardToneClass } from "../_lib/kpi-card-tones";

type MaybeNumber = number | null | undefined;

function hasNumber(value: MaybeNumber): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatBRL(value: MaybeNumber) {
  if (!hasNumber(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatPct(value: MaybeNumber) {
  if (!hasNumber(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatCount(value: MaybeNumber) {
  if (!hasNumber(value)) return "—";
  return value.toLocaleString("pt-BR");
}

function MarginBadge({ margin }: { margin: MaybeNumber }) {
  if (!hasNumber(margin)) {
    return <span className="text-sm font-medium text-muted-foreground">—</span>;
  }

  const color =
    margin > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : margin < 0
      ? "text-destructive/80"
      : "text-muted-foreground";

  return (
    <span className={cn("flex items-center gap-1.5 text-sm font-bold", color)}>
      {formatPct(margin)}
      <span className="font-normal text-muted-foreground">margem</span>
    </span>
  );
}

function DeltaBadge({
  delta,
  suffix = "%",
}: {
  delta?: MaybeNumber;
  suffix?: string;
}) {
  if (!hasNumber(delta)) return null;

  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Minus className="h-3 w-3" />
        0{suffix}
        <MetricTooltip {...METRIC_TOOLTIPS.delta} />
      </span>
    );
  }

  const positive = delta > 0;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        positive
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-destructive/80",
      )}
    >
      {positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {positive ? "+" : ""}
      {Math.abs(delta).toFixed(1)}
      {suffix}
      <MetricTooltip {...METRIC_TOOLTIPS.delta} />
    </span>
  );
}

function ChartSkeleton() {
  return (
    <div className="flex h-45 items-end gap-1 px-2 pt-4">
      {Array.from({ length: 20 }).map((_, i) => (
        <div key={i} className="flex-1" style={{ height: `${30 + ((i * 17) % 60)}%` }}>
          <Skeleton className="h-full w-full rounded-sm" />
        </div>
      ))}
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-4 w-24 rounded" />
      <Skeleton className="h-7 w-36 rounded" />
      <Skeleton className="h-3 w-16 rounded" />
    </div>
  );
}

function SubValueRow({
  label,
  value,
  icon,
  negative = false,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  negative?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span
        className={cn(
          "shrink-0 font-medium",
          negative ? "text-destructive" : "text-amber-600",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function KpiMetricBlock({
  label,
  tooltip,
  value,
  delta,
  bordered,
}: {
  label: string;
  tooltip: MetricTooltipProps;
  value: string;
  delta?: ReactNode;
  bordered?: "right" | "bottom";
}) {
  return (
    <div
      className={cn(
        "min-w-0",
        bordered === "right" &&
          "border-b border-border pb-4 @sm:border-r @sm:border-b-0 @sm:pb-0 @sm:pr-3",
        bordered === "bottom" && "@sm:pl-1",
      )}
    >
      <div className="mb-1 flex min-w-0 items-start gap-1">
        <p className="text-[11px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground @sm:text-xs">
          {label}
        </p>
        <MetricTooltip {...tooltip} />
      </div>
      <p className="mb-1.5 text-xl font-bold leading-none text-foreground @sm:text-2xl">
        {value}
      </p>
      {delta}
    </div>
  );
}

function KpiSplitMetrics({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 @sm:grid-cols-2 @sm:gap-4">{children}</div>
  );
}

function OrdersKpiCard({
  summary,
  loading,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
}) {
  return (
    <Card className={cn("@container", kpiCardToneClass("cyan"))}>
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <KpiSkeleton />
        ) : (
          <>
            <KpiSplitMetrics>
              <KpiMetricBlock
                label="Pedidos"
                tooltip={METRIC_TOOLTIPS.orders}
                value={formatCount(summary?.totalOrders)}
                delta={<DeltaBadge delta={summary?.totalOrdersDelta} />}
                bordered="right"
              />
              <KpiMetricBlock
                label="Unid. Vendidas"
                tooltip={METRIC_TOOLTIPS.soldUnits}
                value={formatCount(summary?.totalUnits)}
                delta={<DeltaBadge delta={summary?.totalUnitsDelta} />}
                bordered="bottom"
              />
            </KpiSplitMetrics>

            <div className="mt-3 space-y-1 border-t border-border pt-2">
              <SubValueRow
                label="Cancelados"
                value={formatCount(summary?.cancelledOrders)}
                icon={<XCircle className="h-3 w-3 text-destructive" />}
                negative
              />
              <SubValueRow
                label="Devolvidos"
                value={formatCount(summary?.returnedOrders ?? summary?.refundedOrders)}
                icon={<RotateCcw className="h-3 w-3 text-amber-500" />}
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ConversionVisitsKpiCard({
  summary,
  loading,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
}) {
  return (
    <Card className={cn("@container", kpiCardToneClass("indigo"))}>
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <KpiSkeleton />
        ) : (
          <KpiSplitMetrics>
            <KpiMetricBlock
              label="Conversão Global"
              tooltip={METRIC_TOOLTIPS.conversionRate}
              value={formatPct(summary?.conversionRate)}
              delta={
                <DeltaBadge
                  delta={
                    hasNumber(summary?.conversionRate)
                      ? summary?.conversionRateDelta
                      : undefined
                  }
                />
              }
              bordered="right"
            />
            <KpiMetricBlock
              label="Visitas"
              tooltip={METRIC_TOOLTIPS.visits}
              value={formatCount(summary?.totalVisits)}
              delta={
                <DeltaBadge
                  delta={
                    typeof summary?.totalVisits === "number"
                      ? summary.totalVisitsDelta
                      : undefined
                  }
                />
              }
              bordered="bottom"
            />
          </KpiSplitMetrics>
        )}
      </CardContent>
    </Card>
  );
}

function ProfitColumn({
  label,
  tooltip,
  value,
  delta,
  margin,
  costs,
}: {
  label: string;
  tooltip: MetricTooltipProps;
  value: MaybeNumber;
  delta?: MaybeNumber;
  margin: MaybeNumber;
  costs: Array<{ label: string; value: MaybeNumber }>;
}) {
  const showValue = hasNumber(value);

  return (
    <div className="flex h-full flex-col p-5">
      <div className="space-y-2">
        <div className="flex min-w-0 items-start gap-1">
          <p className="text-xs font-semibold uppercase leading-tight tracking-wide text-muted-foreground wrap-break-word">
            {label}
          </p>
          <MetricTooltip {...tooltip} />
        </div>
        <MarginBadge margin={margin} />
      </div>

      <div className="mt-3">
        <p className="mb-1.5 text-xl font-bold leading-none text-foreground @md:text-2xl">
          {formatBRL(value)}
        </p>
        {showValue ? <DeltaBadge delta={delta} /> : null}
      </div>

      <div className="mt-4 space-y-1 border-t border-border pt-3">
        {costs.map((cost) => (
          <SubValueRow
            key={cost.label}
            label={cost.label}
            value={formatBRL(cost.value)}
            negative
          />
        ))}
      </div>
    </div>
  );
}

function ContributionProfitKpiCard({
  summary,
  loading,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
}) {
  return (
    <Card className={cn("@container overflow-hidden", kpiCardToneClass("emerald"))}>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-5">
            <KpiSkeleton />
          </div>
        ) : (
          <ProfitColumn
            label="Margem de Contribuição"
            tooltip={METRIC_TOOLTIPS.contributionProfit}
            value={summary?.contributionProfit}
            delta={summary?.contributionProfitDelta}
            margin={summary?.contributionMargin}
            costs={[
              { label: "Taxas do Marketplace", value: summary?.fees },
              { label: "Imposto da Conta", value: summary?.taxes },
              { label: "Fretes / Logística", value: summary?.shippingCosts },
              { label: "CMV", value: summary?.cmv },
            ]}
          />
        )}
      </CardContent>
    </Card>
  );
}

function MarginAfterAdsProfitKpiCard({
  summary,
  loading,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
}) {
  return (
    <Card className={cn("@container overflow-hidden", kpiCardToneClass("teal"))}>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-5">
            <KpiSkeleton />
          </div>
        ) : (
          <ProfitColumn
            label="Margem após Ads"
            tooltip={METRIC_TOOLTIPS.netProfitAfterAds}
            value={summary?.netProfitAfterAds}
            delta={summary?.netProfitAfterAdsDelta}
            margin={summary?.netMarginAfterAds}
            costs={[{ label: "Ads / Publicidade", value: summary?.adSpend }]}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ContributionMarginCard({
  summary,
  loading,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
}) {
  const showValue = hasNumber(summary?.contributionProfit);

  return (
    <Card className={cn("@container overflow-hidden", kpiCardToneClass("emerald"))}>
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <KpiSkeleton />
        ) : (
          <>
            <div className="mb-2 flex min-w-0 items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <p className="text-xs font-semibold uppercase leading-tight tracking-wide text-muted-foreground">
                  Margem de Contribuição
                </p>
                <MetricTooltip {...METRIC_TOOLTIPS.contributionProfit} />
              </div>
              <MarginBadge margin={summary?.contributionMargin} />
            </div>
            <p className="mb-1.5 text-xl font-bold leading-none text-foreground @sm:text-2xl">
              {formatBRL(summary?.contributionProfit)}
            </p>
            {showValue ? (
              <DeltaBadge delta={summary?.contributionProfitDelta} />
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MarginAfterAdsCard({
  summary,
  loading,
  showAdSpend = false,
}: {
  summary: DashboardSummary | undefined;
  loading?: boolean;
  showAdSpend?: boolean;
}) {
  const showValue = hasNumber(summary?.netProfitAfterAds);

  return (
    <Card className={cn("@container overflow-hidden", kpiCardToneClass("teal"))}>
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <KpiSkeleton />
        ) : (
          <>
            <div className="mb-2 flex min-w-0 items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <p className="text-xs font-semibold uppercase leading-tight tracking-wide text-muted-foreground">
                  Margem após Ads
                </p>
                <MetricTooltip {...METRIC_TOOLTIPS.netProfitAfterAds} />
              </div>
              <MarginBadge margin={summary?.netMarginAfterAds} />
            </div>
            <p className="mb-1.5 text-xl font-bold leading-none text-foreground @sm:text-2xl">
              {formatBRL(summary?.netProfitAfterAds)}
            </p>
            {showValue ? (
              <DeltaBadge delta={summary?.netProfitAfterAdsDelta} />
            ) : null}
            {showAdSpend ? (
              <div className="mt-3 space-y-1 border-t border-border pt-2">
                <SubValueRow
                  label="Ads / Publicidade"
                  value={formatBRL(summary?.adSpend)}
                  negative
                />
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ProfitByDayCard({
  chartData,
  loading,
}: {
  chartData: DashboardChartPoint[];
  loading?: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <div className="flex items-center gap-2">
            Lucro por Dia
            <MetricTooltip {...METRIC_TOOLTIPS.profitChart} />
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="pr-2">
        {loading ? <ChartSkeleton /> : <ProfitChart data={chartData} />}
      </CardContent>
    </Card>
  );
}

interface KpiGridProps {
  summary: DashboardSummary | undefined;
  chartData: DashboardChartPoint[];
  loading?: boolean;
}

export function KpiGrid({
  summary,
  chartData,
  loading,
}: KpiGridProps) {
  const s = summary;
  const revenueCard = {
    label: "Faturamento Bruto",
    value: formatBRL(s?.totalRevenue),
    delta: hasNumber(s?.totalRevenue) ? s?.totalRevenueDelta : undefined,
    tooltip: METRIC_TOOLTIPS.revenue,
  };
  const avgTicketCard = {
    label: "Ticket Médio",
    value: formatBRL(s?.avgTicket),
    delta: hasNumber(s?.avgTicket) ? s?.avgTicketDelta : undefined,
    tooltip: METRIC_TOOLTIPS.avgTicket,
  };

  return (
    <div className="@container mb-4 space-y-4">
      {/* Mobile: ordem prioritizada para scan rápido */}
      <div className="space-y-4 lg:hidden">
        <KpiCard loading={loading} tone="blue" {...revenueCard} />
        <ContributionMarginCard summary={s} loading={loading} />
        <MarginAfterAdsCard summary={s} loading={loading} showAdSpend />
        <KpiCard loading={loading} tone="violet" {...avgTicketCard} />
        <OrdersKpiCard summary={s} loading={loading} />
        <ProfitByDayCard chartData={chartData} loading={loading} />
      </div>

      {/* Desktop: layout original */}
      <div className="hidden space-y-4 lg:block">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 @6xl:grid-cols-4">
          <KpiCard loading={loading} tone="blue" {...revenueCard} />
          <OrdersKpiCard summary={s} loading={loading} />
          <KpiCard loading={loading} tone="violet" {...avgTicketCard} />
          <ConversionVisitsKpiCard summary={s} loading={loading} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ContributionProfitKpiCard summary={s} loading={loading} />
          <MarginAfterAdsProfitKpiCard summary={s} loading={loading} />
        </div>

        <ProfitByDayCard chartData={chartData} loading={loading} />
      </div>
    </div>
  );
}
