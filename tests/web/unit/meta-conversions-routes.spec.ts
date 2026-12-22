import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import {
  META_REGISTRATION_CONTEXT_HEADER,
  verifyMetaRegistrationContext,
} from "../../../core/src/meta-conversions/meta-registration-context";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  post: vi.fn(),
  auth: vi.fn(),
  origin: vi.fn(),
  cookies: vi.fn(),
  user: vi.fn(),
}));
vi.mock("axios", () => ({
  default: {
    request: mocks.request,
    post: mocks.post,
    isAxiosError: (error: { isAxiosError?: boolean }) =>
      error?.isAxiosError === true,
  },
}));
vi.mock("@/lib/auth-route-security", () => ({
  requireAuthCookie: mocks.auth,
  USER_TOKEN_COOKIE: "orbmetrics_token",
  hasAllowedMutationOrigin: mocks.origin,
}));
vi.mock("@/lib/auth-cookies", () => ({
  setUserAuthCookies: mocks.cookies,
  OAUTH_NEXT_COOKIE: "next",
  OAUTH_REGISTRATION_COOKIE: "registration",
}));
vi.mock("@/lib/server-auth-user", () => ({
  fetchAuthenticatedUser: mocks.user,
}));

import { GET, POST } from "../../../apps/web/app/api/auth/meta-conversions/route";
import { POST as verify } from "../../../apps/web/app/api/auth/verify-login/route";
import { POST as complete } from "../../../apps/web/app/api/auth/oauth/registration/route";

const PROOF_SECRET = "synthetic-meta-registration-secret-32-bytes-min";
const USER_AGENT = "SyntheticBrowser/1.0";
const COOKIES =
  "orbmetrics_cookie_subject=subject-1234567890; _fbp=fb.1.1793400000000.123; _fbc=fb.1.1793400000000.click; registration=registration-token; next=%2Fdashboard";

