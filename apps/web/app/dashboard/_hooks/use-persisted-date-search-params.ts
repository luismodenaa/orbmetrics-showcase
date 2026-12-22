"use client";

import { useEffect } from "react";
import {
  applyLastDateFilterToParams,
  hasExplicitDateFilter,
  persistLastDateFilter,
  readLastDateFilter,
} from "@/lib/last-date-filter";
import type { DashboardPeriod } from "@/lib/types/dashboard";

interface SearchParamsLike {
  toString(): string;
}

interface UsePersistedDateSearchParamsOptions {
  enabled?: boolean;
  searchParams: SearchParamsLike;
  period: DashboardPeriod;
  dateFrom?: string;
  dateTo?: string;
  replaceSearchParams: (params: URLSearchParams) => void;
  normalizePersistedPeriod?: (
    period: DashboardPeriod,
  ) => DashboardPeriod;
  validateCustomRange?: (
    dateFrom: string | undefined,
    dateTo: string | undefined,
  ) => boolean;
  invalidFallbackPeriod?: DashboardPeriod;
}

export function usePersistedDateSearchParams({
  enabled = true,
  searchParams,
  period,
  dateFrom,
  dateTo,
  replaceSearchParams,
  normalizePersistedPeriod,
  validateCustomRange,
  invalidFallbackPeriod = "1d",
}: UsePersistedDateSearchParamsOptions) {
  useEffect(() => {
    if (!enabled) return;

    const currentParams = new URLSearchParams(searchParams.toString());
    if (hasExplicitDateFilter(currentParams)) {
      if (
        dateFrom &&
        dateTo &&
        validateCustomRange &&
        !validateCustomRange(dateFrom, dateTo)
      ) {
        currentParams.delete("dateFrom");
        currentParams.delete("dateTo");
        currentParams.set("period", invalidFallbackPeriod);
        persistLastDateFilter({
          period:
            normalizePersistedPeriod?.(invalidFallbackPeriod) ??
            invalidFallbackPeriod,
        });
        replaceSearchParams(currentParams);
      }
      return;
    }

    const stored = readLastDateFilter();
    if (!stored) return;

    if (
      stored.type === "custom" &&
      validateCustomRange &&
      !validateCustomRange(stored.dateFrom, stored.dateTo)
    ) {
      currentParams.delete("dateFrom");
      currentParams.delete("dateTo");
      currentParams.set("period", invalidFallbackPeriod);
      persistLastDateFilter({
        period:
          normalizePersistedPeriod?.(invalidFallbackPeriod) ??
          invalidFallbackPeriod,
      });
      replaceSearchParams(currentParams);
      return;
    }

    replaceSearchParams(applyLastDateFilterToParams(currentParams, stored));
  }, [
    dateFrom,
    dateTo,
    enabled,
    invalidFallbackPeriod,
    normalizePersistedPeriod,
    replaceSearchParams,
    searchParams,
    validateCustomRange,
  ]);

  useEffect(() => {
    if (!enabled) return;

    const currentParams = new URLSearchParams(searchParams.toString());
    if (!hasExplicitDateFilter(currentParams)) return;
    if (
      dateFrom &&
      dateTo &&
      validateCustomRange &&
      !validateCustomRange(dateFrom, dateTo)
    ) {
      return;
    }

    persistLastDateFilter({
      period: normalizePersistedPeriod?.(period) ?? period,
      dateFrom,
      dateTo,
    });
  }, [
    dateFrom,
    dateTo,
    enabled,
    normalizePersistedPeriod,
    period,
    searchParams,
    validateCustomRange,
  ]);
}
