import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { AuthController } from "@orbmetrics/api/auth/auth.controller";
import { AuthService } from "@orbmetrics/api/auth/auth.service";
import {
  MarketplaceAdsShopMismatchError,
  MarketplaceRateLimitError,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "@orbmetrics/core";

const CORE_FLOW = {
  userId: "user-1",
  authPurpose: "user_access" as const,
  pkceVerifier: "pkce-verifier",
  companyId: "company-1",
};

function coreService(
  connect: () => Promise<Record<string, unknown>>,
  options: {
    consume?: () => Promise<typeof CORE_FLOW>;
    logs?: string[];
  } = {},
): AuthService {
  const logs = options.logs ?? [];
  return Object.assign(Object.create(AuthService.prototype), {
    logger: { error: (message: string) => void logs.push(message) },
    consumeMarketplaceOAuthState: options.consume ?? (async () => CORE_FLOW),
    connectMarketplaceFromFlow: connect,
  }) as AuthService;
}

describe("callback OAuth core", () => {
  it("preserva o método legado conectando a partir do flow consumido", async () => {
    const service = coreService(async () => ({
      marketplaceAccountId: "account-legacy",
      requiresTaxConfiguration: false,
    }));
    assert.equal(
      (await service.connectMarketplace("state", Marketplace.SHOPEE, "code"))
        .marketplaceAccountId,
      "account-legacy",
    );
  });

  it("retorna success tipado para conexão comum e configuração fiscal", async () => {
    const connected = coreService(async () => ({
      marketplaceAccountId: "account-1",
      requiresTaxConfiguration: false,
    }));
    assert.deepEqual(
      await connected.completeMarketplaceCallback(Marketplace.SHOPEE, {
        state: "state",
        code: "code",
        shopId: "321",
      }),
      {
        connectionSurface: "CORE",
        connectionResult: "SUCCESS",
        connectionReason: "CONNECTED",
        marketplace: "SHOPEE",
        marketplaceAccountId: "account-1",
      },
    );

    const requiresTax = coreService(async () => ({
      marketplaceAccountId: "account-2",
      requiresTaxConfiguration: true,
    }));
    assert.equal(
      (
        await requiresTax.completeMarketplaceCallback(
          Marketplace.MERCADO_LIVRE,
          { state: "state", code: "code" },
        )
      ).connectionReason,
      "REQUIRES_TAX",
    );
  });

  it("consome state antes de mapear cancelamento e não chama o provider", async () => {
    let stateConsumed = false;
    let providerCalled = false;
    const service = coreService(
      async () => {
        providerCalled = true;
        return {};
      },
      {
        consume: async () => {
          stateConsumed = true;
          return CORE_FLOW;
        },
      },
    );
    const outcome = await service.completeMarketplaceCallback(
      Marketplace.MERCADO_LIVRE,
      { state: "state", providerError: "access_denied" },
    );
    assert.equal(outcome.connectionReason, "USER_CANCELLED");
    assert.equal(stateConsumed, true);
    assert.equal(providerCalled, false);
    assert.equal(outcome.marketplaceAccountId, undefined);
  });

  it("classifica state expirado sem refletir state ou código", async () => {
    const service = coreService(async () => ({}), {
      consume: async () => {
        throw new UnauthorizedException("raw state secret");
      },
    });
    assert.deepEqual(
      await service.completeMarketplaceCallback(Marketplace.SHOPEE, {
        state: "raw-state-secret",
        code: "raw-code-secret",
      }),
      {
        connectionSurface: "CORE",
        connectionResult: "ERROR",
        connectionReason: "STATE_EXPIRED",
        marketplace: "SHOPEE",
      },
    );
  });

  it("mapeia permissão, indisponibilidade e inelegibilidade por erro tipado", async () => {
    for (const [error, expected] of [
      [new UnauthorizedException("provider denied raw"), "PERMISSION_DENIED"],
      [
        new ServiceUnavailableException("provider unavailable raw"),
        "PROVIDER_UNAVAILABLE",
      ],
      [new ForbiddenException("account inactive raw"), "ACCOUNT_INELIGIBLE"],
    ] as const) {
      const service = coreService(async () => {
        throw error;
      });
      assert.equal(
        (
          await service.completeMarketplaceCallback(Marketplace.SHOPEE, {
            state: "state",
            code: "code",
          })
        ).connectionReason,
        expected,
      );
    }
  });

  it("torna erro desconhecido observável sem vazar payload", async () => {
    const logs: string[] = [];
    const service = coreService(
      async () => {
        throw new Error("provider token=secret raw-message");
      },
      { logs },
    );
    const outcome = await service.completeMarketplaceCallback(
      Marketplace.SHOPEE,
      { state: "state-secret", code: "code-secret" },
    );
    assert.equal(outcome.connectionReason, "UNEXPECTED");
    assert.equal(logs.length, 1);
    assert.match(logs[0] ?? "", /surface=CORE.*marketplace=SHOPEE/);
    assert.doesNotMatch(logs[0] ?? "", /secret|raw-message|token=/);
    assert.equal(JSON.stringify(outcome).includes("secret"), false);
  });

  it("cobre provider desconhecido, código ausente e falha interna ao consumir state", async () => {
    const logs: string[] = [];
    const service = coreService(async () => ({}), { logs });
    assert.equal(
      (
        await service.completeMarketplaceCallback(Marketplace.SHOPEE, {
          state: "state",
          providerError: "raw_provider_error",
        })
      ).connectionReason,
      "UNEXPECTED",
    );
    assert.equal(
      (
        await service.completeMarketplaceCallback(Marketplace.SHOPEE, {
          state: "state",
        })
      ).connectionReason,
      "UNEXPECTED",
    );

    const brokenState = coreService(async () => ({}), {
      logs,
      consume: async () => {
        throw new Error("cache payload secret");
      },
    });
    assert.equal(
      (
        await brokenState.completeMarketplaceCallback(Marketplace.SHOPEE, {
          state: "state",
          code: "code",
        })
      ).connectionReason,
      "UNEXPECTED",
    );
    assert.equal(
      logs.every((entry) => !entry.includes("secret")),
      true,
    );
  });

  it("cobre falhas tipadas e de transporte sem depender de mensagem", async () => {
    const failures: Array<[unknown, string]> = [
      [
        new MarketplaceRateLimitError("SHOPEE", "oauth"),
        "PROVIDER_UNAVAILABLE",
      ],
      [
        new ShopeeAdsAuthenticationError("error_auth", "oauth"),
        "PERMISSION_DENIED",
      ],
      [new ShopeeAdsApiError("SERVER", "oauth", true), "PROVIDER_UNAVAILABLE"],
      [
        Object.assign(new Error("raw transport"), {
          response: { status: 503, data: "secret" },
        }),
        "PROVIDER_UNAVAILABLE",
      ],
      [
        Object.assign(new Error("raw transport"), {
          response: { status: 429 },
        }),
        "PROVIDER_UNAVAILABLE",
      ],
      ["primitive provider failure", "UNEXPECTED"],
    ];
    for (const [failure, expected] of failures) {
      const service = coreService(async () => {
        throw failure;
      });
      assert.equal(
        (
          await service.completeMarketplaceCallback(Marketplace.SHOPEE, {
            state: "state",
            code: "code",
          })
        ).connectionReason,
        expected,
      );
    }
  });

  it("controller redireciona sucesso core sempre para marketplaces com query fechada", async () => {
    const controller = new AuthController({
      completeMarketplaceCallback: async () => ({
        connectionSurface: "CORE",
        connectionResult: "SUCCESS",
        connectionReason: "CONNECTED",
        marketplace: Marketplace.MERCADO_LIVRE,
        marketplaceAccountId: "account-1",
      }),
    } as never);
    const redirects: string[] = [];
    await controller.marketplaceCallback(
      "MERCADO_LIVRE",
      "provider-code-secret",
      "state-secret",
      undefined,
      undefined,
      {
        code: "provider-code-secret",
        state: "state-secret",
        access_token: "token-secret",
      },
      { redirect: (url: string) => void redirects.push(url) } as never,
    );
    const redirect = new URL(redirects[0] ?? "");
    assert.equal(redirect.pathname, "/dashboard/marketplaces");
    assert.deepEqual(Object.fromEntries(redirect.searchParams), {
      connectionSurface: "CORE",
      connectionResult: "SUCCESS",
      connectionReason: "CONNECTED",
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: "account-1",
    });
    assert.doesNotMatch(
      redirects[0] ?? "",
      /code-secret|state-secret|token-secret/,
    );
  });
});

describe("callback OAuth Shopee Ads", () => {
  function adsService(
    connect: () => Promise<unknown>,
    consume: () => Promise<Record<string, unknown>> = async () => ({
      userId: "user-1",
      marketplaceAccountId: "expected-account",
      authPurpose: "user_access",
    }),
  ): AuthService {
    return Object.assign(Object.create(AuthService.prototype), {
      logger: { error: () => undefined, warn: () => undefined },
      consumeMarketplaceAdsOAuthState: consume,
      marketplaceAdsConnectionService: {
        connectShopeeAds: connect,
        recordSyncFailure: async () => undefined,
      },
      shopeeAdsOnboardingQueue: { enqueue: async () => undefined },
    }) as AuthService;
  }

  it("retorna SHOP_MISMATCH com o accountId esperado resolvido pelo state", async () => {
    const service = adsService(async () => {
      throw new MarketplaceAdsShopMismatchError();
    });
    assert.deepEqual(
      await service.completeMarketplaceAdsCallback({
        state: "state",
        code: "code",
        shopId: "wrong-shop",
      }),
      {
        connectionSurface: "ADS",
        connectionResult: "ERROR",
        connectionReason: "SHOP_MISMATCH",
        marketplace: "SHOPEE",
        marketplaceAccountId: "expected-account",
      },
    );
  });

  it("mapeia permission e indisponibilidade do provider sem chamar exchange", async () => {
    let calls = 0;
    for (const [providerError, expected] of [
      ["error_api_permission", "PERMISSION_DENIED"],
      ["temporarily_unavailable", "PROVIDER_UNAVAILABLE"],
    ] as const) {
      const service = adsService(async () => {
        calls += 1;
      });
      const outcome = await service.completeMarketplaceAdsCallback({
        state: "state",
        providerError,
      });
      assert.equal(outcome.connectionReason, expected);
      assert.equal(outcome.marketplaceAccountId, "expected-account");
    }
    assert.equal(calls, 0);
  });

  it("cobre sucesso, parâmetros ausentes e falha interna do state", async () => {
    const service = adsService(async () => ({ isActive: true }));
    assert.equal(
      (
        await service.completeMarketplaceAdsCallback({
          state: "state",
          code: "code",
          shopId: "321",
        })
      ).connectionResult,
      "SUCCESS",
    );
    assert.equal(
      (
        await service.completeMarketplaceAdsCallback({
          state: "state",
          code: "code",
        })
      ).connectionReason,
      "UNEXPECTED",
    );
    assert.equal(
      (await service.completeMarketplaceAdsCallback({})).connectionReason,
      "STATE_EXPIRED",
    );

    const brokenState = adsService(
      async () => undefined,
      async () => {
        throw new Error("cache unavailable secret");
      },
    );
    assert.equal(
      (
        await brokenState.completeMarketplaceAdsCallback({
          state: "state",
          code: "code",
          shopId: "321",
        })
      ).connectionReason,
      "UNEXPECTED",
    );
  });

  it("mantém o OAuth concluído quando a publicação do onboarding falha", async () => {
    const failures: unknown[][] = [];
    const service = adsService(async () => ({ connected: true }));
    Object.assign(service as object, {
      shopeeAdsOnboardingQueue: {
        enqueue: async () => {
          throw new Error("redis unavailable secret");
        },
      },
      marketplaceAdsConnectionService: {
        connectShopeeAds: async () => ({ connected: true }),
        recordSyncFailure: async (...args: unknown[]) =>
          void failures.push(args),
      },
    });

    const outcome = await service.completeMarketplaceAdsCallback({
      state: "state",
      code: "code",
      shopId: "321",
    });

    assert.equal(outcome.connectionResult, "SUCCESS");
    assert.deepEqual(failures, [
      ["expected-account", "ADS_ONBOARDING_ENQUEUE_FAILED"],
    ]);
  });

  it("mapeia erro provider desconhecido sem trocar tokens", async () => {
    let calls = 0;
    const service = adsService(async () => {
      calls += 1;
    });
    const outcome = await service.completeMarketplaceAdsCallback({
      state: "state",
      providerError: "unknown_provider_payload",
    });
    assert.equal(outcome.connectionReason, "UNEXPECTED");
    assert.equal(calls, 0);
  });
});
