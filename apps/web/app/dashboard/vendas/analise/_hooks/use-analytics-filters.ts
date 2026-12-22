"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition } from "react";
import { normalizePage } from "@/lib/pagination";
import { usePersistedDateSearchParams } from "../../../_hooks/use-persisted-date-search-params";

const VALID_PERIODS = ["1d", "yesterday", "7d", "14d", "30d"] as const;
export type AnalyticsPeriod = (typeof VALID_PERIODS)[number];

interface UseAnalyticsFiltersOptions {
  persistDateSelection?: boolean;
}

export function useAnalyticsFilters({
  persistDateSelection = false,
}: UseAnalyticsFiltersOptions = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const rawPeriod = searchParams.get("period") as AnalyticsPeriod | null;
  const period: AnalyticsPeriod =
    rawPeriod && (VALID_PERIODS as readonly string[]).includes(rawPeriod)
      ? rawPeriod
      : "1d";

  const dateFrom = searchParams.get("dateFrom") ?? undefined;
  const dateTo = searchParams.get("dateTo") ?? undefined;
  const isCustom = !!(dateFrom && dateTo);

  const marketplace = searchParams.get("marketplace") ?? undefined;
  const companyId = searchParams.get("companyId") ?? undefined;
  const marketplaceAccountId = searchParams.get("marketplaceAccountId") ?? undefined;
  const sku = searchParams.get("sku") ?? undefined;
  const tag = searchParams.get("tag") ?? undefined;
  const page = normalizePage(searchParams.get("page"));

  const pushParams = useCallback(
    (params: URLSearchParams) => {
      params.delete("tab");
      startTransition(() => router.push(`${pathname}?${params.toString()}`));
    },
    [pathname, router, startTransition],
  );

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
  });

  const setPeriod = useCallback(
    (newPeriod: AnalyticsPeriod) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("period", newPeriod);
      params.delete("dateFrom");
      params.delete("dateTo");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setCustomRange = useCallback(
    (from: string, to: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("dateFrom", from);
      params.set("dateTo", to);
      params.delete("period");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setMarketplace = useCallback(
    (mp: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (mp) params.set("marketplace", mp);
      else params.delete("marketplace");
      params.delete("marketplaceAccountId");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setMarketplaceAccountId = useCallback(
    (value: string | undefined) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set("marketplaceAccountId", value);
      else params.delete("marketplaceAccountId");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setScope = useCallback(
    (
      value: string | undefined,
      marketplaceValue?: string,
      companyValue?: string,
    ) => {
      const params = new URLSearchParams(searchParams.toString());
      if (companyValue) params.set("companyId", companyValue);
      else params.delete("companyId");
      if (marketplaceValue) params.set("marketplace", marketplaceValue);
      else params.delete("marketplace");

      if (value) params.set("marketplaceAccountId", value);
      else params.delete("marketplaceAccountId");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setSku = useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set("sku", value);
      else params.delete("sku");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setTag = useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set("tag", value);
      else params.delete("tag");
      params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  const setPage = useCallback(
    (p: number) => {
      const params = new URLSearchParams(searchParams.toString());
      if (p > 1) params.set("page", String(p));
      else params.delete("page");
      pushParams(params);
    },
    [searchParams, pushParams],
  );

  return {
    period,
    dateFrom,
    dateTo,
    isCustom,
    marketplace,
    companyId,
    marketplaceAccountId,
    sku,
    tag,
    page,
    isPending,
    setPeriod,
    setCustomRange,
    setMarketplace,
    setMarketplaceAccountId,
    setScope,
    setSku,
    setTag,
    setPage,
  };
}
