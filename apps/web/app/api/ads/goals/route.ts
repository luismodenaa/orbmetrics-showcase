import { NextRequest, NextResponse } from "next/server";
import { fetchAdsGoals } from "@/lib/api/ads";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { searchParams } = request.nextUrl;
  const queryParams: Record<string, string> = {};
  const marketplace = searchParams.get("marketplace");
  const marketplaceAccountId = searchParams.get("marketplaceAccountId");
  if (marketplace) queryParams.marketplace = marketplace;
  if (marketplaceAccountId) queryParams.marketplaceAccountId = marketplaceAccountId;

  try {
    const data = await fetchAdsGoals(queryParams);
    return NextResponse.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao carregar metas de Ads" }, { status });
  }
}
