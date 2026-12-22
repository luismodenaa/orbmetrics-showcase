import { cookies } from "next/headers";
import type { DashboardOverview, DashboardPeriod } from "@/lib/types/dashboard";
import type { ItemAnalyticsResult } from "@/lib/types/products";
import { normalizePage } from "@/lib/pagination";

export function readSalesAnalysisParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

export function normalizeAnalyticsResult(data: ItemAnalyticsResult): ItemAnalyticsResult {
  return {
    ...data,
    summary: {
      ...data.summary,
      profit: data.summary?.profit ?? 0,
      profitDelta: data.summary?.profitDelta ?? 0,
      contributionMargin: data.summary?.contributionMargin ?? 0,
      contributionMarginDelta: data.summary?.contributionMarginDelta ?? 0,
    },
    insights: data.insights ?? {
      activeListings: 0,
      soldListings: data.total ?? data.items?.length ?? 0,
      highPerformanceListings: 0,
      highPerformanceRevenueShare: 0,
    },
  };
}

export async function fetchItemAnalytics(
  token: string,
  params: Record<string, string | string[] | undefined>,
): Promise<ItemAnalyticsResult | null> {
  const q = new URLSearchParams();

  const dateFrom = readSalesAnalysisParam(params, "dateFrom");
  const dateTo = readSalesAnalysisParam(params, "dateTo");
  if (dateFrom && dateTo) {
    q.set("dateFrom", dateFrom);
    q.set("dateTo", dateTo);
  } else {
    q.set("period", readSalesAnalysisParam(params, "period") ?? "1d");
  }

  const marketplace = readSalesAnalysisParam(params, "marketplace");
  const companyId = readSalesAnalysisParam(params, "companyId");
  const marketplaceAccountId = readSalesAnalysisParam(params, "marketplaceAccountId");
  const sku = readSalesAnalysisParam(params, "sku");
  const tag = readSalesAnalysisParam(params, "tag");
  const page = normalizePage(readSalesAnalysisParam(params, "page"));

  if (marketplace) q.set("marketplace", marketplace);
  if (companyId) q.set("companyId", companyId);
  if (marketplaceAccountId) q.set("marketplaceAccountId", marketplaceAccountId);
  if (sku) q.set("sku", sku);
  if (tag) q.set("tag", tag);
  if (page > 1) q.set("page", String(page));
  q.set("limit", "50");

  try {
    const res = await fetch(
      `${process.env.BACKEND_URL}/items/analytics?${q.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as ItemAnalyticsResult;
    return normalizeAnalyticsResult(data);
  } catch {
    return null;
  }
}

export async function fetchDashboardOverviewForAbc(
  token: string,
  params: Record<string, string | string[] | undefined>,
): Promise<Pick<DashboardOverview, "abcItems"> | null> {
  const q = new URLSearchParams();

  const dateFrom = readSalesAnalysisParam(params, "dateFrom");
  const dateTo = readSalesAnalysisParam(params, "dateTo");
  if (dateFrom && dateTo) {
    q.set("dateFrom", dateFrom);
    q.set("dateTo", dateTo);
  } else {
    q.set(
      "period",
      (readSalesAnalysisParam(params, "period") as DashboardPeriod | undefined) ?? "1d",
    );
  }

  const marketplace = readSalesAnalysisParam(params, "marketplace");
  const companyId = readSalesAnalysisParam(params, "companyId");
  const marketplaceAccountId = readSalesAnalysisParam(params, "marketplaceAccountId");
  if (marketplace) q.set("marketplace", marketplace);
  if (companyId) q.set("companyId", companyId);
  if (marketplaceAccountId) q.set("marketplaceAccountId", marketplaceAccountId);
  q.set("abcMetric", "soldQty");

  try {
    const res = await fetch(
      `${process.env.BACKEND_URL}/dashboard/abc?${q.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function getOrbmetricsToken(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.get("orbmetrics_token")?.value ?? "";
}
