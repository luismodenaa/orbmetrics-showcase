"use client";

import { TrendingUp, TrendingDown, Minus, Package } from "lucide-react";
import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { MarketplaceLogo } from "@/app/dashboard/_components/marketplace-logo";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { cn } from "@/lib/utils";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { ItemTagBadge } from "./item-tag-badge";
import { useAnalyticsFilters } from "../_hooks/use-analytics-filters";
import type { ItemAnalyticsRow, ItemTag } from "@/lib/types/products";

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function Delta({ value, suffix = "%" }: { value: number; suffix?: string }) {
  const pos = value > 0;
  const neg = value < 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums whitespace-nowrap",
        pos && "text-success",
        neg && "text-destructive",
        !pos && !neg && "text-muted-foreground",
      )}
    >
      {pos && <TrendingUp className="w-3 h-3" />}
      {neg && <TrendingDown className="w-3 h-3" />}
      {!pos && !neg && <Minus className="w-3 h-3" />}
      {value > 0 ? "+" : ""}
      {value.toFixed(value % 1 === 0 ? 0 : 1)}
      {suffix}
    </span>
  );
}

function MarginBadge({ value }: { value: number }) {
  const { bg, text } =
    value >= 30
      ? { bg: "bg-success/10 border-success/20", text: "text-success" }
      : value >= 15
        ? { bg: "bg-green-500/12 border-green-500/20", text: "text-green-600 dark:text-green-400" }
        : value >= 5
          ? { bg: "bg-warning/10 border-warning/20", text: "text-warning" }
          : { bg: "bg-destructive/10 border-destructive/20", text: "text-destructive" };

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center px-1.5 py-0.5 rounded text-xs font-bold tabular-nums border",
        bg,
        text,
      )}
    >
      {value.toFixed(1)}%
    </span>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 leading-none">
      {children}
    </p>
  );
}

function CostRow({
  label,
  value,
  noCost,
}: {
  label: string;
  value: number | null;
  noCost?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-destructive leading-none">
        {label}
      </span>
      <span
        className={cn(
          "text-xs font-semibold tabular-nums leading-none",
          noCost ? "text-muted-foreground" : "text-destructive",
        )}
      >
        {noCost || value === null ? "—" : `-${formatBRL(value)}`}
      </span>
    </div>
  );
}

const TAG_DOT: Record<ItemTag, string> = {
  campiao: "bg-emerald-500",
  estrela_emergente: "bg-blue-500",
  em_queda_rentavel: "bg-amber-500",
  em_queda_risco: "bg-red-500",
  estavel: "bg-muted-foreground/50",
  vendendo_prejuizo: "bg-rose-500",
};

// ── Card de produto ───────────────────────────────────────────────────────────

