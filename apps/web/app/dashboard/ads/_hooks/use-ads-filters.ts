"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition } from "react";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import {
  isValidAdsCustomRange,
  normalizePersistedAdsPeriod,
} from "@/lib/ads-date-range";
import { usePersistedDateSearchParams } from "../../_hooks/use-persisted-date-search-params";

const VALID_PERIODS: DashboardPeriod[] = ["1d", "7d", "14d", "30d"];

interface UseAdsFiltersOptions {
  persistDateSelection?: boolean;
}

export function useAdsFilters({
  persistDateSelection = false,
}: UseAdsFiltersOptions = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const rawPeriod = searchParams.get("period") as DashboardPeriod | null;
  const period: DashboardPeriod =
    rawPeriod && VALID_PERIODS.includes(rawPeriod) ? rawPeriod : "1d";

  const dateFrom = searchParams.get("dateFrom") ?? undefined;
  const dateTo = searchParams.get("dateTo") ?? undefined;
  const isCustom = !!(dateFrom && dateTo);

  const marketplace = searchParams.get("marketplace") ?? undefined;
  const companyId = searchParams.get("companyId") ?? undefined;
  const marketplaceAccountId =
    searchParams.get("marketplaceAccountId") ?? undefined;
  const status = searchParams.get("status") ?? "all";
  const bucket = searchParams.get("bucket") ?? "all";
  const sort = searchParams.get("sort") ?? "orb";

  const replaceSearchParams = useCallback(
    (params: URLSearchParams) => {
      startTransition(() => router.replace(`${pathname}?${params.toString()}`));
    },
    [pathname, router, startTransition],
  );

  usePersistedDateSearchParams({
    enabled: persistDateSelection,
    searchParams,
    period,
    dateFrom,
    dateTo,
    replaceSearchParams,
    normalizePersistedPeriod: normalizePersistedAdsPeriod,
    validateCustomRange: isValidAdsCustomRange,
    invalidFallbackPeriod: "1d",
  });

  const setPeriod = useCallback(
    (newPeriod: DashboardPeriod) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("period", newPeriod);
      params.delete("dateFrom");
      params.delete("dateTo");
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  const setCustomRange = useCallback(
    (from: string, to: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("dateFrom", from);
      params.set("dateTo", to);
      params.delete("period");
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  const setMarketplaceAccountId = useCallback(
    (id: string | undefined) => {
      const params = new URLSearchParams(searchParams.toString());
      if (id) {
        params.set("marketplaceAccountId", id);
      } else {
        params.delete("marketplaceAccountId");
      }
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  const setMarketplace = useCallback(
    (nextMarketplace: string | undefined) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextMarketplace) {
        params.set("marketplace", nextMarketplace);
      } else {
        params.delete("marketplace");
      }
      params.delete("marketplaceAccountId");
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  const setScope = useCallback(
    (
      id: string | undefined,
      marketplaceValue?: string,
      companyValue?: string,
    ) => {
      const params = new URLSearchParams(searchParams.toString());
      if (companyValue) {
        params.set("companyId", companyValue);
      } else {
        params.delete("companyId");
      }
      if (marketplaceValue) {
        params.set("marketplace", marketplaceValue);
      } else {
        params.delete("marketplace");
      }

      if (id) {
        params.set("marketplaceAccountId", id);
      } else {
        params.delete("marketplaceAccountId");
      }
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  const setStrategicFilter = useCallback(
    (key: "status" | "bucket" | "sort", value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value && value !== "all" && !(key === "sort" && value === "orb")) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [router, pathname, searchParams, startTransition],
  );

  return {
    period,
    dateFrom,
    dateTo,
    isCustom,
    isPending,
    setPeriod,
    setCustomRange,
    marketplace,
    companyId,
    setMarketplace,
    marketplaceAccountId,
    setMarketplaceAccountId,
    setScope,
    status,
    bucket,
    sort,
    setStrategicFilter,
  };
}
