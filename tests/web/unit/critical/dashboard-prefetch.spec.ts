import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "../../../../apps/web/proxy";
import { shouldRedirectToSubscription } from "../../../../apps/web/lib/subscription-access-navigation";

const origin = "https://orbmetrics.example";
const jwt = `header.${Buffer.from(JSON.stringify({ purpose: "user_access", exp: 4102444800 })).toString("base64url")}.signature`;

describe("dashboard prefetch route context", () => {
  for (const pathname of ["/dashboard/subscription", "/dashboard/settings", "/dashboard/suporte/ticket-1", "/dashboard/vendas"]) {
    for (const prefetch of [{ "next-router-prefetch": "1" }, { purpose: "prefetch" }]) {
      it(`runs proxy for ${pathname} with ${Object.keys(prefetch)[0]}`, async () => {
        expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: `${origin}${pathname}`, headers: prefetch })).toBe(true);
        const request = new NextRequest(`${origin}${pathname}`, {
          headers: { ...prefetch, cookie: `orbmetrics_token=${jwt}`, "x-pathname": "/dashboard" },
        });
        const response = await proxy(request);
        expect(response.headers.get("x-middleware-request-x-pathname")).toBe(pathname);
        expect(response.headers.get("location")).toBeNull();
        expect(shouldRedirectToSubscription(402, response.headers.get("x-middleware-request-x-pathname") ?? "")).toBe(pathname === "/dashboard/vendas");
      });
    }
  }
  it("still excludes API and static assets", () => {
    for (const path of ["/api/billing/me", "/_next/static/app.js", "/favicon.ico"]) {
      expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: `${origin}${path}` })).toBe(false);
    }
  });
});
