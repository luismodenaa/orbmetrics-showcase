"use client";

import { useEffect, useState, useCallback, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, Loader2, AlertCircle } from "lucide-react";
import { DashboardPagination } from "../../_components/dashboard-pagination";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { cn } from "@/lib/utils";
import { getPaginationWindow } from "@/lib/pagination";
import type { AdsCampaignRow, CampaignHealth, AdsCampaignDetailResponse } from "@/lib/types/ads";
import { AdsChart } from "./ads-chart";
import {
  AdsProfitCompositionPanel,
  AdsProfitCompositionPopover,
  MISSING_COST_CAMPAIGN_WARNING,
  MISSING_COST_ITEM_WARNING,
  MissingCostWarningIcon,
} from "./ads-profit-composition";
import { aggregateAdsProfitBreakdown } from "@/lib/ads-profit-breakdown";

// ─── Health config ────────────────────────────────────────────────────────────

const HEALTH_STRIPE: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-emerald-500",
  good: "bg-sky-500",
  warning: "bg-amber-500",
  critical: "bg-destructive",
};

const HEALTH_BADGE: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  good: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  critical: "bg-destructive/10 text-destructive border-destructive/20",
};

const HEALTH_LABEL: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
};

const DECISION_LABEL: Record<AdsCampaignRow["decisionBucket"], string> = {
  ready_to_scale: "Escalar",
  outside_goal: "Fora da meta",
  subinvested: "Subinvestida",
  monitor: "Monitorar",
  paused: "Pausada",
  no_goal: "Sem meta",
};

const DECISION_BADGE: Record<AdsCampaignRow["decisionBucket"], string> = {
  ready_to_scale: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  outside_goal: "bg-destructive/10 text-destructive border-destructive/20",
  subinvested: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  monitor: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
  paused: "bg-muted text-muted-foreground border-border",
  no_goal: "bg-muted text-muted-foreground border-border",
};

const HEALTH_DOT: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-emerald-500",
  good: "bg-sky-500",
  warning: "bg-amber-500",
  critical: "bg-destructive",
};

const STRATEGY_LABEL: Record<string, string> = {
  PROFITABILITY: "Lucratividade",
  INCREASE: "Crescimento",
  VISIBILITY: "Visibilidade",
};

// ─── Formatters ───────────────────────────────────────────────────────────────

function fmt(n: number | null): string {
  return n === null
    ? "Indisponível"
    : `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtShort(n: number): string {
  if (n >= 1_000_000) return `R$ ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `R$ ${(n / 1_000).toFixed(1)}k`;
  return fmt(n);
}

function fmtPct(n: number | null): string {
  return n === null ? "—" : `${n.toFixed(1)}%`;
}

// ─── Detail fetch ─────────────────────────────────────────────────────────────

async function fetchDetail(
  campaignId: string,
  marketplaceAccountId: string,
  period?: string,
  dateFrom?: string,
  dateTo?: string,
): Promise<AdsCampaignDetailResponse> {
  const params = new URLSearchParams();
  params.set("marketplaceAccountId", marketplaceAccountId);
  if (dateFrom && dateTo) {
    params.set("dateFrom", dateFrom);
    params.set("dateTo", dateTo);
  } else if (period) {
    params.set("period", period);
  }
  const res = await fetch(`/api/ads/campaigns/${campaignId}?${params.toString()}`);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<AdsCampaignDetailResponse>;
}

// ─── Item health ──────────────────────────────────────────────────────────────

type DetailItem = AdsCampaignDetailResponse["items"][0];

// ─── Props ────────────────────────────────────────────────────────────────────

interface CampaignPanelProps {
  campaign: AdsCampaignRow;
  period?: string;
  dateFrom?: string;
  dateTo?: string;
}

function CampaignBadges({ campaign }: { campaign: AdsCampaignRow }) {
  const badgeClass = campaign.health ? HEALTH_BADGE[campaign.health] : "";
  const badgeLabel = campaign.health ? HEALTH_LABEL[campaign.health] : null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <Badge
        variant="outline"
        className={cn(
          "h-4 px-1.5 text-[10px] leading-none",
          campaign.status === "active"
            ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
            : "border-muted-foreground/30 text-muted-foreground",
        )}
      >
        {campaign.status === "active" ? "Ativo" : "Pausado"}
      </Badge>
      {badgeLabel && (
        <Badge variant="outline" className={cn("h-4 border px-1.5 text-[10px] leading-none", badgeClass)}>
          {badgeLabel}
        </Badge>
      )}
      <Badge
        variant="outline"
        className={cn(
          "h-4 border px-1.5 text-[10px] leading-none",
          DECISION_BADGE[campaign.decisionBucket],
        )}
      >
        {DECISION_LABEL[campaign.decisionBucket]}
      </Badge>
      {campaign.strategy && STRATEGY_LABEL[campaign.strategy] && (
        <span className="text-[10px] text-muted-foreground">
          {STRATEGY_LABEL[campaign.strategy]}
        </span>
      )}
    </div>
  );
}

