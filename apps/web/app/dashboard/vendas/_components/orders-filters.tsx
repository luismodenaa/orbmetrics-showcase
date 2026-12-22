"use client";

import { useState, useRef, useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { addDaysLocal, formatDateOnlyLocal } from "@/lib/date.utils";
import { dashboardFilterSecondaryButtonClassName } from "@/lib/dashboard-filter-controls";
import { DashboardFilterSelect } from "../../_components/dashboard-filter-select";
import {
  DashboardFilterSearchInput,
  FILTER_SEARCH_PLACEHOLDERS,
} from "../../_components/dashboard-filter-search-input";
import type { OrderFilters } from "@/lib/types/orders";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import type { DashboardPeriod } from "@/lib/types/dashboard";

const STATUS_OPTIONS = [
  { value: "", label: "Todos os status" },
  { value: "confirmed", label: "Confirmado" },
  { value: "cancelled", label: "Cancelado" },
  { value: "refunded", label: "Reembolsado" },
];

const DATE_PRESETS = [
  { key: "today", label: "Hoje" },
  { key: "yesterday", label: "Ontem" },
  { key: "7d", label: "7 dias" },
  { key: "14d", label: "14 dias" },
  { key: "30d", label: "30 dias" },
] as const;

type DatePresetKey = (typeof DATE_PRESETS)[number]["key"];

interface Props {
  filters: OrderFilters;
  onChange: (filters: OrderFilters) => void;
  loading?: boolean;
}

function getPresetRange(key: DatePresetKey): {
  dateFrom: string;
  dateTo: string;
} {
  if (key === "yesterday") {
    const s = formatDateOnlyLocal(addDaysLocal(new Date(), -1));
    return { dateFrom: s, dateTo: s };
  }
  const days = key === "today" ? 1 : key === "7d" ? 7 : key === "14d" ? 14 : 30;
  const today = new Date();
  const from = addDaysLocal(today, -(days - 1));
  return {
    dateFrom: formatDateOnlyLocal(from),
    dateTo: formatDateOnlyLocal(today),
  };
}

function getActivePreset(
  filters: OrderFilters,
): DatePresetKey | "custom" | null {
  if (!filters.dateFrom || !filters.dateTo) return null;
  for (const preset of DATE_PRESETS) {
    const range = getPresetRange(preset.key);
    if (
      filters.dateFrom === range.dateFrom &&
      filters.dateTo === range.dateTo
    ) {
      return preset.key;
    }
  }
  return "custom";
}

export function OrdersFilters({ filters, onChange, loading = false }: Props) {
  const [search, setSearch] = useState(filters.search ?? "");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  const activePreset = getActivePreset(filters);
  const isCustom = activePreset === "custom";
  const activePeriod: DashboardPeriod =
    activePreset === "today" ||
    activePreset === "custom" ||
    activePreset === null
      ? "1d"
      : activePreset;

  function handleSearchChange(value: string) {
    setSearch(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      onChange({ ...filters, search: value || undefined, page: 1 });
    }, 350);
  }

  function clearSearch() {
    setSearch("");
    onChange({ ...filters, search: undefined, page: 1 });
  }

  function handleSelect(key: keyof OrderFilters, value: string) {
    onChange({ ...filters, [key]: value || undefined, page: 1 });
  }

  function clearSpecificFilters() {
    setSearch("");
    onChange({
      ...filters,
      status: undefined,
      missingCost: undefined,
      search: undefined,
      page: 1,
    });
  }

  const hasActiveFilter = filters.status || filters.missingCost || search;

  return (
    <div className="flex flex-col gap-3 transition-opacity duration-150">
      <GlobalFilterBar
        companyId={filters.companyId}
        marketplace={filters.marketplace}
        marketplaceAccountId={filters.marketplaceAccountId}
        onScopeChange={(marketplaceAccountId, marketplace, companyId) =>
          onChange({
            ...filters,
            companyId,
            marketplace,
            marketplaceAccountId,
            page: 1,
          })
        }
        period={activePeriod}
        dateFrom={isCustom ? filters.dateFrom : undefined}
        dateTo={isCustom ? filters.dateTo : undefined}
        onPeriodChange={(period) => {
          const presetKey: DatePresetKey = period === "1d" ? "today" : period;
          onChange({ ...filters, ...getPresetRange(presetKey), page: 1 });
        }}
        onCustomRangeApply={(dateFrom, dateTo) =>
          onChange({ ...filters, dateFrom, dateTo, page: 1 })
        }
        maxRangeDays={180}
        isPending={loading}
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <DashboardFilterSelect
          aria-label="Status do pedido"
          value={filters.status ?? ""}
          onChange={(v) => handleSelect("status", v)}
          options={STATUS_OPTIONS}
          className="min-w-[148px] shrink-0"
        />

        <button
          type="button"
          aria-pressed={filters.missingCost === true}
          onClick={() =>
            onChange({ ...filters, missingCost: !filters.missingCost, page: 1 })
          }
          className={cn(
            dashboardFilterSecondaryButtonClassName,
            filters.missingCost && "border-warning/35 bg-warning/10 text-warning",
          )}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${filters.missingCost ? "bg-amber-500" : "bg-muted-foreground/40"}`}
          />
          Pedidos sem custo
        </button>

        <DashboardFilterSearchInput
          value={search}
          placeholder={FILTER_SEARCH_PLACEHOLDERS.orderCatalog}
          onChange={handleSearchChange}
          onClear={clearSearch}
        />

        {hasActiveFilter && (
          <button
            type="button"
            onClick={clearSpecificFilters}
            className={dashboardFilterSecondaryButtonClassName}
          >
            <X className="w-3.5 h-3.5" />
            Limpar filtros
          </button>
        )}
      </div>
    </div>
  );
}