function request(
  path = "/api/auth/meta-conversions",
  body: object = {},
  headers: Record<string, string> = {},
) {
  return new NextRequest(`https://orbmetrics.example${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: COOKIES,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function proofFromCall(callIndex: number) {
  const config = mocks.post.mock.calls[callIndex]?.[2] as
    | { headers?: Record<string, string> }
    | undefined;
  return config?.headers?.[META_REGISTRATION_CONTEXT_HEADER];
}

function registrationBodyFromCall(callIndex: number) {
  return mocks.post.mock.calls[callIndex]?.[1] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.origin.mockReturnValue(true);
  mocks.auth.mockReturnValue({ token: "session" });
  mocks.request.mockResolvedValue({ data: [] });
  mocks.user.mockResolvedValue({ id: "u1" });
  mocks.post.mockResolvedValue({
    data: {
      user: { id: "u1" },
      registrationCompleted: true,
      accessToken: "token",
      provider: "GOOGLE",
    },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Meta conversions BFF", () => {
  it("proxy autenticado retorna metadados sem cache e confirma IDs", async () => {
    expect((await GET(request())).headers.get("Cache-Control")).toBe("no-store");
    await POST(request("/api/auth/meta-conversions", { eventIds: ["reg_u1"] }));
    expect(mocks.request.mock.calls[1]?.[0]).toMatchObject({
      method: "POST",
      data: { eventIds: ["reg_u1"] },
      headers: { Authorization: "Bearer session" },
    });
    mocks.request.mockResolvedValue({});
    expect(await (await POST(request())).json()).toEqual({});
  });

  it("rejeita origem inválida, sessão ausente e falha externa sem vazar erro", async () => {
    mocks.origin.mockReturnValue(false);
    expect((await POST(request())).status).toBe(403);
    mocks.origin.mockReturnValue(true);
    mocks.auth.mockReturnValue({
      response: NextResponse.json({}, { status: 401 }),
    });
    expect((await GET(request())).status).toBe(401);
    mocks.auth.mockReturnValue({ token: "session" });
    mocks.request.mockRejectedValue(new Error("secret"));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
  });

  it.each([
    {
      routeName: "email verify",
      route: verify,
      path: "/api/auth/verify-login",
      operation: "email-verify" as const,
      callIndex: 0,
      body: { code: "synthetic-code", metaSubjectId: "forged-subject", metaFbp: "forged-fbp", metaFbc: "forged-fbc", clientIpAddress: "203.0.113.7", clientUserAgent: "forged-agent" },
    },
    {
      routeName: "OAuth registration",
      route: complete,
      path: "/api/auth/oauth/registration",
      operation: "oauth-registration" as const,
      callIndex: 1,
      body: { registrationToken: "forged-token", metaSubjectId: "forged-subject", metaFbp: "forged-fbp", metaFbc: "forged-fbc", clientIpAddress: "203.0.113.7", clientUserAgent: "forged-agent" },
    },
  ])(
    "$routeName binds server proof to trusted request context and the final axios body",
    async ({ route, path, operation, callIndex, body }) => {
      vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
      vi.stubEnv("META_ATTRIBUTION_TRUSTED_PROXY_CIDRS", "10.0.0.1/32");
      const response = await route(
        request(path, body, {
          "x-forwarded-for": "8.8.8.8, 1.1.1.1, 10.0.0.1",
          "user-agent": USER_AGENT,
          [META_REGISTRATION_CONTEXT_HEADER]: "browser-forged-proof",
        }),
      );

      expect(response.status).toBe(200);
      const axiosCall = mocks.post.mock.calls[callIndex];
      const finalBody = registrationBodyFromCall(callIndex);
      const proof = proofFromCall(callIndex);
      expect(axiosCall?.[0]).toContain(
        operation === "email-verify"
          ? "/auth/email/verify"
          : "/auth/oauth/registration/complete",
      );
      expect(proof).toBeTruthy();
      expect(proof).not.toBe("browser-forged-proof");
      expect(finalBody).toMatchObject({
        metaMarketingDisabled: false,
        metaSubjectId: "subject-1234567890",
        metaFbp: "fb.1.1793400000000.123",
        metaFbc: "fb.1.1793400000000.click",
        sessionBinding: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      });
      expect(finalBody.clientIpAddress).toBe("203.0.113.7");
      expect(finalBody.clientUserAgent).toBe("forged-agent");
      if (operation === "oauth-registration") {
        expect(finalBody.registrationToken).toBe("registration-token");
      }
      expect(
        verifyMetaRegistrationContext(proof, operation, finalBody),
      ).toEqual({
        clientIpAddress: "1.1.1.1",
        clientUserAgent: USER_AGENT,
      });
      expect(response.headers.get(META_REGISTRATION_CONTEXT_HEADER)).toBeNull();
      const responseBody = await response.json();
      expect(responseBody).not.toHaveProperty("sessionBinding");
      expect(responseBody).not.toHaveProperty(META_REGISTRATION_CONTEXT_HEADER);
      expect(responseBody.user).toEqual({ id: "u1" });
      if (operation === "email-verify") {
        expect(responseBody.registrationCompleted).toBe(true);
        expect(mocks.cookies).toHaveBeenCalledWith(
          response,
          expect.objectContaining({ accessToken: "token" }),
          "email",
          finalBody.sessionBinding,
        );
      } else {
        expect(responseBody.next).toBe("/dashboard");
        expect(mocks.cookies).toHaveBeenCalledWith(
          response,
          expect.objectContaining({ accessToken: "token" }),
          "google",
          finalBody.sessionBinding,
        );
      }
      expect(JSON.stringify(responseBody)).not.toContain(PROOF_SECRET);
      expect(mocks.cookies).toHaveBeenCalledOnce();
    },
  );

  it("mantém signup funcional sem segredo e não cria proof do navegador", async () => {
    vi.stubEnv("META_ATTRIBUTION_TRUSTED_PROXY_CIDRS", "10.0.0.1/32");
    await verify(
      request("/api/auth/verify-login", { code: "synthetic-code" }, {
        "x-forwarded-for": "8.8.8.8, 10.0.0.1",
        "user-agent": USER_AGENT,
        [META_REGISTRATION_CONTEXT_HEADER]: "browser-proof",
      }),
    );

    expect(mocks.post).toHaveBeenCalledOnce();
    expect(proofFromCall(0)).toBeUndefined();
  });

  it("omite prova quando não há UA nem CIDR, embora o segredo esteja configurado", async () => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    await verify(
      request("/api/auth/verify-login", { code: "synthetic-code" }, {
        cookie: "orbmetrics_tracking_marketing=1",
      }),
    );
    expect(mocks.post).toHaveBeenCalledOnce();
    expect(proofFromCall(0)).toBeUndefined();
  });

  it("assina somente UA quando não há CIDR confiável", async () => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    const response = await verify(
      request("/api/auth/verify-login", { code: "synthetic-code" }, {
        "x-forwarded-for": "8.8.8.8, 10.0.0.1",
        "user-agent": USER_AGENT,
      }),
    );
    const body = registrationBodyFromCall(0);

    expect(response.status).toBe(200);
    expect(
      verifyMetaRegistrationContext(
        proofFromCall(0),
        "email-verify",
        body,
      ),
    ).toEqual({ clientUserAgent: USER_AGENT });
  });

  it("omits proof and keeps marketing opt-out when consent cookie is zero", async () => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    vi.stubEnv("META_ATTRIBUTION_TRUSTED_PROXY_CIDRS", "10.0.0.1/32");
    await verify(
      request(
        "/api/auth/verify-login",
        { code: "synthetic-code", metaMarketingDisabled: false },
        {
          cookie: `${COOKIES}; orbmetrics_tracking_marketing=0`,
          "x-forwarded-for": "8.8.8.8, 10.0.0.1",
          "user-agent": USER_AGENT,
        },
      ),
    );
    expect(registrationBodyFromCall(0).metaMarketingDisabled).toBe(true);
    expect(proofFromCall(0)).toBeUndefined();
  });

  it.each([
    ["invalid cookie values", "orbmetrics_cookie_subject=x; _fbp=bad; _fbc=bad"],
    ["malformed User-Agent", `${COOKIES}`],
  ])("omits invalid attribution values (%s) without breaking signup", async (label, cookie) => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    vi.stubEnv("META_ATTRIBUTION_TRUSTED_PROXY_CIDRS", "10.0.0.1/32");
    const headers: Record<string, string> = {
      cookie,
      "x-forwarded-for": "8.8.8.8, 10.0.0.1",
      "user-agent": USER_AGENT,
    };
    if (label === "malformed User-Agent") headers["user-agent"] = `bad\u0001agent`;
    const response = await verify(request("/api/auth/verify-login", { code: "synthetic-code" }, headers));
    expect(response.status).toBe(200);
    if (label === "malformed User-Agent") {
      expect(
        verifyMetaRegistrationContext(proofFromCall(0), "email-verify", registrationBodyFromCall(0)),
      ).toEqual({ clientIpAddress: "8.8.8.8" });
    } else {
      expect(registrationBodyFromCall(0).metaSubjectId).toBeUndefined();
      expect(registrationBodyFromCall(0).metaFbp).toBeUndefined();
      expect(registrationBodyFromCall(0).metaFbc).toBeUndefined();
    }
  });

  it("ignores a forged XFF prefix before the first untrusted hop and omits oversized UA", async () => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    vi.stubEnv("META_ATTRIBUTION_TRUSTED_PROXY_CIDRS", "10.0.0.1/32");
    await verify(
      request("/api/auth/verify-login", { code: "synthetic-code" }, {
        "x-forwarded-for": "8.8.8.8, 1.1.1.1, 10.0.0.1",
        "user-agent": "u".repeat(513),
      }),
    );
    expect(
      verifyMetaRegistrationContext(proofFromCall(0), "email-verify", registrationBodyFromCall(0)),
    ).toEqual({ clientIpAddress: "1.1.1.1" });
  });

  it("accepts a User-Agent at the 512-character boundary", async () => {
    vi.stubEnv("META_ATTRIBUTION_CONTEXT_SECRET", PROOF_SECRET);
    const userAgent = "u".repeat(512);
    await verify(
      request("/api/auth/verify-login", { code: "synthetic-code" }, {
        "user-agent": userAgent,
      }),
    );
    expect(
      verifyMetaRegistrationContext(
        proofFromCall(0),
        "email-verify",
        registrationBodyFromCall(0),
      ),
    ).toEqual({ clientUserAgent: userAgent });
  });

  it.each([
    ["verify", verify, "/api/auth/verify-login"],
    ["OAuth registration", complete, "/api/auth/oauth/registration"],
  ])("preserves existing API error response for %s", async (name, route, path) => {
    const apiError = { isAxiosError: true, response: { data: { error: "invalid code" }, status: 422 } };
    if (name === "OAuth registration") {
      mocks.post.mockResolvedValueOnce({ data: { provider: "GOOGLE" } });
      mocks.post.mockRejectedValueOnce(apiError);
    } else {
      mocks.post.mockRejectedValueOnce(apiError);
    }
    const response = await route(request(path, { code: "synthetic-code" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "invalid code" });
  });

  it.each([
    ["verify", verify, "/api/auth/verify-login"],
    ["OAuth registration", complete, "/api/auth/oauth/registration"],
  ])("preserves the origin rejection for %s", async (_name, route, path) => {
    mocks.origin.mockReturnValue(false);
    const response = await route(request(path, { code: "synthetic-code" }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Origem inválida" });
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
