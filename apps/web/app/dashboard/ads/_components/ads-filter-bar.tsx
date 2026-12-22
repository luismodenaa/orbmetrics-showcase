"use client";

import {
  getAdsMaxDate,
  getAdsPresetRange,
  normalizePersistedAdsPeriod,
} from "@/lib/ads-date-range";
import { getAvailableMarketplacesForFeature } from "@/lib/marketplace-product-availability";
import type { DashboardDatePresetOption } from "../../_components/dashboard-date-filter";
import { DataFreshness } from "../../_components/data-freshness";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { useAdsFilters } from "../_hooks/use-ads-filters";

const ADS_DATE_PRESETS: DashboardDatePresetOption[] = [
  { key: "yesterday", label: "Ontem", value: "1d" },
  { key: "7d", label: "7 dias", value: "7d" },
  { key: "14d", label: "14 dias", value: "14d" },
  { key: "30d", label: "30 dias", value: "30d" },
];

const ADS_MARKETPLACES = getAvailableMarketplacesForFeature("productAds");

function formatAdsDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export function AdsFilterBar({
  scopeMode = "all",
}: {
  scopeMode?: "all" | "none";
}) {
  const {
    period,
    dateFrom,
    dateTo,
    isCustom,
    isPending,
    setPeriod,
    setCustomRange,
    marketplace,
    companyId,
    marketplaceAccountId,
    setScope,
  } = useAdsFilters({ persistDateSelection: true });

  return (
    <GlobalFilterBar
      companyId={companyId}
      marketplace={marketplace}
      marketplaceAccountId={marketplaceAccountId}
      onScopeChange={setScope}
      scopeMode={scopeMode}
      scopeAllowedMarketplaces={ADS_MARKETPLACES}
      period={period}
      dateFrom={isCustom ? dateFrom : undefined}
      dateTo={isCustom ? dateTo : undefined}
      onPeriodChange={setPeriod}
      onCustomRangeApply={setCustomRange}
      isPending={isPending}
      datePresets={ADS_DATE_PRESETS}
      maxDate={getAdsMaxDate()}
      maxRangeDays={90}
      resetPeriod="1d"
      getPresetRange={getAdsPresetRange}
      normalizePersistedPeriod={normalizePersistedAdsPeriod}
      trailing={
        <DataFreshness
          label={`Dados consolidados até ${formatAdsDate(getAdsMaxDate())}.`}
          detail="O marketplace processa Publicidade em D-1."
        />
      }
    />
  );
}
