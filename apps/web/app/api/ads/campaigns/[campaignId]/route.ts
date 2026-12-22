import { NextRequest, NextResponse } from "next/server";
import { fetchAdsCampaignDetail } from "@/lib/api/ads";
import { resolveAdsDateRange } from "@/lib/ads-date-range";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { campaignId } = await params;
  const { searchParams } = request.nextUrl;

  const queryParams: Record<string, string> = {};
  const period = searchParams.get("period");
  const marketplace = searchParams.get("marketplace");
  const marketplaceAccountId = searchParams.get("marketplaceAccountId");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  if (marketplace) queryParams.marketplace = marketplace;
  if (marketplaceAccountId) queryParams.marketplaceAccountId = marketplaceAccountId;
  const resolvedRange = resolveAdsDateRange(period ?? undefined, dateFrom ?? undefined, dateTo ?? undefined);
  if (resolvedRange) {
    queryParams.dateFrom = resolvedRange.dateFrom;
    queryParams.dateTo = resolvedRange.dateTo;
  } else if (period) {
    queryParams.period = period;
  }

  try {
    const data = await fetchAdsCampaignDetail(campaignId, queryParams);
    return NextResponse.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao carregar campanha" }, { status });
  }
}
