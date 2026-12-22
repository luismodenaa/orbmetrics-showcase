"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GlobalFilterBar } from "../../../_components/global-filter-bar";
import { DashboardFilterSelect } from "../../../_components/dashboard-filter-select";
import { getDashboardPresetRange } from "../../../_components/dashboard-date-filter";
import { getAvailableMarketplacesForFeature } from "@/lib/marketplace-product-availability";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import type {
  ShippingCostDirection,
  ShippingCostMonitoringFilters,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
} from "@/lib/types/shipping-cost-monitoring";

const SYSTEM_STATUS_OPTIONS = [
  { value: "", label: "Todas as detecções" },
  { value: "CONFIRMED", label: "Confirmadas" },
  { value: "SUSPECTED", label: "Suspeitas" },
  { value: "DISMISSED", label: "Descartadas" },
];
const DIRECTION_OPTIONS = [
  { value: "", label: "Aumentos e reduções" },
  { value: "INCREASE", label: "Aumentos" },
  { value: "DECREASE", label: "Reduções" },
];
const REVIEW_STATUS_OPTIONS = [
  { value: "", label: "Todas as revisões" },
  { value: "PENDING", label: "A revisar" },
  { value: "VERIFIED", label: "Verificadas" },
  { value: "IGNORED", label: "Ignoradas" },
];
const DATE_PERIODS: DashboardPeriod[] = ["1d", "yesterday", "7d", "14d", "30d"];

interface ShippingCostMonitoringFiltersProps {
  filters: ShippingCostMonitoringFilters;
  loading: boolean;
  onChange: (filters: ShippingCostMonitoringFilters) => void;
}

export function ShippingCostMonitoringFiltersBar({
  filters,
  loading,
  onChange,
}: ShippingCostMonitoringFiltersProps) {
  const activePeriod = DATE_PERIODS.find((period) => {
    const range = getDashboardPresetRange(period);
    return (
      range.dateFrom === filters.dateFrom && range.dateTo === filters.dateTo
    );
  });
  function update(next: Partial<ShippingCostMonitoringFilters>) {
    onChange({ ...filters, ...next, page: 1 });
  }
  return (
    <GlobalFilterBar
      companyId={filters.companyId}
      marketplace={filters.marketplace}
      marketplaceAccountId={filters.marketplaceAccountId}
      onScopeChange={(marketplaceAccountId, marketplace, companyId) =>
        update({ companyId, marketplace, marketplaceAccountId })
      }
      scopeAllowedMarketplaces={getAvailableMarketplacesForFeature(
        "shippingCostMonitoring",
      )}
      period={activePeriod ?? "30d"}
      dateFrom={activePeriod ? undefined : filters.dateFrom}
      dateTo={activePeriod ? undefined : filters.dateTo}
      onPeriodChange={(period) => update(getDashboardPresetRange(period))}
      onCustomRangeApply={(dateFrom, dateTo) => update({ dateFrom, dateTo })}
      maxRangeDays={180}
      isPending={loading}
    />
  );
}

export function ShippingCostEventFilters({
  filters,
  onChange,
}: Omit<ShippingCostMonitoringFiltersProps, "loading">) {
  const [search, setSearch] = useState(filters.search ?? "");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
    setSearch(filters.search ?? "");
  }, [filters]);
  useEffect(
    () => () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    },
    [],
  );

  function update(next: Partial<ShippingCostMonitoringFilters>) {
    onChange({ ...filtersRef.current, ...next, page: 1 });
  }
  function updateSearch(value: string) {
    setSearch(value);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(
      () => update({ search: value.trim() || undefined }),
      350,
    );
  }
  const hasFilters = Boolean(
    filters.systemStatus ||
    filters.direction ||
    filters.reviewStatus ||
    filters.search ||
    search,
  );

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1 space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">
          Detecção OrbMetrics
        </p>
        <DashboardFilterSelect
          aria-label="Detecção OrbMetrics"
          value={filters.systemStatus ?? ""}
          options={SYSTEM_STATUS_OPTIONS}
          onChange={(value) =>
            update({
              systemStatus: (value as ShippingCostSystemStatus) || undefined,
            })
          }
          className="w-full"
          triggerClassName="min-h-11"
        />
      </div>
      <div className="min-w-44 flex-1 space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">
          Variação do frete
        </p>
        <DashboardFilterSelect
          aria-label="Variação do frete"
          value={filters.direction ?? ""}
          options={DIRECTION_OPTIONS}
          onChange={(value) =>
            update({ direction: (value as ShippingCostDirection) || undefined })
          }
          className="w-full"
          triggerClassName="min-h-11"
        />
      </div>
      <div className="min-w-40 flex-1 space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Sua revisão</p>
        <DashboardFilterSelect
          aria-label="Sua revisão"
          value={filters.reviewStatus ?? ""}
          options={REVIEW_STATUS_OPTIONS}
          onChange={(value) =>
            update({
              reviewStatus: (value as ShippingCostReviewStatus) || undefined,
            })
          }
          className="w-full"
          triggerClassName="min-h-11"
        />
      </div>
      <div className="min-w-0 basis-full space-y-1.5 sm:min-w-56 sm:flex-[2] sm:basis-56">
        <label
          htmlFor="freight-event-search"
          className="block text-xs font-medium text-muted-foreground"
        >
          Buscar anúncio ou pedido
        </label>
        <Input
          id="freight-event-search"
          value={search}
          onChange={(event) => updateSearch(event.target.value)}
          placeholder="Título, SKU, anúncio ou pedido"
          className="min-h-11 text-base sm:text-sm"
        />
      </div>
      {hasFilters ? (
        <Button
          variant="ghost"
          className="min-h-11 px-3"
          onClick={() => {
            if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
            setSearch("");
            update({
              systemStatus: undefined,
              direction: undefined,
              reviewStatus: undefined,
              search: undefined,
            });
          }}
        >
          <X className="size-4" aria-hidden="true" />
          Limpar filtros
        </Button>
      ) : null}
    </div>
  );
}
