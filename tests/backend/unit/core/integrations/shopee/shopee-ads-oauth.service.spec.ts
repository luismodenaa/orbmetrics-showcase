import * as assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import axios from "axios";
import { ShopeeAdsOAuthService } from "@orbmetrics/core/integrations/shopee/shopee-ads-oauth.service";
import { ShopeeAdsRateLimitError } from "@orbmetrics/core/integrations/shopee/errors/shopee-ads-rate-limit.error";
import {
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "@orbmetrics/core/integrations/shopee/errors/shopee-ads-api.error";

const previous = {
  id: process.env.SHOPEE_ADS_PARTNER_ID,
  key: process.env.SHOPEE_ADS_PARTNER_KEY,
  redirect: process.env.SHOPEE_ADS_REDIRECT_URI,
  base: process.env.SHOPEE_API_BASE_URL,
};

function setup(
  overrides: {
    account?: Record<string, unknown> | null;
    connection?: Record<string, unknown> | null;
    claim?: boolean;
  } = {},
) {
  const account =
    overrides.account === undefined
      ? {
          id: "account-1",
          marketplace: "SHOPEE",
          externalId: "321",
          isActive: true,
          actionRequiredReason: null,
          billingSuspendedAt: null,
        }
      : overrides.account;
  let connection = overrides.connection ?? null;
  const upserts: unknown[] = [];
  const updates: unknown[] = [];
  const accounts = { findById: async () => account };
  const connections = {
    findByMarketplaceAccountId: async () => connection,
    upsertCredentials: async (data: Record<string, unknown>) => {
      upserts.push(data);
      connection = {
        ...data,
        isActive: true,
        tokenStatus: "healthy",
        permissionStatus: "pending",
      };
      return connection;
    },
    tryClaimTokenRefresh: async () => overrides.claim ?? true,
    update: async (_id: string, data: Record<string, unknown>) => {
      updates.push(data);
      connection = { ...connection, ...data };
      return connection;
    },
  };
  const throttles: unknown[] = [];
  const limiter = {
    throttle: async (...args: unknown[]) => throttles.push(args),
  };
  return {
    service: new ShopeeAdsOAuthService(
      limiter as never,
      accounts as never,
      connections as never,
    ),
    upserts,
    updates,
    throttles,
  };
}

describe("ShopeeAdsOAuthService", () => {
  before(() => {
    process.env.SHOPEE_ADS_PARTNER_ID = "123";
    process.env.SHOPEE_ADS_PARTNER_KEY = "secret";
    process.env.SHOPEE_ADS_REDIRECT_URI =
      "https://app.test/ads/callback?source=ads";
    process.env.SHOPEE_API_BASE_URL = "https://partner.test///";
  });

  after(() => {
    mock.restoreAll();
    for (const [key, value] of Object.entries(previous)) {
      const envName =
        key === "id"
          ? "SHOPEE_ADS_PARTNER_ID"
          : key === "key"
            ? "SHOPEE_ADS_PARTNER_KEY"
            : key === "redirect"
              ? "SHOPEE_ADS_REDIRECT_URI"
              : "SHOPEE_API_BASE_URL";
      if (value === undefined) delete process.env[envName];
      else process.env[envName] = value;
    }
  });

  it("gera URL oficial assinada e persiste troca somente para o mesmo shop", async () => {
    const { service, upserts, throttles } = setup();
    const authUrl = new URL(service.getAuthorizationUrl("state-value"));
    assert.equal(authUrl.pathname, "/api/v2/shop/auth_partner");
    assert.equal(authUrl.searchParams.get("partner_id"), "123");
    assert.equal(authUrl.searchParams.get("sign")?.length, 64);
    assert.equal(
      new URL(authUrl.searchParams.get("redirect")!).searchParams.get("state"),
      "state-value",
    );

    const post = mock.method(axios, "post", async (_url, body, config) => {
      assert.deepEqual(body, { code: "code", partner_id: 123, shop_id: 321 });
      assert.equal(
        (config as { params: Record<string, unknown> }).params.sign.toString()
          .length,
        64,
      );
      return {
        data: {
          access_token: "ads-access",
          refresh_token: "ads-refresh",
          expire_in: 3600,
          shop_id: 321,
        },
      } as never;
    });
    const status = await service.exchangeCodeForTokens("code", {
      marketplaceAccountId: "account-1",
      shopId: "321",
    });
    assert.equal(status.externalShopId, "321");
    assert.equal(upserts.length, 1);
    assert.deepEqual(throttles[0], ["account-1", "123", "getAccessToken"]);
    post.mock.restore();
  });

  it("rejeita shop divergente antes e depois do provider", async () => {
    const first = setup();
    await assert.rejects(
      first.service.exchangeCodeForTokens("code", {
        marketplaceAccountId: "account-1",
        shopId: "999",
      }),
      /não corresponde/,
    );

    const second = setup();
    const post = mock.method(
      axios,
      "post",
      async () =>
        ({
          data: {
            access_token: "a",
            refresh_token: "r",
            expire_in: 60,
            shop_id: 999,
          },
        }) as never,
    );
    await assert.rejects(
      second.service.exchangeCodeForTokens("code", {
        marketplaceAccountId: "account-1",
        shopId: "321",
      }),
      /não corresponde/,
    );
    assert.equal(second.upserts.length, 0);
    post.mock.restore();
  });

  it("aguarda refresh concorrente e não faz segunda chamada", async () => {
    let calls = 0;
    const refreshed = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "new-access",
      refreshToken: "new-refresh",
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      isRefreshing: false,
      isActive: true,
      tokenStatus: "healthy",
    };
    const connections = {
      findByMarketplaceAccountId: async () => {
        calls += 1;
        return calls === 1
          ? {
              ...refreshed,
              accessToken: "old",
              tokenExpiresAt: new Date(0),
              isRefreshing: true,
            }
          : refreshed;
      },
    };
    const service = new ShopeeAdsOAuthService(
      { throttle: async () => undefined } as never,
      { findById: async () => null } as never,
      connections as never,
    );
    assert.equal(await service.getValidToken("account-1"), "new-access");
    assert.equal(calls, 2);
  });

  it("preserva identidade de HTTP 429", async () => {
    const connection = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "old",
      refreshToken: "refresh",
      tokenExpiresAt: new Date(0),
      isRefreshing: false,
      isActive: true,
      tokenStatus: "healthy",
    };
    const { service } = setup({ connection });
    const post = mock.method(axios, "post", async () => {
      throw Object.assign(new Error("limited"), {
        isAxiosError: true,
        response: { status: 429 },
      });
    });
    await assert.rejects(
      service.refreshAccessToken("account-1"),
      (error) => error instanceof ShopeeAdsRateLimitError,
    );
    post.mock.restore();
  });

  it("invalida somente credencial expirada e preserva conexão em falha de permissão", async () => {
    const connection = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "old",
      refreshToken: "refresh",
      tokenExpiresAt: new Date(0),
      isRefreshing: false,
      isActive: true,
      tokenStatus: "healthy",
    };
    for (const [providerCode, expectedInvalid] of [
      ["error_api_permission", false],
      ["error_partner_key_expired", false],
      ["error_auth", true],
    ] as const) {
      const fixture = setup({ connection: { ...connection } });
      const post = mock.method(axios, "post", async () => ({
        data: { error: providerCode },
      }) as never);
      await assert.rejects(
        fixture.service.refreshAccessToken("account-1"),
        (error) => error instanceof ShopeeAdsAuthenticationError,
      );
      const lastUpdate = fixture.updates[
        fixture.updates.length - 1
      ] as Record<string, unknown>;
      assert.equal(lastUpdate.isRefreshing, false);
      assert.equal(lastUpdate.isActive, expectedInvalid ? false : undefined);
      assert.equal(
        lastUpdate.tokenStatus,
        expectedInvalid ? "invalid" : undefined,
      );
      post.mock.restore();
    }
  });

  it("reutiliza token saudável e renova token expirado com claim exclusivo", async () => {
    const healthy = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "healthy",
      refreshToken: "refresh",
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      isRefreshing: false,
      isActive: true,
      tokenStatus: "healthy",
      permissionStatus: "verified",
    };
    assert.equal(
      await setup({ connection: healthy }).service.getValidToken("account-1"),
      "healthy",
    );

    const expired = { ...healthy, tokenExpiresAt: new Date(0) };
    const refreshed = setup({ connection: expired, claim: true });
    const post = mock.method(axios, "post", async (_url, body) => {
      assert.deepEqual(body, {
        partner_id: 123,
        refresh_token: "refresh",
        shop_id: 321,
      });
      return {
        data: {
          access_token: "new-access",
          refresh_token: "new-refresh",
          expire_in: 3600,
          shop_id_list: [321],
        },
      } as never;
    });
    assert.equal(
      await refreshed.service.getValidToken("account-1"),
      "new-access",
    );
    assert.equal(
      (refreshed.updates[0] as Record<string, unknown>).tokenStatus,
      "healthy",
    );
    post.mock.restore();
  });

  it("rejeita conexão ausente, inativa e conta base inativa", async () => {
    await assert.rejects(
      setup().service.getValidToken("missing"),
      /não encontrada/,
    );
    await assert.rejects(
      setup({
        connection: {
          isActive: false,
          tokenStatus: "invalid",
          tokenExpiresAt: new Date(0),
        },
      }).service.getValidToken("account-1"),
      /ADS_CONNECTION_INACTIVE/,
    );
    await assert.rejects(
      setup({
        account: { marketplace: "SHOPEE", externalId: "321", isActive: false },
      }).service.exchangeCodeForTokens("code", {
        marketplaceAccountId: "account-1",
        shopId: "321",
      }),
      /inativa/,
    );
    for (const account of [
      {
        marketplace: "SHOPEE",
        externalId: "321",
        isActive: true,
        actionRequiredReason: "RECONNECT_REQUIRED",
      },
      {
        marketplace: "SHOPEE",
        externalId: "321",
        isActive: true,
        billingSuspendedAt: new Date(),
      },
    ]) {
      await assert.rejects(
        setup({ account }).service.exchangeCodeForTokens("code", {
          marketplaceAccountId: "account-1",
          shopId: "321",
        }),
        /inativa/,
      );
    }
  });

  it("valida configuração, conta e respostas de token defensivamente", async () => {
    const { service } = setup();
    const subject = service as unknown as {
      unwrapTokens(body: Record<string, unknown>, endpoint: string, fallback: string): Record<string, unknown>;
      throwEnvelopeError(code: string | undefined, endpoint: string): void;
      throwTypedTransportError(error: unknown, endpoint: string): never;
      safeErrorCode(error: unknown): string;
      permissionStatus(value: string): string;
      baseUrl(): string;
    };

    assert.equal(service.isConfigured(), true);
    const savedId = process.env.SHOPEE_ADS_PARTNER_ID;
    const savedKey = process.env.SHOPEE_ADS_PARTNER_KEY;
    const savedRedirect = process.env.SHOPEE_ADS_REDIRECT_URI;
    const savedBase = process.env.SHOPEE_API_BASE_URL;
    delete process.env.SHOPEE_ADS_PARTNER_ID;
    assert.equal(service.isConfigured(), false);
    assert.throws(() => service.getAuthorizationUrl("state"), /PARTNER_ID/);
    process.env.SHOPEE_ADS_PARTNER_ID = savedId ?? "123";
    delete process.env.SHOPEE_ADS_PARTNER_KEY;
    assert.equal(service.isConfigured(), false);
    assert.throws(() => service.getAuthorizationUrl("state"), /PARTNER_KEY/);
    process.env.SHOPEE_ADS_PARTNER_KEY = savedKey ?? "secret";
    delete process.env.SHOPEE_ADS_REDIRECT_URI;
    assert.equal(service.isConfigured(), false);
    assert.throws(() => service.getAuthorizationUrl("state"), /REDIRECT_URI/);
    process.env.SHOPEE_ADS_REDIRECT_URI = savedRedirect ?? "https://app.test/callback";
    delete process.env.SHOPEE_API_BASE_URL;
    assert.match(subject.baseUrl(), /^https:\/\//);
    if (savedBase === undefined) delete process.env.SHOPEE_API_BASE_URL;
    else process.env.SHOPEE_API_BASE_URL = savedBase;

    assert.throws(
      () => subject.unwrapTokens({}, "getAccessToken", "321"),
      /INCOMPLETE_TOKEN_RESPONSE/,
    );
    assert.deepEqual(
      subject.unwrapTokens(
        { access_token: "a", refresh_token: "r", expire_in: 60 },
        "getAccessToken",
        "321",
      ),
      { accessToken: "a", refreshToken: "r", expiresIn: 60, shopId: "321" },
    );
    subject.throwEnvelopeError(undefined, "getAccessToken");
    for (const code of ["error_rate_limit", "error_limit"]) {
      assert.throws(
        () => subject.throwEnvelopeError(code, "getAccessToken"),
        (error) => error instanceof ShopeeAdsRateLimitError,
      );
    }
    for (const code of [
      "error_auth",
      "error_api_permission",
      "error_partner_key_expired",
    ]) {
      assert.throws(
        () => subject.throwEnvelopeError(code, "getAccessToken"),
        (error) => error instanceof ShopeeAdsAuthenticationError,
      );
    }
    assert.throws(
      () => subject.throwEnvelopeError("provider_error", "getAccessToken"),
      (error) => error instanceof ShopeeAdsApiError && !error.retryable,
    );

    const original = new ShopeeAdsApiError("ORIGINAL", "token", false);
    assert.throws(
      () => subject.throwTypedTransportError(original, "getAccessToken"),
      (error) => error === original,
    );
    for (const status of [401, 403]) {
      assert.throws(
        () =>
          subject.throwTypedTransportError(
            Object.assign(new Error("auth"), {
              isAxiosError: true,
              response: { status },
            }),
            "getAccessToken",
          ),
        (error) => error instanceof ShopeeAdsAuthenticationError,
      );
    }
    assert.throws(
      () =>
        subject.throwTypedTransportError(
          Object.assign(new Error("server"), {
            isAxiosError: true,
            response: { status: 503 },
          }),
          "getAccessToken",
        ),
      (error) => error instanceof ShopeeAdsApiError && error.retryable,
    );
    assert.throws(
      () => subject.throwTypedTransportError("primitive", "getAccessToken"),
      /UNKNOWN_TRANSPORT_ERROR/,
    );
    assert.equal(subject.safeErrorCode(original), "ORIGINAL");
    assert.equal(
      subject.safeErrorCode(new ShopeeAdsRateLimitError("token")),
      "RATE_LIMIT",
    );
    assert.equal(subject.safeErrorCode("primitive"), "UNKNOWN_ERROR");
    for (const status of ["pending", "verified", "partial", "denied"]) {
      assert.equal(subject.permissionStatus(status), status);
    }
    assert.throws(() => subject.permissionStatus("invalid"), /INVALID_PERMISSION_STATUS/);
  });

  it("cobre ausência de conta no OAuth e coordenação de refresh sem vencedor", async () => {
    await assert.rejects(
      setup({ account: null }).service.exchangeCodeForTokens("code", {
        marketplaceAccountId: "account-1",
        shopId: "321",
      }),
      /não encontrada/,
    );
    await assert.rejects(
      setup({ account: { marketplace: "MERCADO_LIVRE", isActive: true } })
        .service.exchangeCodeForTokens("code", {
          marketplaceAccountId: "account-1",
          shopId: "321",
        }),
      /não encontrada/,
    );
    await assert.rejects(
      setup().service.refreshAccessToken("missing"),
      /não encontrada/,
    );

    const stale = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "old",
      refreshToken: "refresh",
      tokenExpiresAt: new Date(0),
      isRefreshing: false,
      isActive: true,
      tokenStatus: "healthy",
      permissionStatus: "pending",
    };
    await assert.rejects(
      setup({ connection: stale, claim: false }).service.refreshAccessToken(
        "account-1",
      ),
      /Timeout aguardando refresh/,
    );
  });
});
