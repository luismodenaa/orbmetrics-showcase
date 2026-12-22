"use client";

import { useState, useRef, useEffect } from "react";
import { X, ChevronDown, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dashboardFilterTriggerClassName } from "@/lib/dashboard-filter-controls";
import type { ProductFilters, ProductListingStatusFilter } from "@/lib/types/products";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { DashboardFilterSelect } from "../../_components/dashboard-filter-select";
import {
  DashboardFilterSearchInput,
  FILTER_SEARCH_PLACEHOLDERS,
} from "../../_components/dashboard-filter-search-input";
import { CsvActions } from "./csv-actions";
import { FilterToolbar } from "../../_components/filter-toolbar";

interface Props {
  filters: ProductFilters;
  onChange: (filters: ProductFilters) => void;
  onImportDone: () => void;
  canWrite: boolean;
}

const LISTING_OPTIONS: { value: ProductListingStatusFilter; label: string }[] = [
  { value: "active", label: "Ativos" },
  { value: "paused", label: "Pausados" },
  { value: "all", label: "Todos" },
];

export function ProductsFilters({
  filters,
  onChange,
  onImportDone,
  canWrite,
}: Props) {
  const [search, setSearch] = useState(filters.search ?? "");
  const [costOpen, setCostOpen] = useState(false);
  const [minCost, setMinCost] = useState(filters.minCost ?? "");
  const [maxCost, setMaxCost] = useState(filters.maxCost ?? "");

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const costRef = useRef<HTMLDivElement>(null);

  const listingValue: ProductListingStatusFilter = filters.listingStatus ?? "active";

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  useEffect(() => {
    setSearch(filters.search ?? "");
  }, [filters.search]);

  useEffect(() => {
    setMinCost(filters.minCost ?? "");
  }, [filters.minCost]);

  useEffect(() => {
    setMaxCost(filters.maxCost ?? "");
  }, [filters.maxCost]);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (costRef.current && !costRef.current.contains(e.target as Node)) {
        setCostOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  function handleSearchChange(value: string) {
    setSearch(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      onChange({ ...filters, search: value || undefined });
    }, 350);
  }

  function clearSearch() {
    setSearch("");
    onChange({ ...filters, search: undefined });
  }

  function applyCostFilter() {
    onChange({
      ...filters,
      minCost: minCost || undefined,
      maxCost: maxCost || undefined,
      noCost: undefined,
    });
    setCostOpen(false);
  }

  function clearCostFilter() {
    setMinCost("");
    setMaxCost("");
    onChange({ ...filters, minCost: undefined, maxCost: undefined, noCost: undefined });
    setCostOpen(false);
  }

  function clearAll() {
    setSearch("");
    setMinCost("");
    setMaxCost("");
    onChange({ listingStatus: "active" });
  }

  const hasCostRangeFilter = !!(filters.minCost || filters.maxCost);

  const costLabel =
    filters.minCost && filters.maxCost
      ? `R$ ${filters.minCost} – ${filters.maxCost}`
      : filters.minCost
        ? `≥ R$ ${filters.minCost}`
        : filters.maxCost
          ? `≤ R$ ${filters.maxCost}`
          : "Faixa de custo";

  const hasNonDefaultListing = listingValue !== "active";

  /** "Limpar" não aparece só por causa de Sem custos — o próprio botão desliga o filtro. */
  const showClearFilters =
    !!search ||
    hasCostRangeFilter ||
    !!filters.marketplace ||
    !!filters.companyId ||
    !!filters.marketplaceAccountId ||
    hasNonDefaultListing;

  function toggleNoCost(checked: boolean) {
    if (checked) {
      setMinCost("");
      setMaxCost("");
      onChange({
        ...filters,
        noCost: true,
        minCost: undefined,
        maxCost: undefined,
      });
    } else {
      onChange({ ...filters, noCost: undefined });
    }
  }

  return (
    <div className="space-y-2">
      <GlobalFilterBar
        companyId={filters.companyId}
        marketplace={filters.marketplace}
        marketplaceAccountId={filters.marketplaceAccountId}
        onScopeChange={(marketplaceAccountId, marketplace, companyId) =>
          onChange({ ...filters, marketplaceAccountId, marketplace, companyId })
        }
        showDateFilter={false}
      />

      <FilterToolbar className="space-y-3" ariaLabel="Filtros e ações do catálogo">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <DashboardFilterSelect
          aria-label="Situação do anúncio na vitrine"
          value={listingValue}
          options={LISTING_OPTIONS}
          className="min-w-[118px] shrink-0"
          onChange={(value) =>
            onChange({
              ...filters,
              listingStatus: value as ProductListingStatusFilter,
            })
          }
        />

        <DashboardFilterSearchInput
          value={search}
          placeholder={FILTER_SEARCH_PLACEHOLDERS.itemCatalog}
          onChange={handleSearchChange}
          onClear={clearSearch}
          className="relative min-w-[12rem] flex-1 basis-[14rem] max-w-md"
          inputClassName="w-full"
        />
      </div>

      <div className="flex flex-col gap-3 border-t border-border/60 pt-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={filters.noCost ? "default" : "outline"}
            size="sm"
            className="h-[30px] shrink-0 rounded-full px-3 text-xs font-medium"
            aria-pressed={!!filters.noCost}
            onClick={() => toggleNoCost(!filters.noCost)}
          >
            Sem custos
          </Button>

          <div className="relative" ref={costRef}>
            <button
              type="button"
              onClick={() => setCostOpen((v) => !v)}
              className={dashboardFilterTriggerClassName(
                !!(filters.minCost || filters.maxCost) && !filters.noCost,
              )}
            >
              <DollarSign className="h-3.5 w-3.5" />
              {costLabel}
              {filters.minCost || filters.maxCost ? (
                <X
                  className="ml-0.5 h-3 w-3 opacity-70 hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    clearCostFilter();
                  }}
                />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>

            {costOpen && (
              <div
                className="absolute left-full top-0 z-[100] ml-2 w-72 rounded-xl border border-border bg-card p-4 shadow-lg max-sm:left-auto max-sm:right-0 max-sm:top-full max-sm:mt-2 max-sm:ml-0"
                role="dialog"
                aria-label="Faixa de custo"
              >
                <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Faixa de custo (R$)
                </p>

                <div className="mb-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">Mínimo</label>
                    <input
                      type="number"
                      placeholder="Ex: 10"
                      min={0}
                      value={minCost}
                      onChange={(e) => setMinCost(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">Máximo</label>
                    <input
                      type="number"
                      placeholder="Ex: 500"
                      min={0}
                      value={maxCost}
                      onChange={(e) => setMaxCost(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                </div>

                <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
                  Para listar só quem ainda não tem custo, use o botão{" "}
                  <strong className="text-foreground">Sem custos</strong> à esquerda.
                </p>

                <button
                  type="button"
                  onClick={applyCostFilter}
                  className="w-full cursor-pointer rounded-md bg-primary py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Aplicar faixa
                </button>
              </div>
            )}
          </div>

          {showClearFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="flex cursor-pointer items-center gap-1 rounded-lg border border-transparent bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="h-3 w-3" />
              Limpar
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-start gap-2 sm:justify-end">
          <CsvActions
            filters={filters}
            onImportDone={onImportDone}
            canImport={canWrite}
          />
        </div>
      </div>
      </FilterToolbar>
    </div>
  );
}
