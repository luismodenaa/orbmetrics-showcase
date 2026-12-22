import { NextRequest, NextResponse } from "next/server";
import { fetchAdsLiveCost, type AdsQueryParams } from "@/lib/api/ads";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const query: AdsQueryParams = {};
  const companyId = request.nextUrl.searchParams.get("companyId");
  const marketplace = request.nextUrl.searchParams.get("marketplace");
  const marketplaceAccountId = request.nextUrl.searchParams.get("marketplaceAccountId");
  if (companyId) query.companyId = companyId;
  if (marketplace) query.marketplace = marketplace;
  if (marketplaceAccountId) query.marketplaceAccountId = marketplaceAccountId;

  try {
    const data = await fetchAdsLiveCost(query, { signal: request.signal });
    return NextResponse.json(data);
  } catch (error: unknown) {
    const status = (error as { status?: number }).status ?? 502;
    return NextResponse.json(
      { error: "Não foi possível carregar o gasto de Ads de hoje." },
      { status },
    );
  }
}
