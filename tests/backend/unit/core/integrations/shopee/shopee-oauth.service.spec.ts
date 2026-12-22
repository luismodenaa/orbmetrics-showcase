import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ShopeeOAuthService } from "@orbmetrics/core/integrations/shopee/shopee-oauth.service";
import { ShopeeRateLimitError } from "@orbmetrics/core/integrations/shopee/errors/shopee-rate-limit.error";

const previous = {
  partnerId: process.env.SHOPEE_PARTNER_ID,
  partnerKey: process.env.SHOPEE_PARTNER_KEY,
  redirect: process.env.SHOPEE_REDIRECT_URI,
  baseUrl: process.env.SHOPEE_API_BASE_URL,
};

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

function createService(handler: (body: any, context: any) => any = () => ({ access_token: "access", refresh_token: "refresh", expire_in: 3600, shop_id: 123 })) {
  const requests: any[] = [];
  const throttles: any[] = [];
  const accounts = { findById: async () => ({ externalId: "456" }) };
  const proxy = { post: async (url: string, body: any, config: any, context: any) => {
    requests.push({ url, body, config, context });
    return { data: await handler(body, context) };
  } };
  const limiter = { throttle: async (...args: any[]) => throttles.push(args) };
  return { service: new ShopeeOAuthService(proxy as never, limiter as never, accounts as never), requests, throttles, accounts };
}