function ProductCard({
  item,
  rank,
  totalRevenue,
}: {
  item: ItemAnalyticsRow;
  rank: number;
  totalRevenue: number;
}) {
  const pct = totalRevenue > 0 ? (item.revenue / totalRevenue) * 100 : 0;
  const dotClass = TAG_DOT[item.tag];

  return (
    <article className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/20">
      {/* ── Cabeçalho ── */}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-3 pt-4 sm:px-5">
        {/* Rank + tag dot */}
        <div className="flex items-center gap-1.5 shrink-0 w-7">
          <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", dotClass)} />
          <span
            className={cn(
              "text-xs font-bold tabular-nums leading-none",
              rank === 1
                ? "text-amber-400"
                : rank <= 3
                  ? "text-primary/70"
                  : "text-muted-foreground",
            )}
          >
            {rank}
          </span>
        </div>

        {/* Thumbnail */}
        <ProductThumbnail
          src={item.thumbnail}
          alt={item.title}
          size={40}
          className="h-10 w-10 rounded-lg ring-1 ring-border/40"
        />

        {/* Título + SKU */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <MarketplaceLogo marketplace={item.marketplace} size={18} />
            <p
              className="text-sm font-semibold text-foreground/90 truncate leading-snug"
              title={item.title}
            >
              {item.title}
            </p>
          </div>
          {item.sku && (
            <span className="text-[10px] font-mono text-muted-foreground leading-none">
              {`sku: ${item.sku}`}
            </span>
          )}
        </div>

        {/* Tag */}
        <div className="ml-auto shrink-0">
          <ItemTagBadge tag={item.tag} />
        </div>
      </div>

      {/* ── Painéis de métricas ── */}
      <div className="grid grid-cols-1 gap-2.5 px-4 pb-4 md:grid-cols-2 sm:px-5 xl:grid-cols-3">
        {/* Painel 1 — Faturamento */}
        <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 leading-none">
            Faturamento
          </p>
          <p className="text-base font-bold tabular-nums text-foreground leading-none mb-1.5 flex items-center gap-2">
            {formatBRL(item.revenue)}
            <Delta value={item.revenueDelta} />
          </p>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-xs tabular-nums text-base ">
              {item.soldQty.toLocaleString("pt-BR")} un
            </span>
            <Delta value={item.soldQtyDelta} />
          </div>

          {/* % do total */}
          <div className="flex items-center gap-0.5 mb-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground leading-none">
              % do total
            </p>
            <MetricTooltip
              title="% do total"
              description="Quanto este produto representa do faturamento total da análise."
              formula="faturamento do produto / faturamento total da lista"
              tip="Se o produto faturou R$ 10 mil e a análise somou R$ 100 mil, representa 10%."
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 h-2 rounded-full bg-border overflow-hidden">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.max(pct, 0.5)}%` }}
              />
            </div>
            <span className="text-[10px] font-bold tabular-nums text-foreground/70 w-8 text-right shrink-0">
              {pct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Painel 2 — Custos */}
        <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 leading-none">
            Custos
          </p>
          <div className="space-y-2">
            <CostRow label="Taxas" value={item.fees} />
            <CostRow label="Imposto" value={item.tax > 0 ? item.tax : null} noCost={item.tax === 0} />
            <CostRow label="Frete" value={item.shipping} />
            <div className="flex items-center justify-between">
              <span className="text-xs text-red-400 leading-none flex items-center">
                CMV
                {!item.hasCost && (
                  <MetricTooltip
                    title="CMV não cadastrado"
                    description="O custo deste produto não está cadastrado. Acesse a tela de Produtos para inserir o CMV."
                  />
                )}
              </span>
              <span
                className={cn(
                  "text-xs font-semibold tabular-nums leading-none",
                  item.hasCost ? "text-red-400" : "text-muted-foreground",
                )}
              >
                {item.hasCost ? `-${formatBRL(item.cmv)}` : "—"}
              </span>
            </div>
            {item.adSpend > 0 && <CostRow label="Ads (publicidade)" value={item.adSpend} />}
          </div>
        </div>

        {/* Painel 3 — Resultado */}
        <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3 md:col-span-2 xl:col-span-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 leading-none">
            Resultado
          </p>
          <p
            className={cn(
              "text-base font-bold tabular-nums leading-none mb-1.5",
              item.profit >= 0
                ? "text-success"
                : "text-destructive",
            )}
          >
            {formatBRL(item.profit)}
          </p>
          <div className="flex items-center gap-1.5">
            <MarginBadge value={item.margin} />
            <Delta value={item.marginDelta} suffix="pp" />
          </div>
        </div>
      </div>
    </article>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────

interface SalesAnalysisTableProps {
  items: ItemAnalyticsRow[];
  totalRevenue: number;
  total: number;
  page: number;
  totalPages: number;
  loading: boolean;
}

export function SalesAnalysisTable({
  items,
  totalRevenue,
  total,
  page,
  totalPages,
  loading,
}: SalesAnalysisTableProps) {
  const { setPage } = useAnalyticsFilters();
  const pageStart = total === 0 ? 0 : (page - 1) * 50 + 1;
  const pageEnd = Math.min(page * 50, total);

  if (loading) {
    return (
      <div className="space-y-px bg-border/60" role="status" aria-label="Carregando produtos">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="space-y-4 bg-card p-5">
            <div className="h-4 w-2/5 animate-pulse rounded bg-muted" />
            <div className="grid gap-3 md:grid-cols-3">
              <div className="h-24 animate-pulse rounded-lg bg-muted/70" />
              <div className="h-24 animate-pulse rounded-lg bg-muted/70" />
              <div className="h-24 animate-pulse rounded-lg bg-muted/70" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
        <div className="w-12 h-12 rounded-xl bg-muted/60 flex items-center justify-center">
          <Package className="w-6 h-6 opacity-40" />
        </div>
        <p className="text-sm">Nenhum produto encontrado para os filtros selecionados.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden bg-card">
      {/* Paginação topo */}
      <DashboardPagination
        page={page}
        totalPages={totalPages}
        pageStart={pageStart}
        pageEnd={pageEnd}
        total={total}
        itemLabel="produtos"
        onPage={setPage}
        className="border-b border-border px-5 py-3"
      />

      {/* Cards */}
      <div>
        {items.map((item, index) => (
          <ProductCard
            key={`${item.marketplace}-${item.externalId}`}
            item={item}
            rank={pageStart + index}
            totalRevenue={totalRevenue}
          />
        ))}
      </div>

      {/* Paginação rodapé */}
      <DashboardPagination
        page={page}
        totalPages={totalPages}
        pageStart={pageStart}
        pageEnd={pageEnd}
        total={total}
        itemLabel="produtos"
        onPage={setPage}
        className="border-t border-border px-5 py-3"
      />
    </div>
  );
}
