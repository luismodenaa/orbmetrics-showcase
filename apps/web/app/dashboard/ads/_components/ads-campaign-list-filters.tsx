"use client";

import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { dashboardFilterSecondaryButtonClassName } from "@/lib/dashboard-filter-controls";
import { useAdsFilters } from "../_hooks/use-ads-filters";
import { DashboardFilterSelect } from "../../_components/dashboard-filter-select";
import {
  DashboardFilterSearchInput,
  FILTER_SEARCH_PLACEHOLDERS,
} from "../../_components/dashboard-filter-search-input";
import { InlineUpdateStatus } from "../../_components/async-status";

interface AdsCampaignListFiltersProps {
  search: string;
  onSearchChange: (value: string) => void;
  onSearchClear: () => void;
}

export function AdsCampaignListFilters({
  search,
  onSearchChange,
  onSearchClear,
}: AdsCampaignListFiltersProps) {
  const { status, bucket, sort, setStrategicFilter, isPending } = useAdsFilters();
  const filterCount = Number(status !== "all") + Number(bucket !== "all");

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3",
          isPending && "pointer-events-none opacity-60",
        )}
      >
        <DashboardFilterSearchInput
        value={search}
        placeholder={FILTER_SEARCH_PLACEHOLDERS.campaign}
        ariaLabel="Buscar campanha por nome"
        onChange={onSearchChange}
        onClear={onSearchClear}
        className="relative min-w-0 flex-1 sm:max-w-xs"
      />

        <div className="flex flex-wrap items-center justify-end gap-2">
        <DashboardFilterSelect
          aria-label="Ordenação de campanhas"
          value={sort}
          onChange={(value) => setStrategicFilter("sort", value)}
          options={[
            { value: "orb", label: "Prioridade ORB" },
            { value: "worst", label: "Pior desempenho" },
            { value: "best", label: "Melhor desempenho" },
            { value: "spend", label: "Investimento" },
          ]}
          menuAlign="right"
        />
        <details className="relative">
          <summary className={cn(dashboardFilterSecondaryButtonClassName, "min-h-11 list-none")}>
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Filtros{filterCount > 0 ? ` (${filterCount})` : ""}
          </summary>
          <div className="mt-2 grid w-full gap-3 rounded-xl border border-border bg-card p-3 shadow-lg sm:absolute sm:right-0 sm:z-40 sm:w-72">
            <DashboardFilterSelect
              aria-label="Status das campanhas"
              value={status}
              onChange={(value) => setStrategicFilter("status", value)}
              options={[
                { value: "all", label: "Todos os status" },
                { value: "active", label: "Em operação" },
                { value: "paused", label: "Pausadas" },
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
                { value: "ready_to_scale", label: "Prontas para escalar" },
                { value: "subinvested", label: "Subinvestidas" },
                { value: "no_goal", label: "Sem meta" },
              ]}
              className="block w-full"
              triggerClassName="w-full"
            />
          </div>
        </details>
        </div>
      </div>
      <InlineUpdateStatus visible={isPending} label="Atualizando campanhas…" />
    </div>
  );
}
