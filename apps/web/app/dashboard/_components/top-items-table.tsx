"use client";

import { useRef, useState, useEffect } from "react";
import { Package } from "lucide-react";
import { cn } from "@/lib/utils";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { TOP_ITEMS_COLUMNS, type TableColumn } from "@/lib/table-columns";
import type { DashboardTopItem } from "@/lib/types/dashboard";

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function truncate(text: string, max: number) {
  return text.length > max ? text.slice(0, max).trimEnd() + "…" : text;
}

const MP_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

// ── View mobile: lista de cards ──────────────────────────────────────────────
function MobileCardList({ items }: { items: DashboardTopItem[] }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item, index) => {
        const marginColor =
          (item.profitMargin ?? 0) >= 20
            ? "bg-green-500"
            : (item.profitMargin ?? 0) >= 10
              ? "bg-amber-500"
              : "bg-red-500";

        return (
          <li
            key={`${item.marketplace}-${item.externalId}`}
            className="flex items-center gap-3 px-4 py-3"
          >
            {/* Rank */}
            <span className="text-xs font-bold text-muted-foreground w-5 shrink-0 text-center">
              {index + 1}
            </span>

            {/* Thumbnail */}
            <ProductThumbnail
              src={item.thumbnail}
              alt={item.title}
              size={40}
              className="h-10 w-10 rounded-md"
            />

            {/* Info */}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground leading-tight">
                {truncate(item.title, 38)}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {item.soldQty ?? 0} vendas ·{" "}
                {MP_LABELS[item.marketplace] ?? item.marketplace}
              </p>
            </div>

            {/* Valores */}
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-foreground tabular-nums">
                {formatBRL(item.revenue)}
              </p>
              <div className="flex items-center justify-end gap-1 mt-0.5">
                <div className={cn("w-1.5 h-1.5 rounded-full", marginColor)} />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {(item.profitMargin ?? 0).toFixed(0)}%
                </span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

interface TopItemsTableProps {
  items: DashboardTopItem[];
  variant?: "default" | "compact";
}

function calcMinWidth(columns: TableColumn<DashboardTopItem>[]): number {
  return columns.reduce((sum, col) => sum + (col.minWidth ?? 100), 0);
}

export function TopItemsTable({
  items,
  variant = "default",
}: TopItemsTableProps) {
  if (variant === "compact") {
    return <CompactTopItemsTable items={items} />;
  }

  return <DefaultTopItemsTable items={items} />;
}

function CompactTopItemsTable({ items }: { items: DashboardTopItem[] }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Top 10 anúncios
            </h2>
            <MetricTooltip {...METRIC_TOOLTIPS.topItems} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Produtos com maior faturamento no período.
          </p>
        </div>
        <span className="hidden shrink-0 rounded-full border border-border bg-muted/25 px-2.5 py-1 text-xs text-muted-foreground sm:inline">
          Ranking
        </span>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground">
          <Package className="size-8 opacity-40" />
          <p className="text-sm">Nenhum dado disponível</p>
        </div>
      ) : (
        <>
          <div className="md:hidden">
            <MobileCardList items={items} />
          </div>

          <div className="hidden md:block">
            <div className="grid grid-cols-[minmax(0,1fr)_9rem_9rem] border-b border-border/70 bg-muted/15 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>Anúncio</span>
              <span className="text-right">Vendas</span>
              <span className="text-right">Resultado</span>
            </div>
            <ol className="divide-y divide-border/70">
              {items.map((item, index) => {
                const profitPositive = item.profit >= 0;
                return (
                  <li
                    key={`${item.marketplace}-${item.externalId}`}
                    className="grid min-h-16 grid-cols-[minmax(0,1fr)_9rem_9rem] items-center gap-3 px-5 py-2.5 transition-colors hover:bg-muted/20"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-muted-foreground">
                        {index + 1}
                      </span>
                      <ProductThumbnail
                        src={item.thumbnail}
                        alt={item.title}
                        size={40}
                        className="size-10 rounded-lg"
                      />
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-medium text-foreground"
                          title={item.title}
                        >
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {MP_LABELS[item.marketplace] ?? item.marketplace}
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums text-foreground">
                        {formatBRL(item.revenue)}
                      </p>
                      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                        {item.soldQty.toLocaleString("pt-BR")} un.
                      </p>
                    </div>

                    <div className="text-right">
                      <p
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          profitPositive ? "text-success" : "text-destructive",
                        )}
                      >
                        {formatBRL(item.profit)}
                      </p>
                      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                        Margem{" "}
                        {item.profitMargin.toLocaleString("pt-BR", {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                        %
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </>
      )}
    </section>
  );
}

function DefaultTopItemsTable({ items }: { items: DashboardTopItem[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const check = () => {
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };

    check();
    el.addEventListener("scroll", check);
    window.addEventListener("resize", check);
    return () => {
      el.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [items]);

  return (
    <div className="rounded-xl border border-border bg-card">
      {/* Header do card */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Top 10 Anúncios
          </span>
          <MetricTooltip {...METRIC_TOOLTIPS.topItems} />
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-muted-foreground">
          <Package className="w-8 h-8 opacity-40" />
          <p className="text-sm">Nenhum dado disponível</p>
        </div>
      ) : (
        <>
          {/* View mobile: cards (< lg) */}
          <div className="lg:hidden">
            <MobileCardList items={items} />
          </div>

          {/* View desktop: tabela com scroll (lg+) */}
          <div className="hidden lg:block">
            {/* Wrapper relativo para o fade */}
            <div className="relative">
              {/* Fade gradient direito — aparece só quando há mais conteúdo */}
              {canScrollRight && (
                <div className="absolute right-0 top-0 bottom-0 w-12 bg-linear-to-l from-card to-transparent pointer-events-none z-10" />
              )}

              {/* Tabela com scroll */}
              <div
                ref={scrollRef}
                className="overflow-x-auto scroll-smooth scrollbar-thin"
              >
                <table
                  className="w-full text-sm"
                  style={{ minWidth: calcMinWidth(TOP_ITEMS_COLUMNS) }}
                >
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/20">
                      {TOP_ITEMS_COLUMNS.map((col) => (
                        <th
                          key={col.key}
                          style={{ minWidth: col.minWidth }}
                          className={cn(
                            "px-5 py-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground whitespace-nowrap",
                            col.align === "right" && "text-right",
                            col.align === "center" && "text-center",
                          )}
                        >
                          <div
                            className={cn(
                              "flex items-center gap-1",
                              col.align === "right" && "justify-end",
                              col.align === "center" && "justify-center",
                            )}
                          >
                            {col.label}
                            {col.tooltip && <MetricTooltip {...col.tooltip} />}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {items.map((item, index) => (
                      <tr
                        key={`${item.marketplace}-${item.externalId}`}
                        className={cn(
                          "border-b border-border/60 last:border-0 hover:bg-muted/20 transition-colors",
                          index % 2 === 1 && "bg-muted/10",
                        )}
                      >
                        {TOP_ITEMS_COLUMNS.map((col) => (
                          <td
                            key={col.key}
                            style={{ minWidth: col.minWidth }}
                            className={cn(
                              "px-5 py-3.5",
                              col.align === "right" && "text-right",
                              col.align === "center" && "text-center",
                            )}
                          >
                            {col.render(item)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
