"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dashboardFilterSecondaryButtonClassName } from "@/lib/dashboard-filter-controls";
import { DashboardFilterSelect } from "./dashboard-filter-select";
import { DashboardFilterSearchInput } from "./dashboard-filter-search-input";

export interface ListFilterOption {
  value: string;
  label: string;
}

export interface ListFilterSelectConfig {
  value: string;
  onChange: (value: string) => void;
  options: ListFilterOption[];
  ariaLabel?: string;
}

interface ListFiltersRowProps {
  selects?: ListFilterSelectConfig[];
  search?: {
    value: string;
    placeholder: string;
    onChange: (value: string) => void;
    onClear: () => void;
  };
  showClearAll?: boolean;
  onClearAll?: () => void;
  className?: string;
}

export function ListFiltersRow({
  selects = [],
  search,
  showClearAll = false,
  onClearAll,
  className,
}: ListFiltersRowProps) {
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-row flex-wrap items-center gap-2",
        className,
      )}
    >
      {selects.map((select, index) => (
        <DashboardFilterSelect
          key={`${index}-${select.options.map((o) => o.value).join("|")}`}
          aria-label={select.ariaLabel ?? "Filtro"}
          value={select.value}
          onChange={select.onChange}
          options={select.options}
          className="min-w-0 max-w-full sm:min-w-38 sm:shrink-0"
        />
      ))}

      {search ? (
        <DashboardFilterSearchInput
          value={search.value}
          placeholder={search.placeholder}
          onChange={search.onChange}
          onClear={search.onClear}
        />
      ) : null}

      {showClearAll && onClearAll ? (
        <button
          onClick={onClearAll}
          className={dashboardFilterSecondaryButtonClassName}
        >
          <X className="h-3.5 w-3.5" />
          Limpar filtros
        </button>
      ) : null}
    </div>
  );
}
