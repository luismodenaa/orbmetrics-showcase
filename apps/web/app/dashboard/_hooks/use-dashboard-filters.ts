"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition } from "react";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { setMarketplaceGroup } from "@/lib/posthog-client";
import { usePersistedDateSearchParams } from "./use-persisted-date-search-params";

const VALID_PERIODS: DashboardPeriod[] = ["1d", "yesterday", "7d", "14d", "30d"];

export function useDashboardFilters({ persistDateFilter = true }: { persistDateFilter?: boolean } = {}) {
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
  const marketplaceAccountId = searchParams.get("marketplaceAccountId") ?? undefined;

  const replaceSearchParams = useCallback((params: URLSearchParams) => {
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`);
    });
  }, [pathname, router, startTransition]);

  usePersistedDateSearchParams({
    enabled: persistDateFilter,
    searchParams,
    period,
    dateFrom,
    dateTo,
    replaceSearchParams,
  });

  const setPeriod = useCallback(
    (newPeriod: DashboardPeriod) => {
      capturePosthogEvent(POSTHOG_WEB_EVENTS.dashboardFilterChanged, {
        filter: "period",
        period: newPeriod,
        is_custom: false,
      });
      const params = new URLSearchParams(searchParams.toString());
      params.set("period", newPeriod);
      params.delete("dateFrom");
      params.delete("dateTo");
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [router, pathname, searchParams, startTransition],
  );

  const setCustomRange = useCallback(
    (from: string, to: string) => {
      capturePosthogEvent(POSTHOG_WEB_EVENTS.dashboardFilterChanged, {
        filter: "custom_range",
        date_from: from,
        date_to: to,
        is_custom: true,
      });
      const params = new URLSearchParams(searchParams.toString());
      params.set("dateFrom", from);
      params.set("dateTo", to);
      params.delete("period");
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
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
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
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
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [router, pathname, searchParams, startTransition],
  );

  const setScope = useCallback(
    (id: string | undefined, marketplaceValue?: string, companyValue?: string) => {
      if (id) {
        setMarketplaceGroup(id, { marketplace: marketplaceValue ?? null });
        capturePosthogEvent(POSTHOG_WEB_EVENTS.marketplaceAccountSwitched, {
          marketplace_account_id: id,
          marketplace: marketplaceValue,
        });
      }
      capturePosthogEvent(POSTHOG_WEB_EVENTS.dashboardFilterChanged, {
        filter: "scope",
        marketplace: marketplaceValue,
        marketplace_account_id: id,
        company_id: companyValue,
      });
      const params = new URLSearchParams(searchParams.toString());
      if (!persistDateFilter) {
        params.delete("period");
        params.delete("dateFrom");
        params.delete("dateTo");
      }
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
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [router, pathname, persistDateFilter, searchParams, startTransition],
  );

  return {
    period,
    setPeriod,
    dateFrom,
    dateTo,
    isCustom,
    setCustomRange,
    marketplace,
    companyId,
    setMarketplace,
    marketplaceAccountId,
    setMarketplaceAccountId,
    setScope,
    isPending,
  };
}
