"use client";

import type { AdsLiveCostResponse } from "@/lib/types/ads";
import { useDashboardFilters } from "../_hooks/use-dashboard-filters";
import { AdsLiveCostDrawer } from "./ads-live-cost-drawer";
import { GlobalFilterBar } from "./global-filter-bar";
import { PageHeader } from "./page-header";

interface DashboardHeaderProps {
  title?: string;
  description?: string;
  liveCost?: AdsLiveCostResponse | null;
  filterMode?: "standard" | "scope";
}

export function DashboardHeader({
  title = "Visão geral",
  description = "Resumo financeiro e operacional dos marketplaces selecionados.",
  liveCost = null,
  filterMode = "standard",
}: DashboardHeaderProps) {
  const {
    period,
    setPeriod,
    dateFrom,
    dateTo,
    isCustom,
    setCustomRange,
    marketplace,
    companyId,
    marketplaceAccountId,
    setScope,
    isPending,
  } = useDashboardFilters({ persistDateFilter: filterMode === "standard" });

  return (
    <div className="mb-6 space-y-5">
      <PageHeader title={title} description={description} />
      {filterMode === "scope" ? (
        <GlobalFilterBar
          companyId={companyId}
          marketplace={marketplace}
          marketplaceAccountId={marketplaceAccountId}
          onScopeChange={setScope}
          isPending={isPending}
          showDateFilter={false}
        />
      ) : (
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
          leading={
            <AdsLiveCostDrawer
              initialLiveCost={liveCost}
              companyId={companyId}
              marketplace={marketplace}
              marketplaceAccountId={marketplaceAccountId}
            />
          }
        />
      )}
    </div>
  );
}
