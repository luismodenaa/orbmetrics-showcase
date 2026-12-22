"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AbcCurveChart } from "@/app/dashboard/_components/abc-curve-chart";
import { ListFiltersRow } from "@/app/dashboard/_components/list-filters-row";
import { FilterToolbar } from "@/app/dashboard/_components/filter-toolbar";
import { FILTER_SEARCH_PLACEHOLDERS } from "@/app/dashboard/_components/dashboard-filter-search-input";
import { matchesItemCatalogSearch } from "@/lib/item-catalog-search";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { useAnalyticsFilters } from "../_hooks/use-analytics-filters";
import type { ABCItem } from "@/lib/types/dashboard";
import { clampPage } from "@/lib/pagination";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableNumericCellClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { cn } from "@/lib/utils";

type CurveFilter = "" | "A" | "B" | "C";

const PAGE_SIZE = 8;

const CURVE_OPTIONS = [
  { value: "", label: "Todas as curvas" },
  { value: "A", label: "Curva A" },
  { value: "B", label: "Curva B" },
  { value: "C", label: "Curva C" },
] as const;

const CURVE_STRIPE = {
  A: "bg-success",
  B: "bg-warning",
  C: "bg-primary",
} as const;

const CURVE_BADGE = {
  A: "border-success/20 bg-success/10 text-success",
  B: "border-warning/20 bg-warning/10 text-warning",
  C: "border-primary/20 bg-primary/10 text-primary",
} as const;

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function getCumulativeShare(item: ABCItem) {
  return item.cumulativeSharePercent ?? item.cumulativeRevenuePercent ?? 0;
}

function CurveBadge({ item }: { item: ABCItem }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-5 border px-2 text-[10px] font-medium leading-none",
        CURVE_BADGE[item.abcClass],
      )}
    >
      Curva {item.abcClass}
    </Badge>
  );
}

function Rank({ value }: { value: number }) {
  return (
    <span
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-lg text-xs font-semibold tabular-nums",
        value <= 3
          ? "bg-primary/10 text-primary"
          : "bg-muted text-muted-foreground",
      )}
      aria-label={`${value}º no ranking`}
    >
      {value}
    </span>
  );
}

