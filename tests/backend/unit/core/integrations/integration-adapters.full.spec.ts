import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MercadoLivreIntegration } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre.integration";
import { ShopeeIntegration } from "@orbmetrics/core/integrations/shopee/shopee.integration";
import { MercadoLivreOAuthService } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre-oauth.service";
import { ShopeeRateLimiter } from "@orbmetrics/core/integrations/shopee/shopee-rate-limiter";

function recordingProxy(calls: any[]) {
  return new Proxy({}, { get: (_target, property: string) => (...args: any[]) => {
    calls.push({ property, args });
    if (property === "getValidToken") return Promise.resolve("valid-token");
    if (property === "getAuthorizationUrl") return "authorization-url";
    return Promise.resolve({ property, args });
  } });
}

async function invokeDelegates(integration: any, unsupported: Set<string> = new Set()) {
  const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(integration))
    .filter((name) => name !== "constructor" && typeof integration[name] === "function");
  for (const name of methods) {
    const operation = Promise.resolve().then(() => integration[name](
      "arg-1", "arg-2", "arg-3", 0, "arg-5", "arg-6",
    ));
    if (unsupported.has(name)) await assert.rejects(operation);
    else await operation;
  }
  return methods;
}

describe("adapters IMarketplaceIntegration", () => {
  it("Mercado Livre delega toda a superfície e normaliza status de busca", async () => {
    const oauthCalls: any[] = []; const apiCalls: any[] = [];
    const integration = new MercadoLivreIntegration(recordingProxy(oauthCalls) as never, recordingProxy(apiCalls) as never);
    const methods = await invokeDelegates(integration);
    await integration.searchItemsPage("t", "seller", "active", 0);
    await integration.searchItemsPage("t", "seller", "banned", 0);
    assert.equal(methods.length > 30, true);
    assert.equal(integration.marketplace, "MERCADO_LIVRE");
    assert.equal(integration.capabilities.shippingCostMonitoring, true);
    const searches = apiCalls.filter((call) => call.property === "searchItemsPage");
    assert.equal(searches[searches.length - 2].args[2], "active");
    assert.equal(searches[searches.length - 1].args[2], undefined);
    assert.equal(apiCalls.filter((call) => call.property === "getValidToken").length >= 3, true);
  });

  it("Shopee delega toda a superfície e mantém frete explicitamente indisponível", async () => {
    const oauthCalls: any[] = []; const apiCalls: any[] = [];
    const integration = new ShopeeIntegration(recordingProxy(oauthCalls) as never, recordingProxy(apiCalls) as never);
    const methods = await invokeDelegates(integration, new Set(["getShipmentEvidence"]));
    assert.equal(methods.length > 30, true);
    assert.equal(integration.marketplace, "SHOPEE");
    assert.equal(integration.capabilities.shippingCostMonitoring, false);
    assert.equal(oauthCalls.some((call) => call.property === "exchangeCodeForTokens"), true);
    assert.equal(apiCalls.some((call) => call.property === "searchPostPurchaseClaims"), true);
  });
});

describe("MercadoLivreOAuthService", () => {
  const previous = { id: process.env.ML_CLIENT_ID, secret: process.env.ML_CLIENT_SECRET, redirect: process.env.ML_REDIRECT_URI };
  before(() => { process.env.ML_CLIENT_ID = "client"; process.env.ML_CLIENT_SECRET = "secret"; process.env.ML_REDIRECT_URI = "https://app.test/callback"; });
  after(() => {
    for (const [key, value] of [["ML_CLIENT_ID", previous.id], ["ML_CLIENT_SECRET", previous.secret], ["ML_REDIRECT_URI", previous.redirect]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  it("gera autorização e troca/renova tokens com contexto de auditoria", async () => {
    const calls: any[] = [];
    const proxy = { post: async (...args: any[]) => { calls.push(args); return { data: { access_token: "a", refresh_token: "r", expires_in: 3600, user_id: 123 } }; } };
    const service = new MercadoLivreOAuthService(proxy as never);
    const url = new URL(service.getAuthorizationUrl("state", "challenge"));
    assert.equal(url.searchParams.get("scope"), "offline_access read write");
    assert.equal((await service.exchangeCodeForTokens("code", "verifier", "account")).externalUserId, "123");
    assert.equal((await service.refreshAccessToken("refresh", "account")).accessToken, "a");
    assert.equal(calls[0][3].requestName, "oauth_exchange_code");
    assert.equal(calls[1][3].requestName, "oauth_refresh_token");
  });

  it("traduz erro da troca e preserva AxiosError no refresh", async () => {
    const provider = Object.assign(new Error("provider"), { isAxiosError: true, response: { data: { message: "inválido" } } });
    const exchange = new MercadoLivreOAuthService({ post: async () => { throw provider; } } as never);
    await assert.rejects(exchange.exchangeCodeForTokens("c", "v"), /inválido/);
    await assert.rejects(exchange.refreshAccessToken("r"), (error) => error === provider);
    const generic = new MercadoLivreOAuthService({ post: async () => { throw "offline"; } } as never);
    await assert.rejects(generic.exchangeCodeForTokens("c", "v"), /Falha ao trocar/);
    await assert.rejects(generic.refreshAccessToken("r"), /Falha ao renovar/);
  });
});

describe("ShopeeRateLimiter", () => {
  it("adquire os três buckets usando defaults e overrides válidos/inválidos", async () => {
    const calls: any[] = [];
    const limiter = new ShopeeRateLimiter({ incr: async (...args: any[]) => { calls.push(args); return 1; } } as never);
    const saved = { global: process.env.SHOPEE_RATE_LIMIT_GLOBAL_MS, account: process.env.SHOPEE_RATE_LIMIT_ACCOUNT_MS, auth: process.env.SHOPEE_RATE_LIMIT_AUTH_MS };
    try {
      delete process.env.SHOPEE_RATE_LIMIT_GLOBAL_MS; process.env.SHOPEE_RATE_LIMIT_ACCOUNT_MS = "invalid"; process.env.SHOPEE_RATE_LIMIT_AUTH_MS = "250";
      await limiter.throttle("account", "auth");
      assert.deepEqual(calls.map((call) => call[1]), [2, 2, 2]);
      process.env.SHOPEE_RATE_LIMIT_GLOBAL_MS = "100"; process.env.SHOPEE_RATE_LIMIT_ACCOUNT_MS = "200";
      await limiter.throttle("account", "shop");
      assert.equal(calls.length, 6);
    } finally {
      for (const [key, value] of [["SHOPEE_RATE_LIMIT_GLOBAL_MS", saved.global], ["SHOPEE_RATE_LIMIT_ACCOUNT_MS", saved.account], ["SHOPEE_RATE_LIMIT_AUTH_MS", saved.auth]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});
