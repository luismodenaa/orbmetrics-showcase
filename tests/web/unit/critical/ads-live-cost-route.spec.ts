import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchAdsLiveCost: vi.fn(),
  requireAuthCookie: vi.fn(),
}));

vi.mock("@/lib/api/ads", () => ({
  fetchAdsLiveCost: mocks.fetchAdsLiveCost,
}));

vi.mock("@/lib/auth-route-security", () => ({
  USER_TOKEN_COOKIE: "orbmetrics_token",
  requireAuthCookie: mocks.requireAuthCookie,
}));

import { GET } from "@/app/api/ads/live-cost/route";

describe("GET /api/ads/live-cost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuthCookie.mockReturnValue({ token: "token" });
  });

  it("exige a sessão de usuário", async () => {
    const unauthorized = NextResponse.json({ error: "unauthorized" }, { status: 401 });
    mocks.requireAuthCookie.mockReturnValue({ response: unauthorized });
    const response = await GET(new NextRequest("http://localhost/api/ads/live-cost"));

    expect(response.status).toBe(401);
    expect(mocks.fetchAdsLiveCost).not.toHaveBeenCalled();
  });

  it("encaminha somente o escopo permitido e propaga o signal", async () => {
    const payload = { mode: "intraday_cumulative", freshness: "current" };
    mocks.fetchAdsLiveCost.mockResolvedValue(payload);
    const request = new NextRequest(
      "http://localhost/api/ads/live-cost?companyId=company&marketplace=SHOPEE&marketplaceAccountId=account&period=1d",
    );
    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(payload);
    expect(mocks.fetchAdsLiveCost).toHaveBeenCalledWith(
      {
        companyId: "company",
        marketplace: "SHOPEE",
        marketplaceAccountId: "account",
      },
      { signal: request.signal },
    );
  });

  it("preserva o status conhecido e usa 502 para falha sem status", async () => {
    mocks.fetchAdsLiveCost.mockRejectedValueOnce(Object.assign(new Error("upstream"), { status: 503 }));
    const unavailable = await GET(new NextRequest("http://localhost/api/ads/live-cost"));
    expect(unavailable.status).toBe(503);

    mocks.fetchAdsLiveCost.mockRejectedValueOnce(new Error("network"));
    const network = await GET(new NextRequest("http://localhost/api/ads/live-cost"));
    expect(network.status).toBe(502);
    expect(await network.json()).toEqual({
      error: "Não foi possível carregar o gasto de Ads de hoje.",
    });
  });
});