function MobileMetric({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-1 truncate text-sm font-semibold tabular-nums text-foreground",
          valueClass,
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function MobileProductRecord({
  item,
  rank,
}: {
  item: ABCItem;
  rank: number;
}) {
  const stripeClass = CURVE_STRIPE[item.abcClass];
  const marginClass =
    item.profitMargin < 0 ? "text-destructive" : "text-success";
  const profitClass = item.profit < 0 ? "text-destructive" : "text-success";

  return (
    <article className="relative overflow-hidden rounded-xl border border-border bg-card p-4">
      <span
        className={cn("absolute inset-y-3 left-0 w-0.5 rounded-full", stripeClass)}
        aria-hidden="true"
      />

      <div className="flex min-w-0 items-start gap-3">
        <Rank value={rank} />
        <ProductThumbnail
          src={item.thumbnail}
          alt={item.title}
          size={44}
          className="size-11 shrink-0 rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground">
            {item.title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <CurveBadge item={item} />
            <Badge
              variant="outline"
              className="h-5 border-border/70 px-2 text-[10px] font-medium leading-none text-muted-foreground"
            >
              {item.marketplace.replaceAll("_", " ")}
            </Badge>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              Acumulado {getCumulativeShare(item).toFixed(1)}%
            </span>
          </div>
          <p className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground">
            SKU {item.sku || "não informado"}
          </p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/60 pt-3">
        <MobileMetric label="Faturamento" value={formatCurrency(item.revenue)} />
        <MobileMetric label="Unidades" value={item.soldQty.toLocaleString("pt-BR")} />
        <MobileMetric
          label="Margem"
          value={`${item.profitMargin.toFixed(1)}%`}
          valueClass={marginClass}
        />
        <MobileMetric
          label="Lucro"
          value={formatCurrency(item.profit)}
          valueClass={profitClass}
        />
      </dl>
    </article>
  );
}

interface ISalesAbcTabProps {
  items: ABCItem[];
}

export function SalesAbcTab({ items }: ISalesAbcTabProps) {
  const { page, setPage } = useAnalyticsFilters();
  const [curve, setCurve] = useState<CurveFilter>("");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const previousFilterKeyRef = useRef<string | null>(null);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (curve && item.abcClass !== curve) return false;

      return matchesItemCatalogSearch(
        {
          title: item.title,
          sku: item.sku,
          externalId: item.externalId,
        },
        deferredQuery,
      );
    });
  }, [curve, deferredQuery, items]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const currentPage = clampPage(page, totalPages);
  const filterKey = `${curve}|${deferredQuery}`;

  useEffect(() => {
    if (previousFilterKeyRef.current === null) {
      previousFilterKeyRef.current = filterKey;
    } else if (previousFilterKeyRef.current !== filterKey) {
      previousFilterKeyRef.current = filterKey;
      if (page !== 1) {
        setPage(1);
      }
      return;
    }

    if (page !== currentPage) {
      setPage(currentPage);
    }
  }, [currentPage, filterKey, page, setPage]);

  const pagedItems = filteredItems.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const pageStart = filteredItems.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * PAGE_SIZE, filteredItems.length);

  return (
    <div className="space-y-4">
      <AbcCurveChart items={items} />

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="border-b border-border/60 px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-semibold text-foreground">
                Produtos da Curva ABC
              </h2>
              <p className="text-sm text-muted-foreground">
                {filteredItems.length.toLocaleString("pt-BR")} produto(s) no recorte atual. Use os filtros para isolar os itens mais relevantes da análise.
              </p>
            </div>

            <DashboardPagination
              page={currentPage}
              totalPages={totalPages}
              pageStart={pageStart}
              pageEnd={pageEnd}
              total={filteredItems.length}
              itemLabel="produtos"
              onPage={setPage}
              compact
            />
          </div>
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          <FilterToolbar>
            <ListFiltersRow
              selects={[
                {
                  ariaLabel: "Classe da Curva ABC",
                  value: curve,
                  onChange: (value) => setCurve(value as CurveFilter),
                  options: CURVE_OPTIONS.map((option) => ({ ...option })),
                },
              ]}
              search={{
                value: query,
                placeholder: FILTER_SEARCH_PLACEHOLDERS.itemCatalog,
                onChange: setQuery,
                onClear: () => setQuery(""),
              }}
              showClearAll={!!(curve || query)}
              onClearAll={() => {
                setCurve("");
                setQuery("");
              }}
            />
          </FilterToolbar>

          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card py-16 text-muted-foreground">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted/60">
                <Search className="h-5 w-5 opacity-40" />
              </div>
              <p className="text-sm">Nenhum produto encontrado para os filtros atuais da Curva ABC.</p>
            </div>
          ) : (
            <>
              <div
                className={cn(
                  "hidden lg:block",
                  dashboardTableSurfaceClassName,
                )}
              >
                <table className="w-full table-fixed text-sm">
                  <caption className="sr-only">
                    Produtos classificados pela Curva ABC no período selecionado
                  </caption>
                  <thead>
                    <tr className={dashboardTableHeaderRowClassName}>
                      <th scope="col" className="w-[6%] px-3 py-3 text-center text-xs font-medium">
                        Pos.
                      </th>
                      <th scope="col" className="w-[34%] px-3 py-3 text-left text-xs font-medium">
                        Produto
                      </th>
                      <th scope="col" className="w-[14%] px-3 py-3 text-left text-xs font-medium">
                        Classificação
                      </th>
                      <th scope="col" className="w-[13%] px-3 py-3 text-right text-xs font-medium">
                        Faturamento
                      </th>
                      <th scope="col" className="w-[9%] px-3 py-3 text-right text-xs font-medium">
                        Unidades
                      </th>
                      <th scope="col" className="w-[10%] px-3 py-3 text-right text-xs font-medium">
                        Margem
                      </th>
                      <th scope="col" className="w-[14%] px-3 py-3 text-right text-xs font-medium">
                        Lucro
                      </th>
                    </tr>
                  </thead>
                  <tbody className={dashboardTableBodyClassName}>
                    {pagedItems.map((item, index) => {
                      const absoluteRank = (currentPage - 1) * PAGE_SIZE + index + 1;
                      const marginClass =
                        item.profitMargin < 0 ? "text-destructive" : "text-success";
                      const profitClass =
                        item.profit < 0 ? "text-destructive" : "text-success";

                      return (
                        <tr
                          key={`${item.marketplace}-${item.externalId}`}
                          className={dashboardTableRowClassName}
                        >
                          <td className="px-3 py-3 text-center">
                            <Rank value={absoluteRank} />
                          </td>
                          <td className="min-w-0 px-3 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <ProductThumbnail
                                src={item.thumbnail}
                                alt={item.title}
                                size={40}
                                className="size-10 shrink-0 rounded-lg"
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  className="truncate font-medium text-foreground"
                                  title={item.title}
                                >
                                  {item.title}
                                </p>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  <span className="font-mono">
                                    SKU {item.sku || "não informado"}
                                  </span>
                                  <span className="px-1.5 text-border">·</span>
                                  {item.marketplace.replaceAll("_", " ")}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <CurveBadge item={item} />
                            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                              {getCumulativeShare(item).toFixed(1)}% acumulado
                            </p>
                          </td>
                          <td
                            className={cn(
                              "px-3 py-3 font-medium text-foreground",
                              dashboardTableNumericCellClassName,
                            )}
                          >
                            {formatCurrency(item.revenue)}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-3 font-medium text-foreground",
                              dashboardTableNumericCellClassName,
                            )}
                          >
                            {item.soldQty.toLocaleString("pt-BR")}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-3 font-semibold",
                              dashboardTableNumericCellClassName,
                              marginClass,
                            )}
                          >
                            {item.profitMargin.toFixed(1)}%
                          </td>
                          <td
                            className={cn(
                              "px-3 py-3 font-semibold",
                              dashboardTableNumericCellClassName,
                              profitClass,
                            )}
                          >
                            {formatCurrency(item.profit)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 lg:hidden">
                {pagedItems.map((item, index) => {
                  return (
                    <MobileProductRecord
                      key={`${item.marketplace}-${item.externalId}`}
                      item={item}
                      rank={(currentPage - 1) * PAGE_SIZE + index + 1}
                    />
                  );
                })}
              </div>

              {totalPages > 1 ? (
                <DashboardPagination
                  page={currentPage}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={filteredItems.length}
                  itemLabel="produtos"
                  onPage={setPage}
                />
              ) : null}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
