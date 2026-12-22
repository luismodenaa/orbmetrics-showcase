import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthService } from "@orbmetrics/api/auth/auth.service";
import { AuthController } from "@orbmetrics/api/auth/auth.controller";

function serviceWith(overrides: Record<string, unknown> = {}): AuthService {
  const service = Object.create(AuthService.prototype) as AuthService;
  Object.assign(service as object, {
    marketplaceAdsConnectionService: {
      getStatusForUser: async () => null,
      getStatusesForUser: async () => [],
      connectShopeeAds: async (...args: unknown[]) => args,
      disconnect: async () => undefined,
      recordSyncFailure: async () => undefined,
    },
    shopeeAdsOnboardingQueue: { enqueue: async () => undefined },
    logger: { warn: () => undefined },
    integrationsService: {
      resolve: () => ({
        ads: {
          isConfigured: () => true,
          getAuthorizationUrl: (state: string) =>
            `https://shopee.test/auth?state=${state}`,
        },
      }),
    },
    marketplaceAccountService: {
      findById: async () => ({
        id: "account-1",
        marketplace: "SHOPEE",
        isActive: true,
        actionRequiredReason: null,
        billingSuspendedAt: null,
      }),
    },
    issueMarketplaceAdsOAuthState: async () => "signed-state",
    consumeMarketplaceAdsOAuthState: async () => ({
      userId: "user-1",
      marketplaceAccountId: "account-1",
      authPurpose: "user_access",
    }),
    ...overrides,
  });
  return service;
}

