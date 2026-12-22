import {
  isDashboardPeriod,
  isValidAdsCustomRange,
  resolveAdsDateRange,
} from "@/lib/ads-date-range";

export function readSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

export function readErrorStatus(error: unknown): number | null {
  return typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : null;
}

export function buildAdsQueryParams(
  params: Record<string, string | string[] | undefined>,
): {
  period: string;
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  resolvedRange: ReturnType<typeof resolveAdsDateRange>;
  queryParams: Record<string, string>;
} {
  const rawPeriod = readSearchParam(params, "period");
  const period = isDashboardPeriod(rawPeriod) ? rawPeriod : "1d";
  const marketplace = readSearchParam(params, "marketplace");
  const companyId = readSearchParam(params, "companyId");
  const dateFrom = readSearchParam(params, "dateFrom");
  const dateTo = readSearchParam(params, "dateTo");
  const marketplaceAccountId = readSearchParam(params, "marketplaceAccountId");
  const useCustomRange = isValidAdsCustomRange(dateFrom, dateTo);
  const resolvedRange = useCustomRange
    ? resolveAdsDateRange(period, dateFrom, dateTo)
    : resolveAdsDateRange(period);

  const queryParams: Record<string, string> = {};
  if (companyId) queryParams.companyId = companyId;
  if (marketplace) queryParams.marketplace = marketplace;
  if (marketplaceAccountId) {
    queryParams.marketplaceAccountId = marketplaceAccountId;
  }
  if (useCustomRange && resolvedRange) {
    queryParams.dateFrom = resolvedRange.dateFrom;
    queryParams.dateTo = resolvedRange.dateTo;
  } else {
    queryParams.period = period;
  }

  return {
    period,
    companyId,
    marketplace,
    marketplaceAccountId,
    resolvedRange,
    queryParams,
  };
}
