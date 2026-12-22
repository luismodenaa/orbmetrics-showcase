import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  isAxiosError: vi.fn(),
  requireVerifiedJwt: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    get: mocks.get,
    isAxiosError: mocks.isAxiosError,
  },
}));

vi.mock("@/lib/auth-route-security", () => ({
  USER_TOKEN_COOKIE: "orbmetrics_token",
  requireVerifiedJwt: mocks.requireVerifiedJwt,
}));

import { GET } from "@/app/api/auth/SHOPEE/ads/connections/route";

describe("BFF bulk de conexões Shopee Ads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVerifiedJwt.mockReturnValue({
      token: "user-token",
      payload: { purpose: "user_access" },
    });
    mocks.isAxiosError.mockReturnValue(false);
  });

  it("encaminha uma única consulta autenticada ao endpoint bulk", async () => {
    const rows = [
      {
        marketplaceAccountId: "account-1",
        externalShopId: "shop-1",
        isActive: true,
      },
      {
        marketplaceAccountId: "account-2",
        externalShopId: "shop-2",
        isActive: false,
      },
    ];
    mocks.get.mockResolvedValueOnce({ data: rows });

    const response = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/connections"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rows);
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.get).toHaveBeenCalledWith(
      expect.stringContaining("/auth/SHOPEE/ads/connections"),
      { headers: { Authorization: "Bearer user-token" } },
    );
  });

  it("preserva bloqueios de sessão e modo suporte", async () => {
    mocks.requireVerifiedJwt.mockReturnValueOnce({
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    });
    const unauthorized = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/connections"),
    );
    expect(unauthorized.status).toBe(401);

    mocks.requireVerifiedJwt.mockReturnValueOnce({
      token: "support-token",
      payload: { purpose: "support_access" },
    });
    const support = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/connections"),
    );
    expect(support.status).toBe(403);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("preserva erro do backend e usa fallback local seguro", async () => {
    const providerError = {
      response: { status: 503, data: { error: "provider unavailable" } },
    };
    mocks.isAxiosError.mockImplementation((error) => error === providerError);
    mocks.get.mockRejectedValueOnce(providerError);
    const unavailable = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/connections"),
    );
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ error: "provider unavailable" });

    mocks.isAxiosError.mockReturnValue(false);
    mocks.get.mockRejectedValueOnce(new Error("network"));
    const failed = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/connections"),
    );
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({
      error: "Não foi possível consultar as conexões Shopee Ads",
    });
  });
});
