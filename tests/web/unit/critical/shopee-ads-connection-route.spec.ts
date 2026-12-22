import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  isAxiosError: vi.fn(),
  requireVerifiedJwt: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    get: mocks.get,
    post: mocks.post,
    isAxiosError: mocks.isAxiosError,
  },
}));

vi.mock("@/lib/auth-route-security", () => ({
  USER_TOKEN_COOKIE: "orbmetrics_token",
  requireVerifiedJwt: mocks.requireVerifiedJwt,
}));

import {
  GET,
  POST,
} from "@/app/api/auth/[marketplace]/ads/[action]/route";

const params = (action: string) => ({
  params: Promise.resolve({ marketplace: "SHOPEE", action }),
});

describe("BFF da conexão Shopee Ads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVerifiedJwt.mockReturnValue({
      token: "user-token",
      payload: { purpose: "user_access" },
    });
    mocks.isAxiosError.mockReturnValue(false);
  });

  it("preserva bloqueios de sessão e suporte", async () => {
    mocks.requireVerifiedJwt.mockReturnValueOnce({
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    });
    const unauthorized = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/status"),
      params("status"),
    );
    expect(unauthorized.status).toBe(401);

    mocks.requireVerifiedJwt.mockReturnValueOnce({
      token: "support-token",
      payload: { purpose: "support_access" },
    });
    const support = await GET(
      new NextRequest(
        "http://localhost/api/auth/SHOPEE/ads/status?marketplaceAccountId=account-1",
      ),
      params("status"),
    );
    expect(support.status).toBe(403);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("valida ação e conta antes de consultar o backend", async () => {
    const invalidAction = await GET(
      new NextRequest(
        "http://localhost/api/auth/SHOPEE/ads/nope?marketplaceAccountId=account-1",
      ),
      params("nope"),
    );
    expect(invalidAction.status).toBe(404);
    const missingAccount = await GET(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/status"),
      params("status"),
    );
    expect(missingAccount.status).toBe(400);

    const invalidPost = await POST(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/status", {
        method: "POST",
        body: JSON.stringify({ marketplaceAccountId: "account-1" }),
      }),
      params("status"),
    );
    expect(invalidPost.status).toBe(404);

    const malformedPost = await POST(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/disconnect", {
        method: "POST",
        body: "not-json",
      }),
      params("disconnect"),
    );
    expect(malformedPost.status).toBe(400);
  });

  it("encaminha URL, status e desconexão sem expor o token ao cliente", async () => {
    mocks.get.mockResolvedValueOnce({ data: { authUrl: "https://shopee.test" } });
    const url = await GET(
      new NextRequest(
        "http://localhost/api/auth/SHOPEE/ads/url?marketplaceAccountId=account-1",
      ),
      params("url"),
    );
    expect(await url.json()).toEqual({ authUrl: "https://shopee.test" });
    expect(mocks.get).toHaveBeenCalledWith(
      expect.stringContaining("/auth/SHOPEE/ads/url"),
      expect.objectContaining({
        params: { marketplaceAccountId: "account-1" },
        headers: { Authorization: "Bearer user-token" },
      }),
    );

    mocks.post.mockResolvedValueOnce({ data: null });
    const disconnected = await POST(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/disconnect", {
        method: "POST",
        body: JSON.stringify({ marketplaceAccountId: "account-1" }),
      }),
      params("disconnect"),
    );
    expect(disconnected.status).toBe(204);
  });

  it("preserva erros HTTP do backend e usa fallback seguro para falhas locais", async () => {
    const providerError = {
      response: { status: 409, data: { error: "shop divergente" } },
    };
    mocks.isAxiosError.mockImplementation((error) => error === providerError);
    mocks.get.mockRejectedValueOnce(providerError);
    const conflict = await GET(
      new NextRequest(
        "http://localhost/api/auth/SHOPEE/ads/status?marketplaceAccountId=account-1",
      ),
      params("status"),
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "shop divergente" });

    mocks.post.mockRejectedValueOnce(new Error("network"));
    const failedDisconnect = await POST(
      new NextRequest("http://localhost/api/auth/SHOPEE/ads/disconnect", {
        method: "POST",
        body: JSON.stringify({ marketplaceAccountId: "account-1" }),
      }),
      params("disconnect"),
    );
    expect(failedDisconnect.status).toBe(500);
    expect(await failedDisconnect.json()).toEqual({
      error: "Não foi possível acessar a conexão de Ads",
    });
  });

});