function CampaignMetricTile({
  label,
  value,
  subValue,
  valueClass,
}: {
  label: string;
  value: ReactNode;
  subValue?: ReactNode;
  valueClass?: string;
}) {
  return (
    <div className="rounded-lg bg-muted/25 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground leading-none">
        {label}
      </p>
      <p className={cn("mt-1 text-sm font-bold tabular-nums leading-tight", valueClass ?? "text-foreground")}>
        {value}
        {subValue}
      </p>
    </div>
  );
}

function ExpandChevron({ loading, expanded }: { loading: boolean; expanded: boolean }) {
  if (loading) {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />;
  }

  return (
    <ChevronDown
      className={cn(
        "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
        expanded && "rotate-180",
      )}
    />
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function CampaignPanel({ campaign, period, dateFrom, dateTo }: CampaignPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<AdsCampaignDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleToggle = useCallback(async () => {
    const next = !expanded;
    setExpanded(next);

    if (next && !detail) {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchDetail(
          campaign.campaignId,
          campaign.marketplaceAccountId,
          period,
          dateFrom,
          dateTo,
        );
        setDetail(data);
      } catch {
        setError("Não foi possível carregar os detalhes desta campanha.");
      } finally {
        setLoading(false);
      }
    }
  }, [expanded, detail, campaign.campaignId, campaign.marketplaceAccountId, period, dateFrom, dateTo]);

  const stripeClass = campaign.health ? HEALTH_STRIPE[campaign.health] : "bg-border";

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card overflow-hidden transition-shadow",
        expanded && "ring-1 ring-primary/20 shadow-sm",
      )}
    >
      {/* ── Collapsed row ── */}
      <button
        onClick={handleToggle}
        className="w-full flex items-stretch text-left hover:bg-muted/20 active:bg-muted/30 transition-colors cursor-pointer"
      >
        {/* Health stripe */}
        <div className={cn("w-1 shrink-0", stripeClass)} />

        {/* Mobile — stacked card */}
        <div className="flex min-w-0 flex-1 flex-col px-4 py-4 lg:hidden">
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 flex-1 font-semibold text-sm text-foreground leading-tight">
              {campaign.campaignName}
            </p>
            <ExpandChevron loading={loading} expanded={expanded} />
          </div>

          <CampaignBadges campaign={campaign} />

          {campaign.recommendation && (
            <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
              {campaign.recommendation}
            </p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-3">
            <CampaignMetricTile
              label="ROAS"
              value={`${campaign.roas.toFixed(2)}x`}
            />
            <CampaignMetricTile
              label="ACOS"
              value={`${campaign.acos.toFixed(1)}%`}
              valueClass={campaign.health === "critical" ? "text-destructive" : undefined}
              subValue={
                campaign.acosTarget != null ? (
                  <span className="text-[10px] font-normal text-muted-foreground">
                    /{campaign.acosTarget.toFixed(0)}%
                  </span>
                ) : undefined
              }
            />
            <CampaignMetricTile
              label="Investido"
              value={fmtShort(campaign.adSpend)}
            />
            <CampaignMetricTile
              label="Receita ADS"
              value={fmtShort(campaign.totalAmount)}
              valueClass="text-emerald-600 dark:text-emerald-400"
            />
            <CampaignMetricTile
              label="Produtos"
              value={campaign.advertisingItemsQuantity}
              subValue={
                campaign.budget != null ? (
                  <span className="block text-[10px] font-normal text-muted-foreground leading-tight">
                    {fmtShort(campaign.budget)}/dia
                  </span>
                ) : undefined
              }
            />
          </div>
        </div>

        {/* Desktop — horizontal row */}
        <div className="hidden min-w-0 flex-1 items-center gap-4 px-5 py-3.5 lg:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-sm text-foreground leading-tight">
              {campaign.campaignName}
            </p>
            <CampaignBadges campaign={campaign} />
            {campaign.recommendation && (
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {campaign.recommendation}
              </p>
            )}
          </div>

          <div className="flex items-center divide-x divide-border/50">
            <MetricCell width="w-18">
              <span className="text-sm font-bold text-foreground">{campaign.roas.toFixed(2)}x</span>
            </MetricCell>
            <MetricCell width="w-24">
              <span className={cn("text-sm font-bold", campaign.health === "critical" ? "text-destructive" : "text-foreground")}>
                {campaign.acos.toFixed(1)}%
              </span>
              {campaign.acosTarget != null && (
                <span className="ml-0.5 text-[10px] text-muted-foreground">
                  /{campaign.acosTarget.toFixed(0)}%
                </span>
              )}
            </MetricCell>
            <MetricCell width="w-27">
              <span className="text-sm font-bold text-foreground">{fmtShort(campaign.adSpend)}</span>
            </MetricCell>
            <MetricCell width="w-27">
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {fmtShort(campaign.totalAmount)}
              </span>
            </MetricCell>
            <MetricCell width="w-20">
              <span className="text-sm font-bold text-foreground">
                {campaign.advertisingItemsQuantity}
              </span>
              {campaign.budget != null && (
                <span className="block text-[10px] leading-tight text-muted-foreground">
                  {fmtShort(campaign.budget)}/dia
                </span>
              )}
            </MetricCell>
          </div>

          <div className="flex w-8 shrink-0 items-center justify-center">
            <ExpandChevron loading={loading} expanded={expanded} />
          </div>
        </div>
      </button>

      {/* ── Expanded detail ── */}
      {expanded && (
        <div className="border-t border-border/60 bg-muted/10">
          <div className="px-6 py-5 space-y-5">
            {error && (
              <div className="flex items-center gap-2 text-sm text-destructive py-4 justify-center">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            {loading && !detail && (
              <div role="status" aria-live="polite" className="space-y-4 py-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
                  Carregando detalhes da campanha…
                </div>
                <div aria-hidden="true" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="space-y-2 rounded-lg border border-border bg-card p-3">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-6 w-28 max-w-full" />
                    </div>
                  ))}
                </div>
                <div aria-hidden="true">
                  <Skeleton className="h-40 w-full rounded-lg" />
                </div>
              </div>
            )}

            {detail && <CampaignDetail detail={detail} />}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Metric cell helper ───────────────────────────────────────────────────────

function MetricCell({ children, width }: { children: React.ReactNode; width: string }) {
  return (
    <div className={cn("text-right px-4", width)}>
      {children}
    </div>
  );
}

// ─── Expanded detail ─────────────────────────────────────────────────────────

function CampaignDetail({ detail }: { detail: AdsCampaignDetailResponse }) {
  const { kpis, chartData, items } = detail;
  const totalRevenue = kpis.totalAmount;
  const missingCost = items.some((item) => item.missingCost);
  const profitBreakdown = aggregateAdsProfitBreakdown(
    items.map((item) => ({
      totalRevenue: item.totalAmount,
      productCost: item.productCost,
      adSpend: item.adSpend,
      fees: item.fees,
      shipping: item.shipping,
      accountTax: item.accountTax,
      netProfit: item.netProfit,
    })),
  );
  const netProfit = profitBreakdown.netProfit;
  const netMargin =
    netProfit !== null && totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : null;

  return (
    <div className="space-y-5">
      {/* Primary KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <DetailKpi label="Investimento Ads" value={fmt(kpis.adSpend)} valueClass="text-destructive" />
        <DetailKpi label="Receita Ads" value={fmt(kpis.totalAmount)} valueClass="text-emerald-600 dark:text-emerald-400" />
        <DetailKpi label="ROAS" value={`${kpis.roas.toFixed(2)}x`} />
        <DetailKpi label="ACOS" value={`${kpis.acos.toFixed(2)}%`} />
        <DetailKpi
          label="Margem Após Ads"
          value={fmtPct(netMargin)}
          valueClass={netMargin !== null && netMargin < 0 ? "text-destructive" : undefined}
          warning={missingCost ? MISSING_COST_CAMPAIGN_WARNING : undefined}
        />
        <DetailKpi
          label="Lucro"
          value={fmt(netProfit)}
          valueClass={
            netProfit === null
              ? "text-muted-foreground"
              : netProfit >= 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-destructive"
          }
          warning={missingCost ? MISSING_COST_CAMPAIGN_WARNING : undefined}
        />
      </div>

      <AdsProfitCompositionPanel breakdown={profitBreakdown} missingCost={missingCost} />

      {/* Secondary metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <DetailKpi label="Clicks" value={kpis.clicks.toLocaleString("pt-BR")} secondary />
        <DetailKpi label="Impressões" value={kpis.prints.toLocaleString("pt-BR")} secondary />
        <DetailKpi label="CTR" value={`${(kpis.ctr * 100).toFixed(2)}%`} secondary />
        <DetailKpi label="CPC Médio" value={fmt(kpis.cpc)} secondary />
      </div>

      {/* Chart */}
      {chartData.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
            Investimento vs Receita — Por Dia
          </p>
          <div className="rounded-lg border border-border bg-card p-4">
            <AdsChart data={chartData} />
          </div>
        </div>
      )}

      {/* Items */}
      {items.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
            Anúncios nesta campanha ({items.length})
          </p>
          <DetailItemsTable items={items} />
        </div>
      )}
    </div>
  );
}

// ─── Detail KPI card ──────────────────────────────────────────────────────────

function DetailKpi({
  label,
  value,
  valueClass,
  secondary,
  warning,
}: {
  label: string;
  value: string;
  valueClass?: string;
  secondary?: boolean;
  warning?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border px-4 py-3",
        secondary ? "border-border/60 bg-background/50" : "border-border bg-card",
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
        {label}
        {warning && <MissingCostWarningIcon message={warning} />}
      </p>
      <p className={cn("font-bold leading-tight", secondary ? "text-lg" : "text-xl", valueClass ?? "text-foreground")}>
        {value}
      </p>
    </div>
  );
}

// ─── Inline items table (paginated) ──────────────────────────────────────────

const PAGE_SIZE = 10;

function DetailItemsTable({ items }: { items: DetailItem[] }) {
  const [page, setPage] = useState(0);

  const pagination = getPaginationWindow({
    page: page + 1,
    pageSize: PAGE_SIZE,
    total: items.length,
  });
  const currentPageIndex = pagination.page - 1;
  const pageItems = items.slice(
    currentPageIndex * PAGE_SIZE,
    pagination.page * PAGE_SIZE,
  );

  useEffect(() => {
    if (page !== currentPageIndex) {
      setPage(currentPageIndex);
    }
  }, [currentPageIndex, page]);

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/20">
              <th className="px-3 py-2.5 w-6" />
              <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Anúncio
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden md:table-cell">
                Investimento Ads
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden md:table-cell">
                Receita Ads
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden lg:table-cell">
                Receita Orgânica
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                ROAS
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                ACOS
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden xl:table-cell">
                Margem Após Ads
              </th>
              <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden xl:table-cell">
                Lucro
              </th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((item) => {
              const health = item.health;
              return (
                <tr
                  key={`${item.itemId}:${item.marketplaceAccountId}:${item.campaignId}`}
                  className="border-b border-border/40 last:border-0 hover:bg-muted/20 transition-colors"
                >
                  <td className="px-3 py-2.5">
                    {health && (
                      <span className={cn("inline-block w-2 h-2 rounded-full", HEALTH_DOT[health])} />
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <ProductThumbnail
                        src={item.thumbnail}
                        alt={item.title}
                        size={32}
                        className="h-8 w-8 rounded"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-foreground line-clamp-1 text-xs leading-tight">
                          {item.title}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{item.itemId}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-foreground hidden md:table-cell">
                    {fmt(item.adSpend)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-emerald-600 dark:text-emerald-400 font-medium hidden md:table-cell">
                    {fmt(item.totalAmount)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-indigo-600 dark:text-indigo-400 hidden lg:table-cell">
                    {fmt(item.organicUnitsAmount)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-foreground">
                    {item.roas.toFixed(2)}x
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-foreground">
                    {item.acos.toFixed(1)}%
                  </td>
                  <td
                    className={cn(
                      "hidden px-3 py-2.5 text-right font-medium xl:table-cell",
                      item.netMargin === null
                        ? "text-muted-foreground"
                        : item.netMargin >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-destructive",
                    )}
                  >
                    <span className="inline-flex items-center justify-end gap-1">
                      {fmtPct(item.netMargin)}
                      {item.missingCost && (
                        <MissingCostWarningIcon message={MISSING_COST_ITEM_WARNING} />
                      )}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "hidden px-3 py-2.5 text-right font-medium xl:table-cell",
                      item.netProfit === null
                        ? "text-muted-foreground"
                        : item.netProfit >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive",
                    )}
                  >
                    <AdsProfitCompositionPopover
                      breakdown={{
                        totalRevenue: item.totalAmount,
                        productCost: item.productCost,
                        adSpend: item.adSpend,
                        fees: item.fees,
                        shipping: item.shipping,
                        accountTax: item.accountTax,
                        netProfit: item.netProfit,
                      }}
                      missingCost={item.missingCost}
                    >
                      <span>{fmt(item.netProfit)}</span>
                    </AdsProfitCompositionPopover>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <DashboardPagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageStart={pagination.pageStart}
        pageEnd={pagination.pageEnd}
        total={items.length}
        itemLabel="anúncios"
        onPage={(nextPage) => setPage(nextPage - 1)}
        className="border-t border-border/60 bg-muted/10 px-4 py-2.5"
      />
    </div>
  );
}
