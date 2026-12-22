"use client";

import { useState, useRef } from "react";
import { ListFiltersRow } from "../../../_components/list-filters-row";
import { FILTER_SEARCH_PLACEHOLDERS } from "../../../_components/dashboard-filter-search-input";
import { ALL_TAGS } from "./item-tag-badge";
import { useAnalyticsFilters } from "../_hooks/use-analytics-filters";
import { GlobalFilterBar } from "../../../_components/global-filter-bar";
import { FilterToolbar } from "../../../_components/filter-toolbar";

interface SalesAnalysisFiltersProps {
  /** Linha extra de filtros (marketplace, tag, SKU) — só na Visão Geral. */
  showItemFilters?: boolean;
}

export function SalesAnalysisFilters({
  showItemFilters = true,
}: SalesAnalysisFiltersProps) {
  const {
    period,
    dateFrom,
    dateTo,
    isCustom,
    marketplace,
    companyId,
    marketplaceAccountId,
    sku,
    tag,
    isPending,
    setPeriod,
    setCustomRange,
    setScope,
    setSku,
    setTag,
  } = useAnalyticsFilters({ persistDateSelection: true });

  const [skuValue, setSkuValue] = useState(sku ?? "");
  const skuTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleSkuChange(value: string) {
    setSkuValue(value);
    if (skuTimer.current) clearTimeout(skuTimer.current);
    skuTimer.current = setTimeout(() => setSku(value), 350);
  }

  function clearSku() {
    setSkuValue("");
    setSku("");
  }

  function clearAllFilters() {
    setSkuValue("");
    setTag("");
    setSku("");
  }

  const hasActiveFilter = !!(skuValue || tag);

  return (
    <div className="flex flex-col gap-3">
      <GlobalFilterBar
        companyId={companyId}
        marketplace={marketplace}
        marketplaceAccountId={marketplaceAccountId}
        onScopeChange={setScope}
        period={period}
        dateFrom={isCustom ? dateFrom : undefined}
        dateTo={isCustom ? dateTo : undefined}
        onPeriodChange={setPeriod}
        onCustomRangeApply={setCustomRange}
        isPending={isPending}
      />

      {showItemFilters ? (
        <FilterToolbar ariaLabel="Filtros dos produtos vendidos">
          <ListFiltersRow
            selects={[
              {
                ariaLabel: "Classificação",
                value: tag ?? "",
                onChange: setTag,
                options: [
                  { value: "", label: "Todas as classificações" },
                  ...ALL_TAGS.map((tagOption) => ({
                    value: tagOption.value,
                    label: tagOption.label,
                  })),
                ],
              },
            ]}
            search={{
              value: skuValue,
              placeholder: FILTER_SEARCH_PLACEHOLDERS.itemCatalog,
              onChange: handleSkuChange,
              onClear: clearSku,
            }}
            showClearAll={hasActiveFilter}
            onClearAll={clearAllFilters}
          />
        </FilterToolbar>
      ) : null}
    </div>
  );
}
