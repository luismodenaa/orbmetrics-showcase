import type {
  DashboardOverview,
  DashboardPeriod,
  SalesHeatmapResult,
  SalesByStateResult,
  RevenueForecastResult,
} from "@/lib/types/dashboard";

export const VALID_DASHBOARD_PERIODS: DashboardPeriod[] = [
  "1d",
  "yesterday",
  "7d",
  "14d",
  "30d",
];

export function resolveDashboardPeriod(value: string | undefined): DashboardPeriod {
  const period = value as DashboardPeriod | undefined;
  return period && VALID_DASHBOARD_PERIODS.includes(period) ? period : "1d";
}

function dashboardUrl(
  path: string,
  {
    period,
    dateFrom,
    dateTo,
    companyId,
    marketplace,
    marketplaceAccountId,
  }: {
    period?: DashboardPeriod;
    dateFrom?: string;
    dateTo?: string;
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): URL {
  const url = new URL(`${process.env.BACKEND_URL}${path}`);
  if (dateFrom && dateTo) {
    url.searchParams.set("dateFrom", dateFrom);
    url.searchParams.set("dateTo", dateTo);
  } else if (period) {
    url.searchParams.set("period", period);
  }
  if (companyId) url.searchParams.set("companyId", companyId);
  if (marketplace) url.searchParams.set("marketplace", marketplace);
  if (marketplaceAccountId) {
    url.searchParams.set("marketplaceAccountId", marketplaceAccountId);
  }
  return url;
}

async function dashboardRequest<T>(url: URL, token: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw Object.assign(new Error(`${url.pathname}: ${response.status}`), {
      status: response.status,
    });
  }
  return response.json() as Promise<T>;
}

export function fetchDashboardOverview(
  token: string,
  filters: {
    period: DashboardPeriod;
    dateFrom?: string;
    dateTo?: string;
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): Promise<DashboardOverview> {
  return dashboardRequest<DashboardOverview>(
    dashboardUrl("/dashboard/overview", filters),
    token,
  );
}

export function fetchDashboardSalesHeatmap(
  token: string,
  filters: {
    period: DashboardPeriod;
    dateFrom?: string;
    dateTo?: string;
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): Promise<SalesHeatmapResult> {
  return dashboardRequest<SalesHeatmapResult>(
    dashboardUrl("/dashboard/sales-heatmap", filters),
    token,
  );
}

export function fetchDashboardSalesByState(
  token: string,
  filters: {
    period: DashboardPeriod;
    dateFrom?: string;
    dateTo?: string;
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): Promise<SalesByStateResult> {
  return dashboardRequest<SalesByStateResult>(
    dashboardUrl("/dashboard/sales-by-state", filters),
    token,
  );
}

export function fetchRevenueForecast(
  token: string,
  filters: {
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): Promise<RevenueForecastResult> {
  return dashboardRequest<RevenueForecastResult>(
    dashboardUrl("/dashboard/revenue-forecast", filters), token,
  );
}
