"use client";

import { useState, useEffect, useCallback, use } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Tag,
  BadgePercent,
  Loader2,
  AlertCircle,
  ArrowLeft,
  Calendar,
  Clock,
  Copy,
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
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
import { toast } from "sonner";
import { PageHeader } from "../../../_components/page-header";
import { ListFiltersRow } from "../../../_components/list-filters-row";
import { DashboardPagination } from "../../../_components/dashboard-pagination";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PromotionTypeBadge } from "../_components/promotion-type-badge";
import {
  canDuplicatePromotion,
  canParticipatePromotion,
  getPromotionMissingPeriodLabel,
} from "../_lib/promotion-business-rules";
import {
  applyPromotionDiscount,
  calculatePromotionDiscountPercent,
  getMaximumPromotionDealPrice,
  isPromotionDealPriceAllowed,
  MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT,
  MINIMUM_PROMOTION_DISCOUNT_PERCENT,
} from "../_lib/promotion-discount-rules";
import type {
  PromotionPerformanceResponse,
  PromotionWithItems,
  PromotionItemEnriched,
} from "@/lib/types/promotions";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";

type ItemViewFilter =
  | "campaign"
  | "eligible"
  | "transitioning"
  | "finished"
  | "all";

const ITEM_STATUS_GROUPS = {
  campaign: new Set(["active", "started", "pending", "paused"]),
  eligible: new Set(["candidate"]),
  transitioning: new Set(["sync_requested", "restore_requested"]),
  finished: new Set(["finished"]),
} as const;

const ITEM_STATUS_SORT_ORDER: Record<string, number> = {
  active: 0,
  started: 0,
  pending: 1,
  paused: 2,
  candidate: 3,
  sync_requested: 4,
  restore_requested: 5,
  finished: 6,
};

const ITEM_FILTER_TABS: Array<{ key: ItemViewFilter; label: string }> = [
  { key: "campaign", label: "Na campanha" },
  { key: "eligible", label: "Elegíveis" },
  { key: "transitioning", label: "Alterações pendentes" },
  { key: "finished", label: "Encerrados" },
  { key: "all", label: "Todos" },
];

