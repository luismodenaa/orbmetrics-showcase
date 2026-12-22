import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), auth: vi.fn(), origin: vi.fn() }));
vi.mock("axios", () => ({ default: {
  get: mocks.get, post: mocks.post, delete: mocks.delete,
  isAxiosError: (error: { isAxiosError?: boolean }) => error?.isAxiosError === true,
} }));
vi.mock("@/lib/auth-route-security", () => ({ requireAuthCookie: mocks.auth, USER_TOKEN_COOKIE: "orbmetrics_token", hasAllowedMutationOrigin: mocks.origin }));

import { GET, POST } from "@/app/api/mcp-connections/route";
import { GET as overview } from "@/app/api/mcp-connections/overview/route";
import { DELETE } from "@/app/api/mcp-connections/[id]/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockReturnValue({ token: "session-token" });
  mocks.origin.mockReturnValue(true);
  mocks.get.mockResolvedValue({ data: { items: [] } });
  mocks.post.mockResolvedValue({ data: { connection: {}, token: "omcp_synthetic" } });
  mocks.delete.mockResolvedValue({});
});

describe("MCP connection BFF routes", () => {
  it("requires the normal user session for overview and connection listing", async () => {
    mocks.auth.mockReturnValue({ response: NextResponse.json({}, { status: 401 }) });
    expect((await overview(new NextRequest("http://localhost/api/mcp-connections/overview"))).status).toBe(401);
    expect((await GET(new NextRequest("http://localhost/api/mcp-connections?scope=team"))).status).toBe(401);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("forwards only the recognized list scope and the authenticated cookie token", async () => {
    const response = await GET(new NextRequest("http://localhost/api/mcp-connections?scope=team&other=ignored"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.get).toHaveBeenCalledWith(`${process.env.BACKEND_URL}/mcp-connections?scope=team`, {
      headers: { Authorization: "Bearer session-token" },
    });
    await GET(new NextRequest("http://localhost/api/mcp-connections?scope=unexpected"));
    expect(mocks.get).toHaveBeenLastCalledWith(`${process.env.BACKEND_URL}/mcp-connections?scope=mine`, {
      headers: { Authorization: "Bearer session-token" },
    });
  });

  it("forwards create and revoke calls and preserves known backend statuses", async () => {
    const body = { name: "client", expiresInDays: 30, accountIds: ["a1"], consent: true };
    const created = await POST(new NextRequest("http://localhost/api/mcp-connections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(created.status).toBe(201);
    expect(created.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.post).toHaveBeenCalledWith(`${process.env.BACKEND_URL}/mcp-connections`, body, { headers: { Authorization: "Bearer session-token" } });
    const revoked = await DELETE(new NextRequest("http://localhost/api/mcp-connections/c1", { method: "DELETE" }), { params: Promise.resolve({ id: "connection/with space" }) });
    expect(revoked.status).toBe(204);
    expect(revoked.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.delete).toHaveBeenCalledWith(`${process.env.BACKEND_URL}/mcp-connections/connection%2Fwith%20space`, { headers: { Authorization: "Bearer session-token" } });
    mocks.get.mockRejectedValueOnce(Object.assign(new Error("forbidden"), { isAxiosError: true, response: { status: 403, data: { code: "MCP_PERMISSION_REQUIRED" } } }));
    const denied = await GET(new NextRequest("http://localhost/api/mcp-connections"));
    expect(denied.status).toBe(403);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    expect(await denied.json()).toEqual({ code: "MCP_PERMISSION_REQUIRED" });
  });

  it("proxies overview fields and API errors without changing contract values", async () => {
    const contract = {
      eligible: false, ineligibleReason: "NO_SUBSCRIPTION", entitlement: null,
      endpointUrl: null, limits: { maxActiveConnections: 10, maxExpiryDays: 90, defaultExpiryDays: 30, maxAccounts: 20 },
      tools: [{ name: "get_financial_dre", allowed: false, requiredPermissions: ["financial.dre"] }],
      accounts: [], copy: { freshness: "freshness", revocation: "revocation" },
    };
    mocks.get.mockResolvedValueOnce({ data: contract });
    const result = await overview(new NextRequest("http://localhost/api/mcp-connections/overview"));
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual(contract);

    mocks.post.mockRejectedValueOnce(Object.assign(new Error("forbidden"), { isAxiosError: true, response: { status: 403, data: { statusCode: 403, message: "Plano PRO ou SCALE vigente é necessário", code: "MCP_PLAN_REQUIRED" } } }));
    const denied = await POST(new NextRequest("http://localhost/api/mcp-connections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "client", expiresInDays: 30, accountIds: ["a1"], consent: true }) }));
    expect(denied.status).toBe(403);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    expect(await denied.json()).toMatchObject({ code: "MCP_PLAN_REQUIRED" });
  });

  it("rejects cross-origin creation before forwarding credentials or a body", async () => {
    mocks.origin.mockReturnValue(false);
    const response = await POST(new NextRequest("http://localhost/api/mcp-connections", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ consent: true }),
    }));
    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("rejects creation when the user session is missing", async () => {
    mocks.auth.mockReturnValue({ response: NextResponse.json({ message: "unauthorized" }, { status: 401 }) });
    const response = await POST(new NextRequest("http://localhost/api/mcp-connections", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ consent: true }),
    }));
    expect(response.status).toBe(401);
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("rejects revocation before forwarding when origin or user session is invalid", async () => {
    const request = () => new NextRequest("http://localhost/api/mcp-connections/c1", { method: "DELETE" });
    mocks.origin.mockReturnValue(false);
    const originDenied = await DELETE(request(), { params: Promise.resolve({ id: "c1" }) });
    expect(originDenied.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();

    mocks.origin.mockReturnValue(true);
    mocks.auth.mockReturnValue({ response: NextResponse.json({ message: "unauthorized" }, { status: 401 }) });
    const sessionDenied = await DELETE(request(), { params: Promise.resolve({ id: "c1" }) });
    expect(sessionDenied.status).toBe(401);
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("maps typed overview and revoke failures and hides unexpected upstream errors", async () => {
    const upstreamFailure = Object.assign(new Error("upstream"), {
      isAxiosError: true,
      response: { status: 502, data: { code: "UPSTREAM_FAILURE" } },
    });
    mocks.get.mockRejectedValueOnce(upstreamFailure);
    const overviewFailure = await overview(new NextRequest("http://localhost/api/mcp-connections/overview"));
    expect(overviewFailure.status).toBe(502);
    expect(overviewFailure.headers.get("Cache-Control")).toBe("no-store");
    expect(await overviewFailure.json()).toEqual({ code: "UPSTREAM_FAILURE" });

    mocks.get.mockRejectedValueOnce(Object.assign(new Error("network failure"), {
      isAxiosError: true,
      response: undefined,
    }));
    const unavailableOverview = await overview(new NextRequest("http://localhost/api/mcp-connections/overview"));
    expect(unavailableOverview.status).toBe(500);
    expect(unavailableOverview.headers.get("Cache-Control")).toBe("no-store");
    expect(await unavailableOverview.json()).toEqual({ message: "Erro interno" });

    mocks.delete.mockRejectedValueOnce(upstreamFailure);
    const revokeFailure = await DELETE(new NextRequest("http://localhost/api/mcp-connections/c1", { method: "DELETE" }), { params: Promise.resolve({ id: "c1" }) });
    expect(revokeFailure.status).toBe(502);
    expect(revokeFailure.headers.get("Cache-Control")).toBe("no-store");
    expect(await revokeFailure.json()).toEqual({ code: "UPSTREAM_FAILURE" });

    mocks.get.mockRejectedValueOnce(new Error("private network detail"));
    const listFailure = await GET(new NextRequest("http://localhost/api/mcp-connections"));
    expect(listFailure.status).toBe(500);
    expect(await listFailure.json()).toEqual({ message: "Erro interno" });

    mocks.post.mockRejectedValueOnce(new Error("private network detail"));
    const createFailure = await POST(new NextRequest("http://localhost/api/mcp-connections", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "client" }),
    }));
    expect(createFailure.status).toBe(500);
    expect(await createFailure.json()).toEqual({ message: "Erro interno" });

    mocks.delete.mockRejectedValueOnce(new Error("private network detail"));
    const unexpectedRevokeFailure = await DELETE(new NextRequest("http://localhost/api/mcp-connections/c1", { method: "DELETE" }), { params: Promise.resolve({ id: "c1" }) });
    expect(unexpectedRevokeFailure.status).toBe(500);
    expect(await unexpectedRevokeFailure.json()).toEqual({ message: "Erro interno" });
  });
});