describe("OAuth filho da Shopee Ads", () => {
  it("emite URL vinculada à conta sem reutilizar token ERP", async () => {
    const calls: unknown[][] = [];
    const service = serviceWith({
      marketplaceAdsConnectionService: {
        getStatusForUser: async (...args: unknown[]) => {
          calls.push(args);
          return null;
        },
      },
    });

    const url = await service.getMarketplaceAdsAuthorizationUrl(
      "user-1",
      "account-1",
      "user_access",
    );

    assert.equal(url, "https://shopee.test/auth?state=signed-state");
    assert.deepEqual(calls, [["user-1", "account-1"]]);
  });

  it("bloqueia suporte e configuração incompleta", async () => {
    const service = serviceWith();
    await assert.rejects(
      service.getMarketplaceAdsAuthorizationUrl(
        "user-1",
        "account-1",
        "support_access",
      ),
      /Modo suporte não pode iniciar conexão Shopee Ads/,
    );

    const unconfigured = serviceWith({
      integrationsService: {
        resolve: () => ({ ads: { isConfigured: () => false } }),
      },
    });
    await assert.rejects(
      unconfigured.getMarketplaceAdsAuthorizationUrl(
        "user-1",
        "account-1",
        "user_access",
      ),
      /Integração Shopee Ads não configurada/,
    );
  });

  it("não inicia OAuth Ads para conta base inelegível", async () => {
    for (const account of [
      null,
      { marketplace: "MERCADO_LIVRE", isActive: true },
      { marketplace: "SHOPEE", isActive: false },
      {
        marketplace: "SHOPEE",
        isActive: true,
        actionRequiredReason: "RECONNECT_REQUIRED",
      },
      {
        marketplace: "SHOPEE",
        isActive: true,
        billingSuspendedAt: new Date(),
      },
    ]) {
      const service = serviceWith({
        marketplaceAccountService: { findById: async () => account },
      });
      await assert.rejects(
        service.getMarketplaceAdsAuthorizationUrl(
          "user-1",
          "account-1",
          "user_access",
        ),
        /não está elegível/,
      );
    }
  });

  it("consome o state e conecta apenas a conta vinculada", async () => {
    const calls: unknown[][] = [];
    const enqueued: string[] = [];
    const service = serviceWith({
      marketplaceAdsConnectionService: {
        connectShopeeAds: async (...args: unknown[]) => {
          calls.push(args);
          return { isActive: true };
        },
      },
      shopeeAdsOnboardingQueue: {
        enqueue: async (accountId: string) => void enqueued.push(accountId),
      },
    });

    assert.deepEqual(
      await service.connectMarketplaceAds("state", "code", "shop-1"),
      { isActive: true },
    );
    assert.deepEqual(calls, [["account-1", "code", { shopId: "shop-1" }]]);
    assert.deepEqual(enqueued, ["account-1"]);
  });

  it("emite state assinado, persiste somente o vínculo e consome uma única vez", async () => {
    const cache = new Map<string, string>();
    let signedPayload: Record<string, unknown> | null = null;
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service as object, {
      cacheService: {
        setIfAbsentRaw: async (key: string, value: string) => {
          if (cache.has(key)) return false;
          cache.set(key, value);
          return true;
        },
        get: async (key: string) => cache.get(key) ?? null,
        deleteIfMatchesRaw: async (key: string, raw: string) => {
          if (cache.get(key) !== raw) return false;
          cache.delete(key);
          return true;
        },
      },
      jwtService: {
        sign: (payload: Record<string, unknown>) => {
          signedPayload = payload;
          return "signed-state";
        },
        verify: () => signedPayload,
      },
    });
    const internals = service as unknown as {
      issueMarketplaceAdsOAuthState(
        userId: string,
        accountId: string,
      ): Promise<string>;
      consumeMarketplaceAdsOAuthState(
        state: string,
      ): Promise<Record<string, unknown>>;
    };

    assert.equal(
      await internals.issueMarketplaceAdsOAuthState("user-1", "account-1"),
      "signed-state",
    );
    assert.equal(signedPayload?.purpose, "marketplace_ads_oauth");
    const raw = [...cache.values()][0] ?? "";
    const decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    assert.deepEqual(decoded, {
      userId: "user-1",
      marketplaceAccountId: "account-1",
      authPurpose: "user_access",
    });
    assert.deepEqual(
      await internals.consumeMarketplaceAdsOAuthState("signed-state"),
      decoded,
    );
    await assert.rejects(
      internals.consumeMarketplaceAdsOAuthState("signed-state"),
      /expirado ou já utilizado/,
    );
  });

  it("rejeita state adulterado, finalidade incorreta e colisão de emissão", async () => {
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service as object, {
      cacheService: { setIfAbsentRaw: async () => false },
      jwtService: {
        sign: () => "state",
        verify: () => ({ purpose: "marketplace_oauth" }),
      },
    });
    const internals = service as unknown as {
      issueMarketplaceAdsOAuthState(
        userId: string,
        accountId: string,
      ): Promise<string>;
      consumeMarketplaceAdsOAuthState(state: string): Promise<unknown>;
    };
    await assert.rejects(
      internals.issueMarketplaceAdsOAuthState("user-1", "account-1"),
      /Não foi possível iniciar a autorização Ads/,
    );
    await assert.rejects(
      internals.consumeMarketplaceAdsOAuthState("wrong-purpose"),
      /State OAuth Ads inválido/,
    );

    Object.assign(service as object, {
      jwtService: {
        verify: () => {
          throw new Error("invalid signature");
        },
      },
    });
    await assert.rejects(
      internals.consumeMarketplaceAdsOAuthState("tampered"),
      /inválido ou expirado/,
    );
  });

  it("consulta individual e bulk e preserva o bloqueio de suporte", async () => {
    const calls: unknown[][] = [];
    const service = serviceWith({
      marketplaceAdsConnectionService: {
        getStatusForUser: async (...args: unknown[]) => {
          calls.push(args);
          return { isActive: true };
        },
        getStatusesForUser: async (...args: unknown[]) => {
          calls.push(args);
          return [{ marketplaceAccountId: "account-1" }];
        },
        disconnect: async (...args: unknown[]) => void calls.push(args),
      },
    });
    assert.deepEqual(
      await service.getMarketplaceAdsStatus(
        "user-1",
        "account-1",
        "user_access",
      ),
      { isActive: true },
    );
    assert.deepEqual(
      await service.getMarketplaceAdsConnections("user-1", "user_access"),
      [{ marketplaceAccountId: "account-1" }],
    );
    await service.disconnectMarketplaceAds(
      "user-1",
      "account-1",
      "user_access",
    );
    assert.deepEqual(calls, [
      ["user-1", "account-1"],
      ["user-1"],
      ["user-1", "account-1"],
    ]);
    await assert.rejects(
      service.getMarketplaceAdsStatus("user-1", "account-1", "support_access"),
      /Modo suporte/,
    );
    await assert.rejects(
      service.getMarketplaceAdsConnections("user-1", "support_access"),
      /Modo suporte/,
    );
    await assert.rejects(
      service.disconnectMarketplaceAds("user-1", "account-1", "admin_access"),
      /Modo suporte/,
    );
  });

  it("expõe URL, callback, status, bulk e desconexão somente para Shopee", async () => {
    const calls: unknown[][] = [];
    const controller = new AuthController({
      getMarketplaceAdsAuthorizationUrl: async (...args: unknown[]) => {
        calls.push(args);
        return "https://shopee.test/auth";
      },
      completeMarketplaceAdsCallback: async (...args: unknown[]) => {
        calls.push(args);
        return {
          connectionSurface: "ADS",
          connectionResult: "SUCCESS",
          connectionReason: "CONNECTED",
          marketplace: "SHOPEE",
          marketplaceAccountId: "account-1",
        };
      },
      getMarketplaceAdsStatus: async (...args: unknown[]) => {
        calls.push(args);
        return { isActive: true };
      },
      getMarketplaceAdsConnections: async (...args: unknown[]) => {
        calls.push(args);
        return [{ marketplaceAccountId: "account-1" }];
      },
      disconnectMarketplaceAds: async (...args: unknown[]) =>
        void calls.push(args),
    } as never);
    const request = {
      user: { id: "user-1", authPurpose: "user_access" as const },
    };
    const dto = { marketplaceAccountId: "account-1" };

    assert.deepEqual(
      await controller.getMarketplaceAdsUrl("shopee", dto, request),
      { authUrl: "https://shopee.test/auth" },
    );
    assert.deepEqual(
      await controller.getMarketplaceAdsStatus("SHOPEE", dto, request),
      { isActive: true },
    );
    assert.deepEqual(
      await controller.getMarketplaceAdsConnections("SHOPEE", request),
      [{ marketplaceAccountId: "account-1" }],
    );
    await controller.disconnectMarketplaceAds("SHOPEE", dto, request);

    const redirects: string[] = [];
    const reply = { redirect: (url: string) => void redirects.push(url) };
    await controller.marketplaceAdsCallback(
      "SHOPEE",
      "code-1",
      "state-1",
      "shop-1",
      reply as never,
    );
    const redirect = new URL(redirects[0] ?? "");
    assert.equal(redirect.pathname, "/dashboard/marketplaces");
    assert.deepEqual(Object.fromEntries(redirect.searchParams), {
      connectionSurface: "ADS",
      connectionResult: "SUCCESS",
      connectionReason: "CONNECTED",
      marketplace: "SHOPEE",
      marketplaceAccountId: "account-1",
    });
    assert.deepEqual(calls, [
      ["user-1", "account-1", "user_access"],
      ["user-1", "account-1", "user_access"],
      ["user-1", "user_access"],
      ["user-1", "account-1", "user_access"],
      [
        {
          state: "state-1",
          code: "code-1",
          shopId: "shop-1",
          providerError: undefined,
        },
      ],
    ]);

    assert.throws(
      () => controller.getMarketplaceAdsStatus("MERCADO_LIVRE", dto, request),
      /apenas para Shopee/,
    );
    assert.throws(
      () => controller.getMarketplaceAdsConnections("MERCADO_LIVRE", request),
      /apenas para Shopee/,
    );
    for (const operation of [
      () => controller.getMarketplaceAdsUrl("MERCADO_LIVRE", dto, request),
      () => controller.disconnectMarketplaceAds("MERCADO_LIVRE", dto, request),
      () =>
        controller.marketplaceAdsCallback(
          "MERCADO_LIVRE",
          "code",
          "state",
          "shop",
          reply as never,
        ),
    ]) {
      await assert.rejects(operation, /apenas para Shopee/);
    }
  });

  it("redireciona callback Ads inválido sem refletir parâmetros sensíveis", async () => {
    const received: unknown[] = [];
    const controller = new AuthController({
      completeMarketplaceAdsCallback: async (input: unknown) => {
        received.push(input);
        return {
          connectionSurface: "ADS",
          connectionResult: "ERROR",
          connectionReason: "STATE_EXPIRED",
          marketplace: "SHOPEE",
        };
      },
    } as never);
    const redirects: string[] = [];
    const reply = { redirect: (url: string) => void redirects.push(url) };
    await controller.marketplaceAdsCallback(
      "SHOPEE",
      "provider-code-secret",
      undefined,
      "wrong-shop",
      reply as never,
      {
        error: "access_denied",
        error_description: "raw provider payload",
        access_token: "token-secret",
      },
    );
    assert.deepEqual(received, [
      {
        state: undefined,
        code: "provider-code-secret",
        shopId: "wrong-shop",
        providerError: "access_denied",
      },
    ]);
    const redirect = redirects[0] ?? "";
    assert.match(redirect, /connectionReason=STATE_EXPIRED/);
    assert.doesNotMatch(
      redirect,
      /provider-code-secret|wrong-shop|raw|token-secret/,
    );

    await controller.marketplaceAdsCallback(
      "SHOPEE",
      undefined,
      undefined,
      undefined,
      reply as never,
      { error: ["access_denied", "ignored"] },
    );
    assert.equal(
      (received[1] as { providerError?: string }).providerError,
      "access_denied",
    );
  });
});
