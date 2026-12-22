"use client";

import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { cn } from "@/lib/utils";
import type { AdsItemRow, CampaignHealth } from "@/lib/types/ads";
import {
  AdsProfitCompositionPopover,
  MISSING_COST_ITEM_WARNING,
  MissingCostWarningIcon,
} from "./ads-profit-composition";

const HEALTH_BADGE: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-success/10 text-success",
  good: "bg-primary/10 text-primary",
  warning: "bg-warning/10 text-warning",
  critical: "bg-destructive/10 text-destructive",
};

const HEALTH_LABEL: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
};

function formatBRL(value: number | null): string {
  if (value === null) return "Indisponível";
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function fmtPct(value: number | null): string {
  return value === null ? "Indisponível" : `${value.toFixed(1)}%`;
}

export type SortableColumn =
  | "adSpend"
  | "totalAmount"
  | "organicUnitsAmount"
  | "roas"
  | "acos"
  | "netMargin"
  | "netProfit";

interface AdsItemsTableProps {
  items: AdsItemRow[];
  sortColumn?: SortableColumn | null;
  sortDir?: "asc" | "desc";
  onSort?: (column: SortableColumn) => void;
}

function SortIndicator({
  column,
  sortColumn,
  sortDir,
}: {
  column: SortableColumn;
  sortColumn?: SortableColumn | null;
  sortDir?: "asc" | "desc";
}) {
  if (sortColumn !== column) {
    return <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-35" aria-hidden="true" />;
  }
  return sortDir === "asc" ? (
    <ChevronUp className="h-3 w-3 shrink-0" aria-hidden="true" />
  ) : (
    <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
  );
}

function itemMissingCost(item: AdsItemRow): boolean {
  return item.missingCost;
}

function resultClass(value: number | null): string {
  if (value === null) return "text-muted-foreground";
  return value < 0 ? "text-destructive" : "text-success";
}

function HealthStatus({ health }: { health: CampaignHealth }) {
  if (!health) return <span className="text-xs text-muted-foreground">Sem leitura</span>;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-1 text-xs font-medium",
        HEALTH_BADGE[health],
      )}
    >
      {HEALTH_LABEL[health]}
    </span>
  );
}

function MobileItemRecord({ item }: { item: AdsItemRow }) {
  const missingCost = itemMissingCost(item);
  return (
    <article className="px-4 py-4">
      <div className="flex items-start gap-3">
        <ProductThumbnail
          src={item.thumbnail}
          alt={item.title}
          size={44}
          className="h-11 w-11 shrink-0 rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground">
              {item.title}
            </h3>
            <HealthStatus health={item.health} />
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {item.campaignName} · {item.itemId}
          </p>
        </div>
      </div>

      {item.recommendation ? (
        <p className="mt-3 line-clamp-2 text-sm leading-5 text-muted-foreground">
          {item.recommendation}
        </p>
      ) : null}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3">
        <MobileValue label="Investimento" value={formatBRL(item.adSpend)} />
        <MobileValue label="Receita por Ads" value={formatBRL(item.totalAmount)} />
        <MobileValue
          label="Eficiência"
          value={`${item.roas.toFixed(2)}x ROAS · ${item.acos.toFixed(1)}% ACOS`}
        />
        <MobileValue
          label="Resultado"
          value={
            <span className="inline-flex items-center gap-1">
              {formatBRL(item.netProfit)} · {fmtPct(item.netMargin)}
              {missingCost ? <MissingCostWarningIcon message={MISSING_COST_ITEM_WARNING} /> : null}
            </span>
          }
          valueClass={resultClass(item.netProfit)}
        />
      </dl>
    </article>
  );
}

function MobileValue({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: ReactNode;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 break-words text-sm font-semibold tabular-nums text-foreground", valueClass)}>
        {value}
      </dd>
    </div>
  );
}

export function AdsItemsTable({
  items,
  sortColumn,
  sortDir,
  onSort,
}: AdsItemsTableProps) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
        <p className="text-sm font-medium text-foreground">Nenhum anúncio encontrado</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Revise os filtros ou selecione outro período para continuar.
        </p>
      </div>
    );
  }

  function sortHeader(
    label: string,
    column: SortableColumn,
    className?: string,
  ) {
    const ariaSort =
      sortColumn === column
        ? sortDir === "asc"
          ? "ascending"
          : "descending"
        : "none";
    return (
      <th
        scope="col"
        aria-sort={ariaSort}
        className={cn("px-4 py-3 text-right", className)}
      >
        <button
          type="button"
          onClick={() => onSort?.(column)}
          disabled={!onSort}
          className="ml-auto inline-flex min-h-8 items-center justify-end gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-default"
        >
          {label}
          {onSort ? (
            <SortIndicator column={column} sortColumn={sortColumn} sortDir={sortDir} />
          ) : null}
        </button>
      </th>
    );
  }

  return (
    <section aria-label="Anúncios" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="divide-y divide-border lg:hidden">
        {items.map((item) => (
          <MobileItemRecord
            key={`${item.itemId}:${item.marketplaceAccountId}:${item.campaignId}`}
            item={item}
          />
        ))}
      </div>

      <div className="hidden lg:block">
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/20">
              <th scope="col" className="w-[34%] px-4 py-3 text-left text-xs font-medium text-muted-foreground">
                Anúncio
              </th>
              <th scope="col" className="w-[18%] px-4 py-3 text-left text-xs font-medium text-muted-foreground">
                Decisão
              </th>
              {sortHeader("Investimento", "adSpend", "w-[12%]")}
              {sortHeader("Receita", "totalAmount", "w-[12%]")}
              {sortHeader("Eficiência", "roas", "w-[12%]")}
              {sortHeader("Resultado", "netProfit", "w-[12%]")}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const missingCost = itemMissingCost(item);
              return (
                <tr
                  key={`${item.itemId}:${item.marketplaceAccountId}:${item.campaignId}`}
                  className="border-b border-border/60 last:border-0 transition-colors hover:bg-muted/20"
                >
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProductThumbnail
                        src={item.thumbnail}
                        alt={item.title}
                        size={40}
                        className="h-10 w-10 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground" title={item.title}>
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={`${item.campaignName} · ${item.itemId}`}>
                          {item.campaignName} · {item.itemId}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <HealthStatus health={item.health} />
                    {item.recommendation ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground">
                        {item.recommendation}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                    {formatBRL(item.adSpend)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                    {formatBRL(item.totalAmount)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <p className="font-semibold text-foreground">{item.roas.toFixed(2)}x</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">ACOS {item.acos.toFixed(1)}%</p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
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
                      missingCost={missingCost}
                    >
                      <span className={cn("inline-flex items-center justify-end gap-1 font-semibold", resultClass(item.netProfit))}>
                        {formatBRL(item.netProfit)}
                        {missingCost ? <MissingCostWarningIcon message={MISSING_COST_ITEM_WARNING} /> : null}
                      </span>
                    </AdsProfitCompositionPopover>
                    <p className={cn("mt-0.5 text-xs", resultClass(item.netMargin))}>
                      Margem {fmtPct(item.netMargin)}
                    </p>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
