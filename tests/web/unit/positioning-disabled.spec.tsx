import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  axiosGet: vi.fn(),
  axiosPost: vi.fn(),
  axiosDelete: vi.fn(),
  requireAuthCookie: vi.fn(),
  hasAllowedMutationOrigin: vi.fn(),
  isPositioningFeatureEnabled: vi.fn(() => false),
  upstreamFetch: vi.fn(),
  isCancel: vi.fn((_error: unknown) => false),
  isAxiosError: vi.fn((_error: unknown) => false),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("axios", () => ({
  default: {
    get: mocks.axiosGet,
    post: mocks.axiosPost,
    delete: mocks.axiosDelete,
    isCancel: mocks.isCancel,
    isAxiosError: mocks.isAxiosError,
  },
}));

vi.mock("@/lib/positioning-feature", () => ({
  isPositioningFeatureEnabled: mocks.isPositioningFeatureEnabled,
}));

vi.mock("@/lib/auth-route-security", () => ({
  requireAuthCookie: mocks.requireAuthCookie,
  hasAllowedMutationOrigin: mocks.hasAllowedMutationOrigin,
  USER_TOKEN_COOKIE: "orbmetrics_token",
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));

import { DASHBOARD_NAV, getBottomNavModules, getDashboardModules } from "@/app/dashboard/_config/dashboard-nav";
import PositioningLayout from "@/app/dashboard/publicidade/posicionamento/layout";
import { getMarketplaceAvailability } from "@/lib/marketplace-product-availability";
import {
  getFirstAccessibleDashboardPath,
  normalizeRolePermissions,
  PERMISSION_SCREENS,
} from "@/lib/permissions";
import { POST as enqueue } from "@/app/api/ads/positioning/route";
import { GET as getState } from "@/app/api/ads/positioning/[requestId]/route";
import { GET as stream } from "@/app/api/ads/positioning/[requestId]/stream/route";
import { GET as getHistory } from "@/app/api/ads/positioning/history/route";
import { DELETE as deleteHistory } from "@/app/api/ads/positioning/history/[requestId]/route";

const POSITIONING_PATH = "/dashboard/publicidade/posicionamento";

describe("Análise de Posicionamento desativada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isPositioningFeatureEnabled.mockReturnValue(false);
    mocks.requireAuthCookie.mockReturnValue({ token: "valid-user-token" });
    mocks.hasAllowedMutationOrigin.mockReturnValue(true);
    mocks.axiosGet.mockResolvedValue({ data: { ok: true } });
    mocks.axiosPost.mockResolvedValue({ data: { ok: true } });
    mocks.axiosDelete.mockResolvedValue({ data: undefined });
    mocks.upstreamFetch.mockResolvedValue(
      new Response("event: ready\\ndata: {}\\n\\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", mocks.upstreamFetch);
  });

  it("some de todas as navegações sem alterar Ads nem as permissões persistidas", () => {
    const directItems = DASHBOARD_NAV.flatMap((module) => module.items);
    expect(directItems.some((item) => item.href === POSITIONING_PATH)).toBe(false);

    const users = (["FREE", "START", "PRO", "SCALE"] as const).flatMap(
      (accessPlan) => [
        { isMember: false, subscription: { accessPlan } },
        {
          isMember: true,
          permissions: {
            "ads.positioning": { access: "write" as const },
          },
          subscription: { accessPlan },
        },
      ],
    );

    for (const user of users) {
      expect(
        getDashboardModules(user)
          .flatMap((module) => module.items)
          .some((item) => item.href === POSITIONING_PATH),
      ).toBe(false);
      expect(
        getBottomNavModules(user)
          .flatMap((module) => module.items)
          .some((item) => item.href === POSITIONING_PATH),
      ).toBe(false);
    }

    expect(directItems.some((item) => item.href === "/dashboard/ads")).toBe(true);
    expect(
      directItems.some((item) => item.href === "/dashboard/ads/campanhas"),
    ).toBe(true);
    expect(getMarketplaceAvailability("MERCADO_LIVRE", "positioning")).toBe(
      "unavailable",
    );
    expect(getMarketplaceAvailability("SHOPEE", "positioning")).toBe(
      "unavailable",
    );
    expect(
      getFirstAccessibleDashboardPath({
        isMember: true,
        permissions: { "ads.positioning": { access: "write" } },
        subscription: { allowed: true, accessPlan: "SCALE" },
      }),
    ).not.toBe(POSITIONING_PATH);
    expect(PERMISSION_SCREENS).toContain("ads.positioning");
    expect(
      normalizeRolePermissions({
        "ads.positioning": { access: "write", hiddenMetrics: ["kept"] },
      }),
    ).toEqual({
      "ads.positioning": { access: "write", hiddenMetrics: ["kept"] },
    });
  });

  it("encerra o deep link com notFound antes da barreira que carrega contas", () => {
    expect(() => PositioningLayout({ children: <div data-testid="screen" /> })).toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it("responde 404 nos cinco BFFs sem autenticar nem chamar upstream", async () => {
    const request = new NextRequest(
      "http://localhost/api/ads/positioning?enabled=true",
      {
        method: "POST",
        headers: {
          cookie: "orbmetrics_token=valid-user-token",
          "x-positioning-enabled": "true",
          origin: "https://attacker.example",
        },
        body: JSON.stringify({ marketplaceAccountId: "account-1" }),
      },
    );
    const responses = await Promise.all([
      enqueue(request),
      getState(new NextRequest("http://localhost/api/ads/positioning/request-1"), {
        params: Promise.resolve({ requestId: "request-1" }),
      }),
      stream(new NextRequest("http://localhost/api/ads/positioning/request-1/stream"), {
        params: Promise.resolve({ requestId: "request-1" }),
      }),
      getHistory(new NextRequest("http://localhost/api/ads/positioning/history")),
      deleteHistory(
        new NextRequest("http://localhost/api/ads/positioning/history/request-1", {
          method: "DELETE",
          headers: { origin: "http://localhost" },
        }),
        { params: Promise.resolve({ requestId: "request-1" }) },
      ),
    ]);

    expect(responses.map((response) => response.status)).toEqual([
      404, 404, 404, 404, 404,
    ]);
    for (const response of responses) {
      expect(await response.json()).toEqual({ message: "Not Found" });
    }
    expect(mocks.requireAuthCookie).not.toHaveBeenCalled();
    expect(mocks.hasAllowedMutationOrigin).not.toHaveBeenCalled();
    expect(mocks.axiosGet).not.toHaveBeenCalled();
    expect(mocks.axiosPost).not.toHaveBeenCalled();
    expect(mocks.axiosDelete).not.toHaveBeenCalled();
    expect(mocks.upstreamFetch).not.toHaveBeenCalled();
  });

  it("mantém a barreira desativada no módulo de produção", async () => {
    const feature = await vi.importActual<
      typeof import("@/lib/positioning-feature")
    >("@/lib/positioning-feature");

    expect(feature.POSITIONING_FEATURE_ENABLED).toBe(false);
    expect(feature.isPositioningFeatureEnabled()).toBe(false);
  });

  it("mantém os guards e os proxies originais no caminho interno habilitado", async () => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);
    const request = new NextRequest("http://localhost/api/ads/positioning", {
      method: "POST",
      headers: { origin: "http://localhost", cookie: "orbmetrics_token=user-token" },
      body: JSON.stringify({ marketplaceAccountId: "account-1" }),
    });

    const started = await enqueue(request);
    expect(started.status).toBe(200);
    expect(mocks.hasAllowedMutationOrigin).toHaveBeenCalledWith(request);
    expect(mocks.requireAuthCookie).toHaveBeenCalledWith(request, "orbmetrics_token");
    expect(mocks.axiosPost).toHaveBeenCalledWith(
      expect.stringMatching(/\/dashboard\/ads\/positioning$/),
      { marketplaceAccountId: "account-1" },
      expect.objectContaining({
        headers: { Authorization: "Bearer valid-user-token" },
        signal: request.signal,
      }),
    );

    const stateRequest = new NextRequest(
      "http://localhost/api/ads/positioning/request-1",
    );
    expect(
      (await getState(stateRequest, {
        params: Promise.resolve({ requestId: "request/one" }),
      })).status,
    ).toBe(200);
    expect(mocks.axiosGet).toHaveBeenCalledWith(
      expect.stringMatching(/\/dashboard\/ads\/positioning\/request%2Fone$/),
      expect.objectContaining({ headers: { Authorization: "Bearer valid-user-token" } }),
    );

    const historyRequest = new NextRequest(
      "http://localhost/api/ads/positioning/history",
    );
    expect((await getHistory(historyRequest)).status).toBe(200);
    expect(mocks.axiosGet).toHaveBeenCalledWith(
      expect.stringMatching(/\/dashboard\/ads\/positioning\/history$/),
      expect.objectContaining({ signal: historyRequest.signal }),
    );

    const deleteRequest = new NextRequest(
      "http://localhost/api/ads/positioning/history/request-1",
      { method: "DELETE", headers: { origin: "http://localhost" } },
    );
    expect(
      (
        await deleteHistory(deleteRequest, {
          params: Promise.resolve({ requestId: "request/one" }),
        })
      ).status,
    ).toBe(204);
    expect(mocks.axiosDelete).toHaveBeenCalledWith(
      expect.stringMatching(/\/dashboard\/ads\/positioning\/history\/request%2Fone$/),
      expect.objectContaining({ headers: { Authorization: "Bearer valid-user-token" } }),
    );

    const streamRequest = new NextRequest(
      "http://localhost/api/ads/positioning/request-1/stream",
      { headers: { "x-forwarded-for": "192.0.2.10", "user-agent": "test-agent" } },
    );
    const streamed = await stream(streamRequest, {
      params: Promise.resolve({ requestId: "request/one" }),
    });
    expect(streamed.status).toBe(200);
    expect(streamed.headers.get("content-type")).toBe("text/event-stream");
    expect(mocks.upstreamFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/dashboard\/ads\/positioning\/request%2Fone\/stream$/),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer valid-user-token",
          "user-agent": "test-agent",
          "x-forwarded-for": "192.0.2.10",
        }),
        signal: streamRequest.signal,
      }),
    );
  });

  it("preserva a validação de origem antes de autenticação nas mutações", async () => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);
    mocks.hasAllowedMutationOrigin.mockReturnValue(false);

    const post = await enqueue(
      new NextRequest("http://localhost/api/ads/positioning", {
        method: "POST",
        body: "{}",
      }),
    );
    const deletion = await deleteHistory(
      new NextRequest("http://localhost/api/ads/positioning/history/id", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ requestId: "id" }) },
    );

    expect(post.status).toBe(403);
    expect(deletion.status).toBe(403);
    expect(mocks.requireAuthCookie).not.toHaveBeenCalled();
    expect(mocks.axiosPost).not.toHaveBeenCalled();
    expect(mocks.axiosDelete).not.toHaveBeenCalled();
  });

  it("preserva as recusas de autenticação antes de qualquer chamada upstream", async () => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);
    mocks.requireAuthCookie.mockReturnValue({
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    });

    const responses = await Promise.all([
      enqueue(new NextRequest("http://localhost/api/ads/positioning", {
        method: "POST",
        headers: { origin: "http://localhost" },
        body: "{}",
      })),
      getState(new NextRequest("http://localhost/api/ads/positioning/id"), {
        params: Promise.resolve({ requestId: "id" }),
      }),
      stream(new NextRequest("http://localhost/api/ads/positioning/id/stream"), {
        params: Promise.resolve({ requestId: "id" }),
      }),
      getHistory(new NextRequest("http://localhost/api/ads/positioning/history")),
      deleteHistory(
        new NextRequest("http://localhost/api/ads/positioning/history/id", {
          method: "DELETE",
          headers: { origin: "http://localhost" },
        }),
        { params: Promise.resolve({ requestId: "id" }) },
      ),
    ]);

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    expect(mocks.axiosGet).not.toHaveBeenCalled();
    expect(mocks.axiosPost).not.toHaveBeenCalled();
    expect(mocks.axiosDelete).not.toHaveBeenCalled();
    expect(mocks.upstreamFetch).not.toHaveBeenCalled();
  });

  it("preserva a resposta de body inválido no proxy de criação", async () => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);

    const response = await enqueue(
      new NextRequest("http://localhost/api/ads/positioning", {
        method: "POST",
        headers: { origin: "http://localhost" },
        body: "{invalid-json",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message: "Body inválido" });
    expect(mocks.axiosPost).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "cancel", expectedStatus: 499 },
    { kind: "upstream", expectedStatus: 422 },
    { kind: "axios-without-response", expectedStatus: 502 },
    { kind: "network", expectedStatus: 502 },
  ])("preserva respostas de erro $kind dos proxies Axios", async ({ kind, expectedStatus }) => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);
    const error = {
      ...(kind !== "axios-without-response"
        ? { response: { status: 422, data: { message: "upstream" } } }
        : {}),
    };
    mocks.isCancel.mockImplementation((value) => kind === "cancel" && value === error);
    mocks.isAxiosError.mockImplementation(
      (value) =>
        (kind === "upstream" || kind === "axios-without-response") &&
        value === error,
    );
    mocks.axiosPost.mockRejectedValue(error);
    mocks.axiosGet.mockRejectedValue(error);
    mocks.axiosDelete.mockRejectedValue(error);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const post = await enqueue(
      new NextRequest("http://localhost/api/ads/positioning", {
        method: "POST",
        headers: { origin: "http://localhost" },
        body: "{}",
      }),
    );
    const state = await getState(
      new NextRequest("http://localhost/api/ads/positioning/id"),
      { params: Promise.resolve({ requestId: "id" }) },
    );
    const history = await getHistory(
      new NextRequest("http://localhost/api/ads/positioning/history"),
    );
    const deletion = await deleteHistory(
      new NextRequest("http://localhost/api/ads/positioning/history/id", {
        method: "DELETE",
        headers: { origin: "http://localhost" },
      }),
      { params: Promise.resolve({ requestId: "id" }) },
    );

    expect([post.status, state.status, history.status, deletion.status]).toEqual([
      expectedStatus,
      expectedStatus,
      expectedStatus,
      expectedStatus,
    ]);
    if (kind === "upstream") {
      expect(await post.json()).toEqual({ message: "upstream" });
      expect(await state.json()).toEqual({ message: "upstream" });
      expect(await history.json()).toEqual({ message: "upstream" });
      expect(await deletion.json()).toEqual({ message: "upstream" });
    }
    log.mockRestore();
  });

  it("preserva erros de disponibilidade e streaming SSE do proxy original", async () => {
    mocks.isPositioningFeatureEnabled.mockReturnValue(true);
    const request = new NextRequest(
      "http://localhost/api/ads/positioning/id/stream",
    );
    mocks.upstreamFetch.mockResolvedValueOnce(
      new Response("unavailable", { status: 503 }),
    );
    mocks.upstreamFetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
    mocks.upstreamFetch.mockResolvedValueOnce(
      new Response("event: ready\\ndata: {}\\n\\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    mocks.upstreamFetch.mockResolvedValueOnce(
      new Response("event: ready\\ndata: {}\\n\\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    mocks.upstreamFetch.mockResolvedValueOnce(
      new Response("event: ready\\ndata: {}\\n\\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    const unavailable = await stream(request, {
      params: Promise.resolve({ requestId: "id" }),
    });
    const missingBody = await stream(request, {
      params: Promise.resolve({ requestId: "id" }),
    });
    const healthy = await stream(request, {
      params: Promise.resolve({ requestId: "id" }),
    });
    const fallbackHeaders = await stream(
      new NextRequest("http://localhost/api/ads/positioning/id/stream", {
        headers: { "x-real-ip": "198.51.100.8" },
      }),
      { params: Promise.resolve({ requestId: "id" }) },
    );

    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).toContain("Não foi possível acompanhar");
    expect(missingBody.status).toBe(200);
    expect(await missingBody.text()).toContain("Não foi possível acompanhar");
    expect(healthy.headers.get("cache-control")).toBe("no-cache");
    expect(healthy.headers.get("connection")).toBe("keep-alive");
    expect(healthy.headers.get("x-accel-buffering")).toBe("no");
    expect(fallbackHeaders.status).toBe(200);
    expect(mocks.upstreamFetch).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          "user-agent": "",
          "x-forwarded-for": "198.51.100.8",
        }),
      }),
    );

    await stream(new NextRequest("http://localhost/api/ads/positioning/id/stream"), {
      params: Promise.resolve({ requestId: "id" }),
    });
    expect(mocks.upstreamFetch).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          "user-agent": "",
          "x-forwarded-for": "",
        }),
      }),
    );
  });
});