describe("ShopeeOAuthService", () => {
  before(() => {
    process.env.SHOPEE_PARTNER_ID = "123";
    process.env.SHOPEE_PARTNER_KEY = "secret";
    process.env.SHOPEE_REDIRECT_URI = "https://app.test/oauth/shopee?source=connect";
    process.env.SHOPEE_API_BASE_URL = "https://partner.test///";
  });

  after(() => {
    for (const [key, value] of [
      ["SHOPEE_PARTNER_ID", previous.partnerId], ["SHOPEE_PARTNER_KEY", previous.partnerKey],
      ["SHOPEE_REDIRECT_URI", previous.redirect], ["SHOPEE_API_BASE_URL", previous.baseUrl],
    ] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  it("gera URL assinada preservando query e incluindo state", () => {
    const { service } = createService();
    const url = new URL(service.getAuthorizationUrl("state value", "ignored"));
    assert.equal(`${url.origin}${url.pathname}`, "https://partner.test/api/v2/shop/auth_partner");
    assert.equal(url.searchParams.get("partner_id"), "123");
    assert.equal(url.searchParams.get("sign")?.length, 64);
    const redirect = new URL(url.searchParams.get("redirect")!);
    assert.equal(redirect.searchParams.get("source"), "connect");
    assert.equal(redirect.searchParams.get("state"), "state value");
  });

  it("troca código usando shop do contexto ou query simples/lista", async () => {
    const { service, requests, throttles } = createService((_body) => ({ access_token: "a", refresh_token: "r", expire_in: 10, shop_id_list: [789] }));
    const direct = await service.exchangeCodeForTokens("code", "verifier", { shopId: "456" } as never);
    const query = await service.exchangeCodeForTokens("code", "verifier", { query: { shop_id: "456" } } as never);
    const list = await service.exchangeCodeForTokens("code", "verifier", { query: { shop_id: ["456", "ignored"] } } as never);
    assert.deepEqual([direct.externalUserId, query.externalUserId, list.externalUserId], ["789", "789", "789"]);
    assert.deepEqual(throttles[0], ["oauth:456", "auth"]);
    assert.equal(requests[0].body.partner_id, 123);
    assert.equal(requests[0].context.requestName, "oauth_exchange_code");
  });

  it("recusa callback sem shop numérico", async () => {
    const { service } = createService();
    for (const context of [undefined, { shopId: "abc" }, { query: { shop_id: [] } }]) {
      await assert.rejects(service.exchangeCodeForTokens("c", "v", context as never), (error) => statusOf(error) === 400);
    }
  });

  it("renova com shop explícito ou resolvido pela conta", async () => {
    const { service, requests, throttles } = createService(() => ({ access_token: "a", refresh_token: "r", expire_in: 60 }));
    assert.equal((await service.refreshAccessToken("token", "account", "999")).externalUserId, "999");
    assert.equal((await service.refreshAccessToken("token", "account")).externalUserId, "456");
    assert.deepEqual(throttles, [["account", "auth"], ["account", "auth"]]);
    assert.equal(requests[1].body.shop_id, 456);
  });

  it("exige conta válida quando refresh não recebe shop", async () => {
    const { service, accounts } = createService();
    await assert.rejects(service.refreshAccessToken("token"), (error) => statusOf(error) === 400);
    accounts.findById = async () => null as never;
    await assert.rejects(service.refreshAccessToken("token", "missing"), (error) => statusOf(error) === 400);
  });

  it("valida campos obrigatórios e resolve fallback de shop", async () => {
    const cases = [
      { body: {}, message: /incompleta/ },
      { body: { access_token: "a", refresh_token: "r", expire_in: 10, shop_id: 0, shop_id_list: [] }, message: /sem shop_id/ },
    ];
    for (const entry of cases) {
      const { service } = createService(() => entry.body);
      await assert.rejects(service.refreshAccessToken("token", "account", "0"), entry.message);
    }
    const { service } = createService(() => ({ access_token: "a", refresh_token: "r", expire_in: 10, merchant_id: 55 }));
    assert.equal((await service.refreshAccessToken("token", "account", "777")).externalUserId, "777");
  });

  it("classifica envelopes de rate limit, autenticação e gateway", async () => {
    for (const [providerError, expected] of [
      ["error_rate_limit", ShopeeRateLimitError], ["error_limit", ShopeeRateLimitError],
      ["error_auth", 401], ["error_api_permission", 401], ["error_partner_key_expired", 401],
      ["unknown", 502],
    ] as const) {
      const { service } = createService(() => ({ error: providerError, message: "provider" }));
      await assert.rejects(service.refreshAccessToken("token", "account", "1"), (error) => {
        if (typeof expected === "number") assert.equal(statusOf(error), expected);
        else assert.equal(error instanceof expected, true);
        return true;
      });
    }
  });

  it("converte HTTP 429 e preserva outros erros de transporte", async () => {
    const rateLimit = Object.assign(new Error("429"), { isAxiosError: true, response: { status: 429 } });
    const unavailable = Object.assign(new Error("503"), { isAxiosError: true, response: { status: 503 } });
    const first = createService(() => { throw rateLimit; });
    await assert.rejects(first.service.refreshAccessToken("t", "a", "1"), (error) => error instanceof ShopeeRateLimitError);
    const second = createService(() => { throw unavailable; });
    await assert.rejects(second.service.refreshAccessToken("t", "a", "1"), (error) => error === unavailable);
  });

  it("valida configuração obrigatória e usa base padrão", () => {
    const { service } = createService();
    const saved = { id: process.env.SHOPEE_PARTNER_ID, key: process.env.SHOPEE_PARTNER_KEY, redirect: process.env.SHOPEE_REDIRECT_URI, base: process.env.SHOPEE_API_BASE_URL };
    try {
      delete process.env.SHOPEE_PARTNER_ID;
      assert.throws(() => service.getAuthorizationUrl("s", "v"), (error) => statusOf(error) === 400);
      process.env.SHOPEE_PARTNER_ID = "123"; delete process.env.SHOPEE_PARTNER_KEY;
      assert.throws(() => service.getAuthorizationUrl("s", "v"), (error) => statusOf(error) === 400);
      process.env.SHOPEE_PARTNER_KEY = "key"; delete process.env.SHOPEE_REDIRECT_URI;
      assert.throws(() => service.getAuthorizationUrl("s", "v"), (error) => statusOf(error) === 400);
      process.env.SHOPEE_REDIRECT_URI = "https://app.test/callback"; delete process.env.SHOPEE_API_BASE_URL;
      assert.equal(service.getAuthorizationUrl("s", "v").startsWith("https://openplatform.shopee.com.br"), true);
    } finally {
      process.env.SHOPEE_PARTNER_ID = saved.id!; process.env.SHOPEE_PARTNER_KEY = saved.key!;
      process.env.SHOPEE_REDIRECT_URI = saved.redirect!; process.env.SHOPEE_API_BASE_URL = saved.base!;
    }
  });
});