const PROMOTION_ITEMS_PAGE_SIZE = 50;

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatBRLShort(v: number) {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(1)}k`;
  return `R$ ${v.toFixed(0)}`;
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

function formatDateFull(iso?: string | null) {
  if (!iso) return "Período não informado";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

type PromotionPerformanceChartDatum =
  PromotionPerformanceResponse["points"][number] & {
    dateLabel: string;
    marginPercent: number;
  };

interface PromotionPerformanceTooltipPayload {
  payload?: PromotionPerformanceChartDatum;
}

function PromotionPerformanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: PromotionPerformanceTooltipPayload[];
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

function getProgress(start?: string | null, finish?: string | null): number {
  if (!start || !finish) return 0;
  const now = Date.now();
  const s = new Date(start).getTime();
  const f = new Date(finish).getTime();
  if (now <= s) return 0;
  if (now >= f) return 100;
  return Math.round(((now - s) / (f - s)) * 100);
}

function getDaysRemaining(finish?: string | null): number | null {
  if (!finish) return null;
  const diff = new Date(finish).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

function marginColor(margin: number | null): string {
  if (margin === null) return "text-muted-foreground";
  if (margin >= 20) return "text-emerald-600 dark:text-emerald-400";
  if (margin >= 5) return "text-amber-600 dark:text-amber-400";
  return "text-destructive";
}

function getItemSituation(status: string) {
  switch (status) {
    case "active":
    case "started":
      return {
        label: "Ativo na campanha",
        className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      };
    case "pending":
      return {
        label: "Agendado",
        className: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
    case "paused":
      return {
        label: "Pausado na campanha",
        className: "bg-zinc-500/10 text-zinc-500 dark:text-zinc-400",
      };
    case "candidate":
      return {
        label: "Elegível para entrar",
        className: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      };
    case "sync_requested":
      return {
        label: "Ativando",
        className: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      };
    case "restore_requested":
      return {
        label: "Removendo",
        className: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
      };
    case "finished":
      return {
        label: "Encerrado",
        className: "bg-muted text-muted-foreground",
      };
    default:
      return {
        label: status,
        className: "bg-muted text-muted-foreground",
      };
  }
}

function hasPendingPromotionPrice(item: PromotionItemEnriched): boolean {
  return item.status === "candidate" && item.effectiveDealPrice === null;
}

function canManagePromotionItems(
  promotion: PromotionWithItems["promotion"],
): boolean {
  return promotion.type === "SELLER_CAMPAIGN" && promotion.status !== "finished";
}

function defaultEligibleDealPrice(item: PromotionItemEnriched): string {
  const maxDealPrice = getMaximumPromotionDealPrice(item.originalPrice);
  const fallback =
    item.suggestedDiscountedPrice ??
    item.maxDiscountedPrice ??
    item.minDiscountedPrice ??
    maxDealPrice;

  if (fallback === null || fallback <= 0) return "";
  return (
    maxDealPrice !== null && fallback > maxDealPrice ? maxDealPrice : fallback
  ).toFixed(2);
}

function currentPromotionDealPrice(item: PromotionItemEnriched): number {
  return item.effectiveDealPrice ?? item.dealPrice;
}

function calculateDiscountPercent(
  originalPrice: number,
  dealPrice: number,
): string {
  return calculatePromotionDiscountPercent(originalPrice, dealPrice)?.toFixed(1) ??
    "";
}

function calculateDealPriceFromDiscount(
  originalPrice: number,
  discountPercent: number,
): string {
  if (
    originalPrice <= 0 ||
    discountPercent <= MINIMUM_PROMOTION_DISCOUNT_PERCENT
  ) {
    return "";
  }
  const normalizedDiscount = Math.min(discountPercent, 99.99);
  const dealPrice = applyPromotionDiscount(originalPrice, normalizedDiscount);
  return dealPrice > 0 ? dealPrice.toFixed(2) : "";
}

function PriceCell({ item }: { item: PromotionItemEnriched }) {
  if (!hasPendingPromotionPrice(item)) {
    return (
      <span className="font-semibold text-foreground">
        {formatBRL(item.effectiveDealPrice ?? item.dealPrice)}
      </span>
    );
  }

  return (
    <div className="space-y-0.5 text-right">
      <p className="font-semibold text-muted-foreground">Sem preço efetivo</p>
      {item.suggestedDiscountedPrice !== null ? (
        <p className="text-[10px] text-blue-600 dark:text-blue-400">
          Sugestão {formatBRL(item.suggestedDiscountedPrice)}
        </p>
      ) : item.minDiscountedPrice !== null || item.maxDiscountedPrice !== null ? (
        <p className="text-[10px] text-blue-600 dark:text-blue-400">
          Faixa{" "}
          {[
            item.minDiscountedPrice !== null
              ? formatBRL(item.minDiscountedPrice)
              : null,
            item.maxDiscountedPrice !== null
              ? formatBRL(item.maxDiscountedPrice)
              : null,
          ]
            .filter(Boolean)
            .join(" a ")}
        </p>
      ) : (
        <p className="text-[10px] text-muted-foreground">Aguardando definição</p>
      )}
    </div>
  );
}

function itemDealPrice(item: PromotionItemEnriched): number {
  return item.effectiveDealPrice ?? item.dealPrice;
}

function itemTotalDiscountAmount(item: PromotionItemEnriched): number {
  return Math.max(0, item.originalPrice - itemDealPrice(item));
}

function itemSellerDiscountAmount(item: PromotionItemEnriched): number {
  return (
    item.sellerDiscountAmount ??
    Math.max(0, itemTotalDiscountAmount(item) - (item.meliSubsidyAmount ?? 0))
  );
}

function FundingBreakdown({ item }: { item: PromotionItemEnriched }) {
  if (item.sellerPercent === null && item.meliPercent === null) {
    return null;
  }

  const totalDiscountAmount = itemTotalDiscountAmount(item);
  const sellerAmount = itemSellerDiscountAmount(item);
  const meliAmount = item.meliSubsidyAmount ?? 0;
  const estimatedProceeds =
    item.estimatedProceedsAmount ??
    item.realRevenue ??
    itemDealPrice(item) + (item.meliSubsidyAmount ?? 0);

  return (
    <div className="mt-1 flex flex-col items-end gap-0.5 text-[10px] leading-tight">
      <span className="text-muted-foreground">
        Total {formatBRL(totalDiscountAmount)}
      </span>
      <span className="text-amber-700 dark:text-amber-300">
        Seller {formatBRL(sellerAmount)}
        {item.sellerPercent !== null
          ? ` · ${formatPercent(item.sellerPercent)}`
          : ""}
      </span>
      <span className="text-blue-700 dark:text-blue-300">
        Mercado Livre {formatBRL(meliAmount)}
        {item.meliPercent !== null ? ` · ${formatPercent(item.meliPercent)}` : ""}
      </span>
      <span className="text-emerald-700 dark:text-emerald-300">
        Receita (Est.) {formatBRL(estimatedProceeds)}
      </span>
    </div>
  );
}

function DiscountCell({ item }: { item: PromotionItemEnriched }) {
  if (item.effectiveDiscountPercent === null) {
    return <span className="text-muted-foreground/50">—</span>;
  }

  return (
    <div className="text-right">
      <span className="font-semibold text-primary whitespace-nowrap">
        -{item.effectiveDiscountPercent.toFixed(0)}%
      </span>
      <FundingBreakdown item={item} />
    </div>
  );
}

function MarginCell({ item }: { item: PromotionItemEnriched }) {
  const { marginPercent, grossProfit } = item;
  if (marginPercent === null || grossProfit === null) {
    return <span className="text-muted-foreground/50">—</span>;
  }
  return (
    <div className="flex items-center gap-1">
      {grossProfit >= 0 ? (
        <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
      ) : (
        <TrendingDown className="w-3.5 h-3.5 text-destructive shrink-0" />
      )}
      <span className={cn("font-semibold", marginColor(marginPercent))}>
        {marginPercent.toFixed(1)}%
      </span>
    </div>
  );
}

function ProfitCell({ item }: { item: PromotionItemEnriched }) {
  const { grossProfit } = item;
  if (grossProfit === null) {
    return <span className="text-muted-foreground/50">—</span>;
  }
  return (
    <span
      className={cn(
        "font-medium",
        grossProfit >= 0
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-destructive",
      )}
    >
      {formatBRL(grossProfit)}
    </span>
  );
}

function FinancialValue({
  value,
  detail,
  missingLabel = "—",
}: {
  value: number | null | undefined;
  detail?: string | null;
  missingLabel?: string;
}) {
  if (value === null || value === undefined) {
    return (
      <span className="text-xs text-muted-foreground/50">{missingLabel}</span>
    );
  }

  return (
    <div className="space-y-0.5 text-right">
      <p className="text-xs font-medium text-foreground">{formatBRL(value)}</p>
      {detail ? (
        <p className="text-[10px] text-muted-foreground">{detail}</p>
      ) : null}
    </div>
  );
}

function CostValue({ item }: { item: PromotionItemEnriched }) {
  if (item.cost === null) {
    return (
      <span className="inline-flex rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-700 dark:text-amber-300">
        Sem custo
      </span>
    );
  }

  return <FinancialValue value={item.cost} />;
}

function PromotionDealPriceInput({
  item,
  value,
  onChange,
}: {
  item: PromotionItemEnriched;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative ml-auto w-28">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
        R$
      </span>
      <input
        type="number"
        step="0.01"
        min="0.01"
        max={getMaximumPromotionDealPrice(item.originalPrice) ?? undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full rounded-md border border-input bg-background pl-9 pr-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        placeholder="Preço"
      />
    </div>
  );
}

function PromotionDiscountInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative ml-auto w-20">
      <input
        type="number"
        step="0.1"
        min={MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT}
        max="99.99"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full rounded-md border border-input bg-background px-2 pr-6 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        placeholder="% desc"
      />
      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
        %
      </span>
    </div>
  );
}

function PromotionPerformanceSection({
  performance,
  loading,
  error,
}: {
  performance: PromotionPerformanceResponse | null;
  loading: boolean;
  error: string | null;
}) {
  const chartData: PromotionPerformanceChartDatum[] = (performance?.points ?? []).map((point) => ({
    ...point,
    dateLabel: formatDate(point.date),
    marginPercent:
      point.revenue + point.discountMeli > 0
        ? (point.grossProfit / (point.revenue + point.discountMeli)) * 100
        : 0,
  }));
  const summary = performance?.summary;
  const summaryMarginPercent =
    summary && summary.revenue + summary.discountMeli > 0
      ? (summary.grossProfit / (summary.revenue + summary.discountMeli)) * 100
      : 0;
  const hasPerformance =
    Boolean(summary) &&
    ((summary?.revenue ?? 0) > 0 || (summary?.unitsCount ?? 0) > 0);
  const maxProductRevenue = Math.max(
    ...((performance?.topProducts ?? []).map((item) => item.revenue)),
    0,
  );

  return (
    <Card>
      <CardHeader className="border-b border-border/60 pb-3 pt-4 px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Vendas da campanha
            </p>
            <p className="text-sm font-semibold text-foreground">
              Performance atribuída
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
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
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-4">
        {error ? (
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>{error}</span>
          </div>
        ) : loading && !performance ? (
          <div className="flex h-44 items-center justify-center text-sm text-muted-foreground">
            Carregando vendas da campanha...
          </div>
        ) : !hasPerformance ? (
          <div className="flex h-44 items-center justify-center text-center text-sm text-muted-foreground">
            Ainda não há vendas atribuídas a esta campanha.
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.6fr)]">
            <div className="min-w-0 space-y-4">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  {
                    label: "Receita",
                    value: formatBRL(summary!.revenue),
                    detail:
                      summary!.discountMeli > 0
                        ? `Recomp. ${formatBRL(summary!.revenue + summary!.discountMeli)}`
                        : undefined,
                    accent: "text-primary",
                  },
                  {
                    label: "Sua parte",
                    value: formatBRL(summary!.discountSeller),
                    detail:
                      summary!.discountTotal > 0
                        ? formatPercent(
                            (summary!.discountSeller / summary!.discountTotal) * 100,
                          )
                        : undefined,
                    accent:
                      summary!.discountSeller > 0
                        ? "text-amber-600 dark:text-amber-400"
                        : undefined,
                  },
                  {
                    label: "Co-Participação Marketplace",
                    value: formatBRL(summary!.discountMeli),
                    detail: formatPercent(summary!.meliSharePercent),
                    accent:
                      summary!.discountMeli > 0
                        ? "text-blue-600 dark:text-blue-400"
                        : undefined,
                  },
                  {
                    label: "Unidades",
                    value: formatInteger(summary!.unitsCount),
                  },
                  {
                    label: "Pedidos",
                    value: formatInteger(summary!.ordersCount),
                  },
                  {
                    label: "Margem de contribuição",
                    value: formatBRL(summary!.grossProfit),
                    detail: formatPercent(summaryMarginPercent),
                    accent:
                      summary!.grossProfit >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive",
                  },
                ].map((item) => (
                  <div key={item.label} className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {item.label}
                    </p>
                    <div className="mt-0.5 flex min-w-0 items-baseline gap-2">
                      <p
                        className={cn(
                          "min-w-0 truncate text-lg font-bold text-foreground",
                          item.accent,
                        )}
                      >
                        {item.value}
                      </p>
                      {item.detail ? (
                        <span
                          className={cn(
                            "shrink-0 rounded-full border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground",
                            item.accent,
                          )}
                        >
                          {item.detail}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              <div className="h-[220px] min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="promotionPerformanceRevenue"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0.03} />
                      </linearGradient>
                      <linearGradient
                        id="promotionPerformanceContribution"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient
                        id="promotionPerformanceUnits"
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
                      content={<PromotionPerformanceTooltip />}
                    />
                    <Area
                      type="monotone"
                      yAxisId="currency"
                      dataKey="revenue"
                      stroke="#6366f1"
                      strokeWidth={2.25}
                      fill="url(#promotionPerformanceRevenue)"
                      dot={false}
                      activeDot={{ r: 4, fill: "#6366f1" }}
                    />
                    <Area
                      type="monotone"
                      yAxisId="currency"
                      dataKey="grossProfit"
                      stroke="#10b981"
                      strokeWidth={2.25}
                      fill="url(#promotionPerformanceContribution)"
                      dot={false}
                      activeDot={{ r: 4, fill: "#10b981" }}
                    />
                    <Area
                      type="monotone"
                      yAxisId="units"
                      dataKey="unitsCount"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      fill="url(#promotionPerformanceUnits)"
                      dot={chartData.length <= 7}
                      activeDot={{ r: 4, fill: "#f59e0b" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

            </div>

            <div className="space-y-3 lg:border-l lg:border-border/60 lg:pl-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Top produtos
                </p>
                <p className="text-sm font-semibold text-foreground">
                  Mais vendidos na campanha
                </p>
              </div>
              {performance!.topProducts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sem produtos atribuídos.
                </p>
              ) : (
                <div className="space-y-3">
                  {performance!.topProducts.map((product) => {
                    const width =
                      maxProductRevenue > 0
                        ? Math.max(8, (product.revenue / maxProductRevenue) * 100)
                        : 0;
                    return (
                      <div key={product.mlItemId} className="min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {product.title ?? product.mlItemId}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {formatInteger(product.unitsCount)} un. ·{" "}
                              {product.mlItemId}
                            </p>
                            <p
                              className={cn(
                                "text-[11px]",
                                product.grossProfit >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-destructive",
                              )}
                            >
                              {formatPercent(product.profitMargin)} margem ·{" "}
                              {formatBRL(product.grossProfit)}
                            </p>
                            {product.discountMeli > 0 ? (
                              <p className="text-[10px] text-blue-700 dark:text-blue-300">
                                Co-Participação Marketplace{" "}
                                {formatBRL(product.discountMeli)}
                              </p>
                            ) : null}
                          </div>
                          <p className="shrink-0 text-sm font-semibold text-foreground">
                            {formatBRL(product.revenue)}
                          </p>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${width}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function matchesItemFilter(
  item: PromotionItemEnriched,
  filter: ItemViewFilter,
): boolean {
  if (filter === "all") return true;
  return ITEM_STATUS_GROUPS[filter].has(item.status);
}

function isCampaignItemStatus(status: string): boolean {
  return ITEM_STATUS_GROUPS.campaign.has(status);
}

function sortPromotionItems(
  items: PromotionItemEnriched[],
): PromotionItemEnriched[] {
  return [...items].sort((a, b) => {
    const statusDiff =
      (ITEM_STATUS_SORT_ORDER[a.status] ?? 99) -
      (ITEM_STATUS_SORT_ORDER[b.status] ?? 99);

    if (statusDiff !== 0) return statusDiff;
    return a.title.localeCompare(b.title, "pt-BR");
  });
}

function normalizePromotionItemSearch(value: string): string {
  return value.trim().toLocaleLowerCase("pt-BR");
}

function matchesPromotionItemSearch(
  item: PromotionItemEnriched,
  normalizedSearch: string,
): boolean {
  if (!normalizedSearch) return true;

  return [item.title, item.mlItemId, item.sku]
    .filter((value): value is string => Boolean(value))
    .some((value) =>
      value.toLocaleLowerCase("pt-BR").includes(normalizedSearch),
    );
}

function getItemsSectionCopy(filter: ItemViewFilter, count: number): {
  title: string;
  body: string;
} {
  switch (filter) {
    case "campaign":
      return {
        title: `Na campanha (${count})`,
        body:
          "Itens ativos ou já agendados no marketplace. Estes são os produtos efetivamente vinculados à campanha.",
      };
    case "eligible":
      return {
        title: `Elegíveis para entrar (${count})`,
        body:
          "Esses itens foram retornados pelo marketplace como candidatos para a campanha, mas ainda não estão ativos nela.",
      };
    case "transitioning":
      return {
        title: `Alterações pendentes (${count})`,
        body:
          "Itens em processo de ativação ou remoção no marketplace. O status final pode mudar após a sincronização do canal.",
      };
    case "finished":
      return {
        title: `Encerrados (${count})`,
        body:
          "Itens que já saíram da campanha ou tiveram a participação encerrada.",
      };
    default:
      return {
        title: `Todos os itens (${count})`,
        body:
          "Visão completa dos itens retornados pelo marketplace para esta promoção, incluindo ativos, agendados, elegíveis e encerrados.",
      };
  }
}

export default function PromocaoDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();
  const accountId = searchParams.get("accountId") ?? "";
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "management.promotions", "write");

  const [data, setData] = useState<PromotionWithItems | null>(null);
  const [performance, setPerformance] =
    useState<PromotionPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [performanceLoading, setPerformanceLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [performanceError, setPerformanceError] = useState<string | null>(null);
  const [itemFilter, setItemFilter] = useState<ItemViewFilter>("campaign");
  const [itemSearch, setItemSearch] = useState("");
  const [itemPage, setItemPage] = useState(1);
  const [eligibleDealPriceDrafts, setEligibleDealPriceDrafts] = useState<
    Record<string, string>
  >({});
  const [eligibleDiscountDrafts, setEligibleDiscountDrafts] = useState<
    Record<string, string>
  >({});
  const [editingPromotionItemId, setEditingPromotionItemId] = useState<
    string | null
  >(null);
  const [promotionDealPriceDrafts, setPromotionDealPriceDrafts] = useState<
    Record<string, string>
  >({});
  const [promotionDiscountDrafts, setPromotionDiscountDrafts] = useState<
    Record<string, string>
  >({});
  const [itemActionId, setItemActionId] = useState<string | null>(null);
  const [campaignDeleting, setCampaignDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) {
      setError("accountId ausente. Volte à lista de promoções.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/promotions/${id}?accountId=${accountId}`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message ?? body?.error ?? "Erro ao carregar promoção.");
        return;
      }
      const result: PromotionWithItems = await res.json();
      setData(result);
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }, [id, accountId]);

  const loadPerformance = useCallback(async () => {
    if (!accountId) return;

    setPerformanceLoading(true);
    setPerformanceError(null);
    try {
      const res = await fetch(
        `/api/promotions/${id}/performance?accountId=${accountId}`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setPerformanceError(
          body?.message ??
            body?.error ??
            "Não foi possível carregar vendas da campanha.",
        );
        setPerformance(null);
        return;
      }

      const result: PromotionPerformanceResponse = await res.json();
      setPerformance(result);
    } catch {
      setPerformanceError("Erro de conexão ao carregar vendas da campanha.");
      setPerformance(null);
    } finally {
      setPerformanceLoading(false);
    }
  }, [id, accountId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance]);

  useEffect(() => {
    if (!data || itemFilter !== "campaign") return;

    const campaignCount = data.items.filter((item) =>
      matchesItemFilter(item, "campaign"),
    ).length;

    if (campaignCount > 0) return;

    const nextFilter = (
      ["eligible", "transitioning", "finished", "all"] as ItemViewFilter[]
    ).find((filter) => data.items.some((item) => matchesItemFilter(item, filter)));

    if (nextFilter) {
      setItemFilter(nextFilter);
    }
  }, [data, itemFilter]);

  useEffect(() => {
    if (!data) return;
    setEligibleDealPriceDrafts((currentPrices) => {
      const nextPrices = { ...currentPrices };

      for (const item of data.items) {
        if (item.status !== "candidate") continue;
        if (nextPrices[item.mlItemId]) continue;
        nextPrices[item.mlItemId] = defaultEligibleDealPrice(item);
      }

      return nextPrices;
    });
    setEligibleDiscountDrafts((currentDiscounts) => {
      const nextDiscounts = { ...currentDiscounts };

      for (const item of data.items) {
        if (item.status !== "candidate") continue;
        if (nextDiscounts[item.mlItemId]) continue;
        const draftPrice = defaultEligibleDealPrice(item);
        const parsedPrice = Number.parseFloat(draftPrice);
        nextDiscounts[item.mlItemId] = Number.isFinite(parsedPrice)
          ? calculateDiscountPercent(item.originalPrice, parsedPrice)
          : "";
      }

      return nextDiscounts;
    });
  }, [data]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Carregando promoção...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            className="mt-1 shrink-0 cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <PageHeader
            icon={Tag}
            title="Promoção"
            description="Detalhamento dos itens e rentabilidade."
          />
        </div>
        <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-3 text-sm text-destructive">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error ?? "Promoção não encontrada."}</span>
        </div>
      </div>
    );
  }

  const { promotion, items, totalItems, avgDiscountPercent } = data;

  const isActive = promotion.status === "started";
  const isFinished = promotion.status === "finished";
  const hasDateRange = Boolean(promotion.start_date && promotion.finish_date);
  const missingPeriodLabel = getPromotionMissingPeriodLabel(promotion);
  const progress = getProgress(promotion.start_date, promotion.finish_date);
  const daysRemaining = getDaysRemaining(promotion.finish_date);

  const progressColor = isFinished
    ? "bg-muted-foreground/30"
    : progress > 80
      ? "bg-amber-500"
      : "bg-primary";

  const statusLabel = isActive
    ? "Em andamento"
    : promotion.status === "pending"
      ? "Aguardando início"
      : promotion.status === "candidate"
        ? "Convite"
        : "Encerrada";

  const statusDot = isActive
    ? "bg-emerald-500"
    : promotion.status === "pending"
      ? "bg-amber-400"
      : promotion.status === "candidate"
        ? "bg-blue-400"
        : "bg-muted-foreground/30";

  const itemsWithCost = items.filter((i) => i.cost !== null).length;
  const campaignItems = items.filter((item) => matchesItemFilter(item, "campaign"));
  const eligibleItems = items.filter((item) => matchesItemFilter(item, "eligible"));
  const transitioningItems = items.filter((item) =>
    matchesItemFilter(item, "transitioning"),
  );
  const finishedItems = items.filter((item) => matchesItemFilter(item, "finished"));
  const normalizedItemSearch = normalizePromotionItemSearch(itemSearch);
  const filteredByStatusItems = sortPromotionItems(
    items.filter((item) => matchesItemFilter(item, itemFilter)),
  );
  const filteredItems = filteredByStatusItems.filter((item) =>
    matchesPromotionItemSearch(item, normalizedItemSearch),
  );
  const totalItemPages = Math.max(
    1,
    Math.ceil(filteredItems.length / PROMOTION_ITEMS_PAGE_SIZE),
  );
  const currentItemPage = Math.min(itemPage, totalItemPages);
  const itemPageStartIndex =
    (currentItemPage - 1) * PROMOTION_ITEMS_PAGE_SIZE;
  const paginatedItems = filteredItems.slice(
    itemPageStartIndex,
    itemPageStartIndex + PROMOTION_ITEMS_PAGE_SIZE,
  );
  const itemPageStart =
    filteredItems.length === 0 ? 0 : itemPageStartIndex + 1;
  const itemPageEnd = Math.min(
    itemPageStartIndex + PROMOTION_ITEMS_PAGE_SIZE,
    filteredItems.length,
  );
  const itemSection = getItemsSectionCopy(itemFilter, filteredItems.length);
  const canManageItems = canWrite && canManagePromotionItems(promotion);
  const canDuplicate = canWrite && canDuplicatePromotion(promotion);
  const canParticipate = canWrite && canParticipatePromotion(promotion);
  const canDeleteCampaign = canManageItems;
  const filterCounts: Record<ItemViewFilter, number> = {
    campaign: campaignItems.length,
    eligible: eligibleItems.length,
    transitioning: transitioningItems.length,
    finished: finishedItems.length,
    all: items.length,
  };

  function handleItemFilterChange(filter: ItemViewFilter) {
    setItemFilter(filter);
    setItemPage(1);
  }

  function handleItemSearchChange(value: string) {
    setItemSearch(value);
    setItemPage(1);
  }

  function clearItemSearch() {
    setItemSearch("");
    setItemPage(1);
  }

  function updateEligibleDraft(item: PromotionItemEnriched, value: string) {
    setEligibleDealPriceDrafts((current) => ({
      ...current,
      [item.mlItemId]: value,
    }));

    const parsedPrice = Number.parseFloat(value.replace(",", "."));
    setEligibleDiscountDrafts((current) => ({
      ...current,
      [item.mlItemId]: Number.isFinite(parsedPrice)
        ? calculateDiscountPercent(item.originalPrice, parsedPrice)
        : "",
    }));
  }

  function updateEligibleDiscountDraft(
    item: PromotionItemEnriched,
    value: string,
  ) {
    setEligibleDiscountDrafts((current) => ({
      ...current,
      [item.mlItemId]: value,
    }));

    const parsedDiscount = Number.parseFloat(value.replace(",", "."));
    setEligibleDealPriceDrafts((current) => ({
      ...current,
      [item.mlItemId]: Number.isFinite(parsedDiscount)
        ? calculateDealPriceFromDiscount(item.originalPrice, parsedDiscount)
        : "",
    }));
  }

  function startEditingPromotionItem(item: PromotionItemEnriched) {
    const dealPrice = currentPromotionDealPrice(item);
    setEditingPromotionItemId(item.mlItemId);
    setPromotionDealPriceDrafts((current) => ({
      ...current,
      [item.mlItemId]: dealPrice > 0 ? dealPrice.toFixed(2) : "",
    }));
    setPromotionDiscountDrafts((current) => ({
      ...current,
      [item.mlItemId]:
        dealPrice > 0
          ? calculateDiscountPercent(item.originalPrice, dealPrice)
          : "",
    }));
  }

  function cancelEditingPromotionItem() {
    setEditingPromotionItemId(null);
  }

  function updatePromotionDealPriceDraft(
    item: PromotionItemEnriched,
    value: string,
  ) {
    setPromotionDealPriceDrafts((current) => ({
      ...current,
      [item.mlItemId]: value,
    }));

    const parsedPrice = Number.parseFloat(value.replace(",", "."));
    setPromotionDiscountDrafts((current) => ({
      ...current,
      [item.mlItemId]: Number.isFinite(parsedPrice)
        ? calculateDiscountPercent(item.originalPrice, parsedPrice)
        : "",
    }));
  }

  function updatePromotionDiscountDraft(
    item: PromotionItemEnriched,
    value: string,
  ) {
    setPromotionDiscountDrafts((current) => ({
      ...current,
      [item.mlItemId]: value,
    }));

    const parsedDiscount = Number.parseFloat(value.replace(",", "."));
    setPromotionDealPriceDrafts((current) => ({
      ...current,
      [item.mlItemId]: Number.isFinite(parsedDiscount)
        ? calculateDealPriceFromDiscount(item.originalPrice, parsedDiscount)
        : "",
    }));
  }

  async function handleReapplyPromotionItem(item: PromotionItemEnriched) {
    if (!canManageItems) return;
    const draft = promotionDealPriceDrafts[item.mlItemId] ?? "";
    const dealPrice = Number.parseFloat(draft.replace(",", "."));
    const currentDealPrice = currentPromotionDealPrice(item);

    if (!Number.isFinite(dealPrice) || dealPrice <= 0) {
      toast.error("Informe um preço promocional válido para editar o item.");
      return;
    }
    if (Math.abs(dealPrice - currentDealPrice) < 0.01) {
      toast.info("O preço promocional informado é igual ao preço atual.");
      return;
    }
    if (!isPromotionDealPriceAllowed(item.originalPrice, dealPrice)) {
      const maxDealPrice = getMaximumPromotionDealPrice(item.originalPrice);
      toast.error(
        `O Mercado Livre exige desconto maior que 5%. Use no máximo ${formatBRL(maxDealPrice ?? item.originalPrice)}.`,
      );
      return;
    }

    const topDealPrice =
      typeof item.topDealPrice === "number" &&
      item.topDealPrice > 0 &&
      item.topDealPrice < dealPrice &&
      isPromotionDealPriceAllowed(item.originalPrice, item.topDealPrice)
        ? item.topDealPrice
        : null;

    setItemActionId(item.mlItemId);

    try {
      const res = await fetch(
        `/api/promotions/items/${item.mlItemId}/reapply?accountId=${accountId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            promotionId: promotion.id,
            promotionType: promotion.type,
            dealPrice,
            ...(topDealPrice ? { topDealPrice } : {}),
            ...(item.offerId ? { offerId: item.offerId } : {}),
          }),
        },
      );

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(
          body?.message ??
            body?.error ??
            "Não foi possível editar o preço promocional do item.",
        );
        return;
      }

      toast.success("Preço promocional editado.");
      setEditingPromotionItemId(null);
      await load();
    } catch {
      toast.error("Erro de conexão ao editar preço promocional.");
    } finally {
      setItemActionId(null);
    }
  }

  async function handleAddCandidate(item: PromotionItemEnriched) {
    if (!canManageItems) return;
    const draft = eligibleDealPriceDrafts[item.mlItemId] ?? "";
    const dealPrice = Number.parseFloat(draft.replace(",", "."));

    if (!Number.isFinite(dealPrice) || dealPrice <= 0) {
      toast.error("Informe um preço promocional válido para adicionar o item.");
      return;
    }
    if (!isPromotionDealPriceAllowed(item.originalPrice, dealPrice)) {
      const maxDealPrice = getMaximumPromotionDealPrice(item.originalPrice);
      toast.error(
        `O Mercado Livre exige desconto maior que 5%. Use no máximo ${formatBRL(maxDealPrice ?? item.originalPrice)}.`,
      );
      return;
    }

    const topDealPrice =
      typeof item.topDealPrice === "number" &&
      item.topDealPrice > 0 &&
      item.topDealPrice < dealPrice &&
      isPromotionDealPriceAllowed(item.originalPrice, item.topDealPrice)
        ? item.topDealPrice
        : null;

    setItemActionId(item.mlItemId);

    try {
      const res = await fetch(
        `/api/promotions/items/${item.mlItemId}?accountId=${accountId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            promotionId: promotion.id,
            promotionType: promotion.type,
            dealPrice,
            ...(topDealPrice ? { topDealPrice } : {}),
          }),
        },
      );

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(
          body?.message ?? body?.error ?? "Não foi possível adicionar o item à campanha.",
        );
        return;
      }

      toast.success("Item adicionado à campanha.");
      await load();
      setItemFilter("campaign");
    } catch {
      toast.error("Erro de conexão ao adicionar item.");
    } finally {
      setItemActionId(null);
    }
  }

  async function handleRemoveItem(item: PromotionItemEnriched) {
    if (!canManageItems) return;
    const confirmed = window.confirm(
      `Remover ${item.title} desta campanha?`,
    );

    if (!confirmed) return;

    setItemActionId(item.mlItemId);

    try {
      const params = new URLSearchParams({
        accountId,
        promotionId: promotion.id,
        type: promotion.type,
      });
      const res = await fetch(
        `/api/promotions/items/${item.mlItemId}?${params.toString()}`,
        {
          method: "DELETE",
        },
      );

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(
          body?.message ?? body?.error ?? "Não foi possível remover o item da campanha.",
        );
        return;
      }

      toast.success("Item removido da campanha.");
      await load();
    } catch {
      toast.error("Erro de conexão ao remover item.");
    } finally {
      setItemActionId(null);
    }
  }

  async function handleDeleteCampaign() {
    if (!canDeleteCampaign) return;
    const confirmed = window.confirm(
      `Excluir a campanha ${promotion.name} no Mercado Livre?`,
    );

    if (!confirmed) return;

    setCampaignDeleting(true);

    try {
      const res = await fetch(
        `/api/promotions/${promotion.id}?accountId=${accountId}`,
        { method: "DELETE" },
      );

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(
          body?.message ?? body?.error ?? "Não foi possível excluir a campanha.",
        );
        return;
      }

      toast.success("Campanha excluída.");
      router.push(`/dashboard/gestao/promocoes?accountId=${accountId}`);
    } catch {
      toast.error("Erro de conexão ao excluir campanha.");
    } finally {
      setCampaignDeleting(false);
    }
  }

  function handleDuplicateCampaign() {
    const params = new URLSearchParams({
      accountId,
      from: "detail",
    });
    router.push(
      `/dashboard/gestao/promocoes/${promotion.id}/duplicar?${params.toString()}`,
    );
  }

  function handleParticipatePromotion() {
    const params = new URLSearchParams({
      accountId,
      from: "detail",
    });
    router.push(
      `/dashboard/gestao/promocoes/${promotion.id}/participar?${params.toString()}`,
    );
  }

  return (
    <>
      <div className="space-y-6">
        {/* Back + Header */}
        <div className="flex items-start gap-3">
          <button
            onClick={() => router.back()}
            className="mt-1 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <PageHeader
            icon={Tag}
            title={promotion.name}
            description="Detalhamento dos itens e rentabilidade."
          />
        </div>

        {/* Promotion summary card */}
        <Card>
          <CardContent className="p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <PromotionTypeBadge
                type={promotion.type}
                promotionId={promotion.id}
              />
              <div className="flex items-center gap-1.5">
                <span
                  className={cn("w-1.5 h-1.5 rounded-full", statusDot)}
                />
                <span className="text-xs text-muted-foreground">
                  {statusLabel}
                </span>
              </div>
              {promotion.benefits && (
                <div className="flex items-center gap-2 text-xs">
                  {promotion.benefits.seller_percent != null && (
                    <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5 font-medium">
                      Sua parte: {promotion.benefits.seller_percent}%
                    </span>
                  )}
                  {promotion.benefits.meli_percent != null && (
                    <span className="bg-muted text-muted-foreground rounded px-1.5 py-0.5">
                      Marketplace: {promotion.benefits.meli_percent}%
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>
                {hasDateRange
                  ? `${formatDateFull(promotion.start_date)} → ${formatDateFull(promotion.finish_date)}`
                  : missingPeriodLabel}
              </span>
            </div>

            {hasDateRange && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{formatDate(promotion.start_date)}</span>
                  {isActive && daysRemaining !== null && (
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {daysRemaining}d restante{daysRemaining !== 1 ? "s" : ""}
                    </span>
                  )}
                  <span>{formatDate(promotion.finish_date)}</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      progressColor,
                    )}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Na campanha", value: campaignItems.length.toString() },
            {
              label: "Elegíveis",
              value: eligibleItems.length.toString(),
              accent:
                eligibleItems.length > 0
                  ? "text-blue-600 dark:text-blue-400"
                  : "",
            },
            {
              label: "Desconto médio",
              value: `${avgDiscountPercent.toFixed(1)}%`,
            },
            {
              label: "Com custo",
              value: `${itemsWithCost}/${totalItems}`,
            },
          ].map(({ label, value, accent }) => (
            <div
              key={label}
              className="rounded-xl border border-border/60 bg-card px-4 py-3 ring-1 ring-foreground/5"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {label}
              </p>
              <p className={cn("mt-0.5 text-xl font-bold text-foreground", accent)}>
                {value}
              </p>
            </div>
          ))}
        </div>

        <PromotionPerformanceSection
          performance={performance}
          loading={performanceLoading}
          error={performanceError}
        />

        {/* Actions bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {canManageItems ? (
            <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Em campanhas do vendedor, você pode adicionar itens elegíveis, editar o preço promocional e remover itens ativos diretamente por aqui.
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2 justify-end">
            {canParticipate ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 border-rose-500/30 text-rose-700 hover:bg-rose-500/10 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
                onClick={handleParticipatePromotion}
              >
                <BadgePercent className="w-4 h-4" />
                Participar
              </Button>
            ) : null}
            {canDuplicate ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 border-amber-500/30 text-amber-700 hover:bg-amber-500/10 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200"
                onClick={handleDuplicateCampaign}
              >
                <Copy className="w-4 h-4" />
                Duplicar campanha
              </Button>
            ) : null}
            {canDeleteCampaign ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={campaignDeleting}
                onClick={handleDeleteCampaign}
              >
                {campaignDeleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                Excluir campanha
              </Button>
            ) : null}
          </div>
        </div>

        {/* Items table */}
        <Card>
          <CardHeader className="border-b border-border/60 pb-3 pt-4 px-4">
            <div className="space-y-3">
              <div className="flex flex-col gap-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Itens da promoção
                </p>
                <p className="text-sm font-semibold text-foreground">
                  {itemSection.title}
                </p>
                <p className="text-xs text-muted-foreground max-w-3xl">
                  {itemSection.body}
                </p>
              </div>

              <div className="flex items-center gap-1 border-b border-border/60 -mx-4 px-4 overflow-x-auto">
                {ITEM_FILTER_TABS.map(({ key, label }) => {
                  const count = filterCounts[key];
                  const isActive = itemFilter === key;

                  if (key !== "all" && count === 0) return null;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleItemFilterChange(key)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap",
                        isActive
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
                      )}
                    >
                      {label}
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
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <ListFiltersRow
                  className="w-full sm:max-w-xl"
                  search={{
                    value: itemSearch,
                    placeholder: "Buscar por produto, SKU ou MLB",
                    onChange: handleItemSearchChange,
                    onClear: clearItemSearch,
                  }}
                />
                <p className="shrink-0 text-xs text-muted-foreground">
                  {filteredItems.length.toLocaleString("pt-BR")} de{" "}
                  {filteredByStatusItems.length.toLocaleString("pt-BR")} itens
                </p>
              </div>

              {itemFilter === "eligible" && (
                <div className="rounded-xl border border-blue-500/20 bg-blue-500/10 px-4 py-3">
                  <p className="text-xs font-medium text-blue-900 dark:text-blue-200">
                    Elegíveis não significam itens ativos na campanha. Eles são convites/candidatos enviados pelo marketplace para possível inclusão.
                  </p>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {filteredItems.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {normalizedItemSearch
                  ? "Nenhum item encontrado para essa busca."
                  : "Nenhum item encontrado nesta visão."}
              </p>
            ) : (
              <>
                <DashboardPagination
                  page={currentItemPage}
                  totalPages={totalItemPages}
                  pageStart={itemPageStart}
                  pageEnd={itemPageEnd}
                  total={filteredItems.length}
                  itemLabel="itens"
                  onPage={setItemPage}
                  className="border-b border-border/60 px-4 py-3"
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1580px] text-xs">
                    <thead>
                      <tr className="border-b border-border/60 bg-muted/20">
                        <th className="text-left px-4 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Produto
                        </th>
                        <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          Situação
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          Preço Original
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          Custo
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          Preço Promo
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          Desconto
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Taxa Est.
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Frete Est.
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Imposto
                        </th>
                        <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Margem
                        </th>
                        <th className="text-right px-4 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide">
                          Lucro
                        </th>
                        {canManageItems && (
                          <th className="text-right px-4 py-2.5 font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                            Ações
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedItems.map((item, idx) => {
                        const editing =
                          editingPromotionItemId === item.mlItemId;
                        const candidate = item.status === "candidate";
                        const canEditPromotionPrice = editing || candidate;
                        const dealDraft = candidate
                          ? (eligibleDealPriceDrafts[item.mlItemId] ?? "")
                          : (promotionDealPriceDrafts[item.mlItemId] ?? "");
                        const discountDraft = candidate
                          ? (eligibleDiscountDrafts[item.mlItemId] ?? "")
                          : (promotionDiscountDrafts[item.mlItemId] ?? "");

                        return (
                          <tr
                            key={item.mlItemId}
                            className={cn(
                              "border-b border-border/60 transition-colors hover:bg-muted/20",
                              idx === paginatedItems.length - 1 && "border-b-0",
                            )}
                          >
                        {/* Product */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <ProductThumbnail
                              src={item.thumbnail}
                              alt={item.title}
                              size={36}
                              className="h-9 w-9 rounded"
                              imageClassName="object-contain"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-foreground line-clamp-2 leading-snug text-[12px]">
                                {item.title}
                              </p>
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                {item.sku
                                  ? `SKU ${item.sku} | ${item.mlItemId}`
                                  : item.mlItemId}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Situation */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-1 text-[10px] font-medium",
                              getItemSituation(item.status).className,
                            )}
                          >
                            {getItemSituation(item.status).label}
                          </span>
                        </td>

                        {/* Original price */}
                        <td className="px-3 py-3 text-right text-muted-foreground whitespace-nowrap">
                          {formatBRL(item.originalPrice)}
                        </td>

                        {/* Cost */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <CostValue item={item} />
                        </td>

                        {/* Deal price */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {canEditPromotionPrice ? (
                            <PromotionDealPriceInput
                              item={item}
                              value={dealDraft}
                              onChange={(value) =>
                                candidate
                                  ? updateEligibleDraft(item, value)
                                  : updatePromotionDealPriceDraft(item, value)
                              }
                            />
                          ) : (
                            <PriceCell item={item} />
                          )}
                        </td>

                        {/* Discount */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {canEditPromotionPrice ? (
                            <PromotionDiscountInput
                              value={discountDraft}
                              onChange={(value) =>
                                candidate
                                  ? updateEligibleDiscountDraft(item, value)
                                  : updatePromotionDiscountDraft(item, value)
                              }
                            />
                          ) : (
                            <DiscountCell item={item} />
                          )}
                        </td>

                        {/* Marketplace fee */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <FinancialValue
                            value={item.estimatedMarketplaceFeeAmount}
                            detail={
                              item.estimatedMarketplaceFeeRatePercent !== null
                                ? `${item.estimatedMarketplaceFeeRatePercent.toFixed(1)}%`
                                : null
                            }
                          />
                        </td>

                        {/* Shipping */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <FinancialValue value={item.estimatedShippingCost} />
                        </td>

                        {/* Tax */}
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <FinancialValue
                            value={item.accountTaxAmount}
                            detail={`${item.accountTaxRatePercent.toFixed(1)}%`}
                          />
                        </td>

                        {/* Margin */}
                        <td className="px-3 py-3 text-right">
                          <MarginCell item={item} />
                        </td>

                        {/* Profit */}
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <ProfitCell item={item} />
                        </td>

                        {canManageItems && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {item.status === "candidate" ? (
                              <div className="flex flex-col items-end gap-2">
                                <Button
                                  size="sm"
                                  className="h-8 gap-1.5"
                                  disabled={itemActionId === item.mlItemId}
                                  onClick={() => handleAddCandidate(item)}
                                >
                                  {itemActionId === item.mlItemId ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" />
                                  )}
                                  Adicionar
                                </Button>
                                <p className="text-[10px] text-muted-foreground">
                                  Informe o preço ou o desconto. Máximo aceito:{" "}
                                  {formatBRL(
                                    getMaximumPromotionDealPrice(
                                      item.originalPrice,
                                    ) ?? item.originalPrice,
                                  )}
                                  .
                                </p>
                              </div>
                            ) : isCampaignItemStatus(item.status) ? (
                              editing ? (
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    size="sm"
                                    className="h-8 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-600/90"
                                    disabled={itemActionId === item.mlItemId}
                                    onClick={() => handleReapplyPromotionItem(item)}
                                  >
                                    {itemActionId === item.mlItemId ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5" />
                                    )}
                                    Salvar
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5"
                                    disabled={itemActionId === item.mlItemId}
                                    onClick={cancelEditingPromotionItem}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    Cancelar
                                  </Button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5"
                                    disabled={
                                      itemActionId === item.mlItemId ||
                                      editingPromotionItemId !== null
                                    }
                                    onClick={() => startEditingPromotionItem(item)}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    Editar
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-destructive border-destructive/20 hover:bg-destructive/10 hover:text-destructive"
                                    disabled={
                                      itemActionId === item.mlItemId ||
                                      editingPromotionItemId !== null
                                    }
                                    onClick={() => handleRemoveItem(item)}
                                  >
                                    {itemActionId === item.mlItemId ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                    Remover
                                  </Button>
                                </div>
                              )
                            ) : (
                              <span className="text-muted-foreground/50">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
                <DashboardPagination
                  page={currentItemPage}
                  totalPages={totalItemPages}
                  pageStart={itemPageStart}
                  pageEnd={itemPageEnd}
                  total={filteredItems.length}
                  itemLabel="itens"
                  onPage={setItemPage}
                  className="border-t border-border/60 px-4 py-3"
                />
              </>
            )}
          </CardContent>
        </Card>
      </div>

    </>
  );
}
