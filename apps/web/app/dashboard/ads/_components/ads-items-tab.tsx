"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CircleDollarSign,
  SlidersHorizontal,
  TrendingUp,
  X,
} from "lucide-react";
import { AdsItemsTable, type SortableColumn } from "./ads-items-table";
import { cn } from "@/lib/utils";
import { dashboardFilterSecondaryButtonClassName } from "@/lib/dashboard-filter-controls";
import { DashboardPagination } from "../../_components/dashboard-pagination";
import { DashboardFilterSelect } from "../../_components/dashboard-filter-select";
import {
  DashboardFilterSearchInput,
  FILTER_SEARCH_PLACEHOLDERS,
} from "../../_components/dashboard-filter-search-input";
import { MetricStrip, type MetricStripItem } from "../../_components/metric-strip";
import { InlineUpdateStatus } from "../../_components/async-status";
import { useAdsFilters } from "../_hooks/use-ads-filters";
import { getPaginationWindow } from "@/lib/pagination";
import type { AdsItemsResponse, AdsItemRow } from "@/lib/types/ads";

const PAGE_SIZE = 10;

type QuickFilter = "outside" | "missing_cost" | "scale" | "paused" | "";

interface AdsItemsTabProps {
  data: AdsItemsResponse;
  status?: string;
  bucket?: string;
  sort?: string;
}

function formatBRL(value: number | null): string {
  if (value === null) return "Indisponível";
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function hasMissingCost(item: AdsItemRow): boolean {
  return item.missingCost;
}

export function AdsItemsTab({
  data,
  status = "all",
  bucket = "all",
  sort = "orb",
}: AdsItemsTabProps) {
  const adsFilters = useAdsFilters();
  const activeStatus = adsFilters.status || status;
  const activeBucket = adsFilters.bucket || bucket;
  const activeSort = adsFilters.sort || sort;
  const [search, setSearch] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("");
  const [sortColumn, setSortColumn] = useState<SortableColumn | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);

  const { items, summary } = data;
  const primaryMetrics: MetricStripItem[] = [
    {
      label: "Anúncios ativos",
      value: summary.activeItems.toLocaleString("pt-BR"),
      supporting: `${summary.radar.pausedCount.toLocaleString("pt-BR")} pausados`,
    },
    {
      label: "Investimento",
      value: formatBRL(summary.totalAdSpend),
      supporting: `ACOS médio ${summary.avgAcos.toFixed(1)}%`,
      state: "attention",
    },
    {
      label: "Receita por Ads",
      value: formatBRL(summary.totalAmount),
      supporting: `ROAS médio ${summary.avgRoas.toFixed(2)}x`,
      state: "positive",
    },
    {
      label: "Lucro após Ads",
      value: formatBRL(summary.netProfit),
      supporting: "Sem receita orgânica",
      state:
        summary.netProfit === null
          ? "default"
          : summary.netProfit < 0
            ? "danger"
            : "positive",
    },
    {
      label: "Margem após Ads",
      value: summary.netMargin === null ? "Indisponível" : `${summary.netMargin.toFixed(1)}%`,
      supporting: `${items.filter(hasMissingCost).length.toLocaleString("pt-BR")} sem custo completo`,
      state:
        summary.netMargin === null
          ? "default"
          : summary.netMargin < 0
            ? "danger"
            : "positive",
    },
  ];

  const uniqueCampaigns = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of items) {
      const key = `${item.campaignId}:${item.marketplaceAccountId}`;
      if (item.campaignId && !seen.has(key)) {
        seen.set(key, `${item.campaignName} · ${item.marketplaceAccountId.slice(0, 8)}`);
      }
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [items]);

  function handleSort(column: SortableColumn) {
    if (sortColumn === column) {
      setSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDir("desc");
    }
    setPage(0);
  }

  function handleQuickFilter(filter: Exclude<QuickFilter, "">) {
    setQuickFilter((current) => (current === filter ? "" : filter));
    setPage(0);
  }

  function clearLocalFilters() {
    setSearch("");
    setCampaignFilter("");
    setQuickFilter("");
    setPage(0);
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (
        query &&
        !item.title.toLowerCase().includes(query) &&
        !item.itemId.toLowerCase().includes(query) &&
        !item.campaignName.toLowerCase().includes(query)
      ) {
        return false;
      }
      if (
        campaignFilter &&
        `${item.campaignId}:${item.marketplaceAccountId}` !== campaignFilter
      ) {
        return false;
      }
      if (!matchesStatus(item, activeStatus)) return false;
      if (!matchesBucket(item, activeBucket)) return false;
      if (!matchesQuickFilter(item, quickFilter)) return false;
      return true;
    });
  }, [items, search, campaignFilter, activeStatus, activeBucket, quickFilter]);

  const strategicSorted = useMemo(
    () => sortItems(filtered, activeSort),
    [filtered, activeSort],
  );

  useEffect(() => {
    setSortColumn(null);
    setSortDir("desc");
    setPage(0);
  }, [activeStatus, activeBucket, activeSort]);

  const sorted = useMemo(() => {
    if (!sortColumn) return strategicSorted;
    return [...strategicSorted].sort((left, right) => {
      const leftValue = (left[sortColumn] as number | null) ?? 0;
      const rightValue = (right[sortColumn] as number | null) ?? 0;
      return sortDir === "asc" ? leftValue - rightValue : rightValue - leftValue;
    });
  }, [strategicSorted, sortColumn, sortDir]);

  const pagination = getPaginationWindow({
    page: page + 1,
    pageSize: PAGE_SIZE,
    total: sorted.length,
  });
  const currentPageIndex = pagination.page - 1;
  const pageItems = sorted.slice(
    currentPageIndex * PAGE_SIZE,
    pagination.page * PAGE_SIZE,
  );
  const hasActiveLocalFilters = Boolean(search || campaignFilter || quickFilter);

  useEffect(() => {
    if (page !== currentPageIndex) setPage(currentPageIndex);
  }, [currentPageIndex, page]);

  return (
    <div className="space-y-5">
      <MetricStrip items={primaryMetrics} />

      <ItemsDecisionFilters
        items={items}
        active={quickFilter}
        onChange={handleQuickFilter}
      />

      <AdsItemsFilters
        status={activeStatus}
        bucket={activeBucket}
        sort={activeSort}
        setStrategicFilter={adsFilters.setStrategicFilter}
        isPending={adsFilters.isPending}
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(0);
        }}
        onSearchClear={() => {
          setSearch("");
          setPage(0);
        }}
        campaignFilter={campaignFilter}
        onCampaignFilterChange={(value) => {
          setCampaignFilter(value);
          setPage(0);
        }}
        uniqueCampaigns={uniqueCampaigns}
        hasActiveLocalFilters={hasActiveLocalFilters}
        onClearLocalFilters={clearLocalFilters}
      />

      <AdsItemsTable
        items={pageItems}
        sortColumn={sortColumn}
        sortDir={sortDir}
        onSort={handleSort}
      />

      <DashboardPagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageStart={pagination.pageStart}
        pageEnd={pagination.pageEnd}
        total={sorted.length}
        itemLabel="anúncios"
        onPage={(nextPage) => setPage(nextPage - 1)}
      />
    </div>
  );
}

function ItemsDecisionFilters({
  items,
  active,
  onChange,
}: {
  items: AdsItemRow[];
  active: QuickFilter;
  onChange: (filter: Exclude<QuickFilter, "">) => void;
}) {
  const decisions = useMemo(
    () => [
      {
        key: "outside" as const,
        label: "Fora da meta",
        count: items.filter((item) => item.goalStatus === "outside").length,
        detail: "Revisar eficiência",
        icon: AlertTriangle,
        tone: "danger",
      },
      {
        key: "missing_cost" as const,
        label: "Sem custo",
        count: items.filter(hasMissingCost).length,
        detail: "Resultado pode estar incorreto",
        icon: CircleDollarSign,
        tone: "attention",
      },
      {
        key: "scale" as const,
        label: "Prontos para escalar",
        count: items.filter(isScaleOpportunity).length,
        detail: "Oportunidade identificada",
        icon: TrendingUp,
        tone: "positive",
      },
      {
        key: "paused" as const,
        label: "Pausados",
        count: items.filter(isPaused).length,
        detail: "Fora de operação",
        icon: SlidersHorizontal,
        tone: "default",
      },
    ],
    [items],
  );

  return (
    <section aria-label="Filtros rápidos" className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 xl:grid-cols-4">
      {decisions.map((decision, index) => {
        const Icon = decision.icon;
        const selected = active === decision.key;
        return (
          <button
            key={decision.key}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(decision.key)}
            className={cn(
              "min-h-24 border-border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              index > 0 && "border-t sm:border-t-0 sm:border-l",
              index === 2 && "sm:border-l-0 sm:border-t xl:border-l xl:border-t-0",
              index === 3 && "sm:border-t xl:border-t-0",
              selected ? "bg-surface-interactive" : "hover:bg-surface-interactive",
            )}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-muted-foreground">{decision.label}</span>
              <Icon
                className={cn(
                  "h-4 w-4",
                  decision.tone === "danger" && "text-destructive",
                  decision.tone === "attention" && "text-warning",
                  decision.tone === "positive" && "text-success",
                  decision.tone === "default" && "text-muted-foreground",
                )}
                aria-hidden="true"
              />
            </span>
            <span className="mt-1 block text-xl font-semibold tabular-nums text-foreground">
              {decision.count.toLocaleString("pt-BR")}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{decision.detail}</span>
          </button>
        );
      })}
    </section>
  );
}

function AdsItemsFilters({
  status,
  bucket,
  sort,
  setStrategicFilter,
  isPending,
  search,
  onSearchChange,
  onSearchClear,
  campaignFilter,
  onCampaignFilterChange,
  uniqueCampaigns,
  hasActiveLocalFilters,
  onClearLocalFilters,
}: {
  status: string;
  bucket: string;
  sort: string;
  setStrategicFilter: (key: "status" | "bucket" | "sort", value: string) => void;
  isPending: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  onSearchClear: () => void;
  campaignFilter: string;
  onCampaignFilterChange: (value: string) => void;
  uniqueCampaigns: Array<{ id: string; name: string }>;
  hasActiveLocalFilters: boolean;
  onClearLocalFilters: () => void;
}) {
  const filterCount =
    Number(Boolean(campaignFilter)) +
    Number(status !== "all") +
    Number(bucket !== "all");

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between",
          isPending && "pointer-events-none opacity-60",
        )}
      >
        <DashboardFilterSearchInput
        value={search}
        placeholder={FILTER_SEARCH_PLACEHOLDERS.itemCatalog}
        ariaLabel="Buscar anúncio por título, ID ou campanha"
        onChange={onSearchChange}
        onClear={onSearchClear}
        className="relative min-w-0 flex-1 lg:max-w-sm"
      />

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        <DashboardFilterSelect
          aria-label="Ordenação de anúncios"
          value={sort}
          onChange={(value) => setStrategicFilter("sort", value)}
          options={[
            { value: "orb", label: "Prioridade ORB" },
            { value: "worst", label: "Pior desempenho" },
            { value: "best", label: "Melhor desempenho" },
            { value: "spend", label: "Maior investimento" },
          ]}
          menuAlign="right"
        />

        <details className="relative">
          <summary className={cn(dashboardFilterSecondaryButtonClassName, "min-h-11 list-none")}>
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Filtros{filterCount > 0 ? ` (${filterCount})` : ""}
          </summary>
          <div className="mt-2 grid w-full gap-3 rounded-xl border border-border bg-card p-3 shadow-lg sm:absolute sm:right-0 sm:z-40 sm:w-80">
            <DashboardFilterSelect
              aria-label="Campanha"
              value={campaignFilter}
              onChange={onCampaignFilterChange}
              options={[
                { value: "", label: "Todas as campanhas" },
                ...uniqueCampaigns.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              className="block w-full"
              triggerClassName="w-full"
              menuMaxWidthClassName="max-w-md"
            />
            <DashboardFilterSelect
              aria-label="Status dos anúncios"
              value={status}
              onChange={(value) => setStrategicFilter("status", value)}
              options={[
                { value: "all", label: "Todos os status" },
                { value: "active", label: "Em operação" },
                { value: "paused", label: "Pausados" },
              ]}
              className="block w-full"
              triggerClassName="w-full"
            />
            <DashboardFilterSelect
              aria-label="Classificação ORB"
              value={bucket}
              onChange={(value) => setStrategicFilter("bucket", value)}
              options={[
                { value: "all", label: "Todas as classificações" },
                { value: "outside_goal", label: "Fora da meta" },
                { value: "ready_to_scale", label: "Prontos para escalar" },
                { value: "subinvested", label: "Subinvestidos" },
                { value: "no_goal", label: "Sem meta" },
              ]}
              className="block w-full"
              triggerClassName="w-full"
            />
          </div>
        </details>

        {hasActiveLocalFilters ? (
          <button type="button" onClick={onClearLocalFilters} className={cn(dashboardFilterSecondaryButtonClassName, "min-h-11")}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Limpar busca e atalhos
          </button>
        ) : null}
        </div>
      </div>
      <InlineUpdateStatus visible={isPending} label="Atualizando anúncios…" />
    </div>
  );
}

function matchesStatus(item: AdsItemRow, status: string): boolean {
  if (status === "active" && isPaused(item)) return false;
  if (status === "paused" && !isPaused(item)) return false;
  return true;
}

function matchesBucket(item: AdsItemRow, bucket: string): boolean {
  return bucket === "all" || item.decisionBucket === bucket;
}

function matchesQuickFilter(item: AdsItemRow, quickFilter: QuickFilter): boolean {
  if (!quickFilter) return true;
  if (quickFilter === "outside") return item.goalStatus === "outside";
  if (quickFilter === "missing_cost") return hasMissingCost(item);
  if (quickFilter === "paused") return isPaused(item);
  return isScaleOpportunity(item);
}

function sortItems(items: AdsItemRow[], sort: string): AdsItemRow[] {
  return [...items].sort((left, right) => {
    const pausedDifference = Number(isPaused(left)) - Number(isPaused(right));
    if (pausedDifference !== 0) return pausedDifference;
    if (sort === "worst") {
      return right.goalDeviationPercent - left.goalDeviationPercent || right.adSpend - left.adSpend;
    }
    if (sort === "best") return right.roas - left.roas || left.acos - right.acos;
    if (sort === "spend") return right.adSpend - left.adSpend;
    return right.priorityScore - left.priorityScore || right.adSpend - left.adSpend;
  });
}

function isScaleOpportunity(item: AdsItemRow): boolean {
  return item.decisionBucket === "ready_to_scale" || item.decisionBucket === "subinvested";
}

function isPaused(item: Pick<AdsItemRow, "decisionBucket" | "status">): boolean {
  return item.decisionBucket === "paused" || item.status === "paused" || item.status === "archived";
}
