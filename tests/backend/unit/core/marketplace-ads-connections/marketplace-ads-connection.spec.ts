import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarketplaceAdsConnectionRepository } from "@orbmetrics/core/marketplace-ads-connections/marketplace-ads-connection.repository";
import { MarketplaceAdsConnectionService } from "@orbmetrics/core/marketplace-ads-connections/marketplace-ads-connection.service";

describe("MarketplaceAdsConnectionRepository", () => {
  it("aplica gate persistido completo e claim atômico por refresh token", async () => {
    const calls: Array<{ method: string; args: unknown }> = [];
    const prisma = {
      marketplaceAdsConnection: {
        findUnique: async (args: unknown) => {
          calls.push({ method: "findUnique", args });
          return null;
        },
        findFirst: async (args: unknown) => {
          calls.push({ method: "findFirst", args });
          return null;
        },
        findMany: async (args: unknown) => {
          calls.push({ method: "findMany", args });
          return [];
        },
        updateMany: async (args: unknown) => {
          calls.push({ method: "updateMany", args });
          return { count: 1 };
        },
        upsert: async (args: unknown) => {
          calls.push({ method: "upsert", args });
          return args;
        },
        update: async (args: unknown) => {
          calls.push({ method: "update", args });
          return args;
        },
      },
    };
    const repository = new MarketplaceAdsConnectionRepository(prisma as never);
    await repository.findByMarketplaceAccountId("account-1");
    await repository.findActiveByMarketplaceAccountId("account-1");
    assert.deepEqual(calls[1]?.args, {
      where: {
        marketplaceAccountId: "account-1",
        isActive: true,
        tokenStatus: "healthy",
      },
    });
    await repository.findAllOwnedByUserId("user-1");
    assert.deepEqual(calls[2]?.args, {
      where: {
        marketplaceAccount: {
          userId: "user-1",
          marketplace: "SHOPEE",
        },
      },
      orderBy: { createdAt: "asc" },
      select: {
        marketplaceAccountId: true,
        isActive: true,
        tokenStatus: true,
        lastSyncAt: true,
        lastErrorCode: true,
      },
    });

    const claimedAt = new Date("2026-08-25T10:00:00.000Z");
    assert.equal(
      await repository.tryClaimTokenRefresh(
        "account-1",
        "refresh-secret",
        claimedAt,
      ),
      true,
    );
    assert.deepEqual(calls[3]?.args, {
      where: {
        marketplaceAccountId: "account-1",
        refreshToken: "refresh-secret",
        isActive: true,
        OR: [
          { isRefreshing: false },
          {
            isRefreshing: true,
            refreshClaimedAt: {
              lt: new Date("2026-08-25T09:58:00.000Z"),
            },
          },
        ],
      },
      data: { isRefreshing: true, refreshClaimedAt: claimedAt },
    });
    await repository.upsertCredentials({
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      accessToken: "access",
      refreshToken: "refresh",
      tokenExpiresAt: claimedAt,
    });
    await repository.update("account-1", { tokenStatus: "healthy" });
    assert.equal(calls[4]?.method, "upsert");
    assert.equal(calls[5]?.method, "update");
  });
});

describe("MarketplaceAdsConnectionService", () => {
  function setup(
    accountOverrides: Record<string, unknown> = {},
    options: {
      ads?: unknown;
      connection?: Record<string, unknown> | null;
    } = {},
  ) {
    const account = {
      id: "account-1",
      userId: "user-1",
      marketplace: "SHOPEE",
      externalId: "321",
      isActive: true,
      ...accountOverrides,
    };
    const defaultConnection = {
      marketplaceAccountId: "account-1",
      externalShopId: "321",
      isActive: true,
      tokenStatus: "healthy",
      permissionStatus: "verified",
      coverage: {
        accountDaily: true,
        accountHourly: false,
        campaigns: true,
        campaignHourly: false,
        gmsCampaign: false,
        gmsItem: false,
        auxiliary: true,
      },
      tokenExpiresAt: new Date("2026-08-25T12:00:00.000Z"),
      lastSyncAt: null,
      lastErrorCode: null,
    };
    const updates: unknown[] = [];
    const connection =
      "connection" in options ? options.connection : defaultConnection;
    const ads =
      "ads" in options
        ? options.ads
        : { exchangeCodeForTokens: async () => defaultConnection };
    const service = new MarketplaceAdsConnectionService(
      { resolve: () => ({ ads }) } as never,
      { findById: async () => account } as never,
      {
        findByMarketplaceAccountId: async () => connection,
        findAllOwnedByUserId: async () => (connection ? [connection] : []),
        update: async (...args: unknown[]) => {
          updates.push(args);
          return {
            ...defaultConnection,
            ...(args[1] as Record<string, unknown>),
          };
        },
      } as never,
    );
    return { service, updates };
  }

  it("conecta somente shop Shopee ativo correspondente e retorna status sanitizado", async () => {
    const { service } = setup();
    const status = await service.connectShopeeAds("account-1", "code", {
      shopId: "321",
    });
    assert.equal(status.connected, true);
    assert.equal(status.syncStatus, "IMPORTING");
    assert.equal("accessToken" in status, false);
  });

  it("bloqueia shop divergente e ownership cruzado", async () => {
    const { service } = setup();
    await assert.rejects(
      service.connectShopeeAds("account-1", "code", { shopId: "999" }),
      /não corresponde/,
    );
    await assert.rejects(
      service.disconnect("other-user", "account-1"),
      /fora do escopo/,
    );
  });

  it("desconecta somente a child Ads sem alterar a conta base", async () => {
    const { service, updates } = setup();
    await service.disconnect("user-1", "account-1");
    assert.deepEqual(updates, [
      [
        "account-1",
        {
          isActive: false,
          isRefreshing: false,
          refreshClaimedAt: null,
          tokenStatus: "disconnected",
          lastErrorCode: null,
        },
      ],
    ]);
  });

  it("consulta status e registra falha operacional sanitizada", async () => {
    const first = setup();
    assert.equal(
      (await first.service.getStatusForUser("user-1", "account-1"))
        ?.marketplaceAccountId,
      "account-1",
    );
    await first.service.recordSyncFailure("account-1", "RATE_LIMIT");
    assert.deepEqual(first.updates[0], [
      "account-1",
      { lastErrorCode: "RATE_LIMIT" },
    ]);
  });

  it("lista em bulk somente conexões existentes e preserva o status público", async () => {
    const present = setup().service;
    const statuses = await present.getStatusesForUser("user-1");
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0]?.connected, true);
    assert.equal(statuses[0]?.syncStatus, "IMPORTING");
    assert.equal("accessToken" in (statuses[0] ?? {}), false);

    const missing = setup({}, { connection: null }).service;
    assert.deepEqual(await missing.getStatusesForUser("user-1"), []);
  });

  it("projeta transições de importação, conclusão, retry e reconexão", async () => {
    const base = {
      marketplaceAccountId: "account-1",
      isActive: true,
      tokenStatus: "healthy",
      lastSyncAt: null,
      lastErrorCode: null,
    };
    for (const [patch, expected] of [
      [{}, "IMPORTING"],
      [{ lastSyncAt: new Date("2026-08-25T12:00:00.000Z") }, "READY"],
      [{ lastErrorCode: "RATE_LIMIT" }, "RETRYING"],
      [{ tokenStatus: "invalid" }, "RECONNECT_REQUIRED"],
    ] as const) {
      const service = setup({}, { connection: { ...base, ...patch } }).service;
      assert.equal(
        (await service.getStatusForUser("user-1", "account-1"))?.syncStatus,
        expected,
      );
    }
  });

  it("cobre todos os gates da conta base e da configuração provider", async () => {
    const absent = setup().service;
    Object.assign(absent as unknown as { accountRepository: unknown }, {
      accountRepository: { findById: async () => null },
    });
    await assert.rejects(
      absent.connectShopeeAds("account-1", "code", { shopId: "321" }),
      /não encontrada/,
    );
    await assert.rejects(
      setup({ marketplace: "MERCADO_LIVRE" }).service.connectShopeeAds(
        "account-1",
        "code",
        { shopId: "321" },
      ),
      /não encontrada/,
    );
    await assert.rejects(
      setup({ isActive: false }).service.connectShopeeAds("account-1", "code", {
        shopId: "321",
      }),
      /base inativa/,
    );

    await assert.rejects(
      setup({}, { ads: undefined }).service.connectShopeeAds(
        "account-1",
        "code",
        { shopId: "321" },
      ),
      /não configurada/,
    );
  });

  it("rejeita status provider divergente e conexão que não foi persistida", async () => {
    const mismatch = setup(
      {},
      {
        ads: {
          exchangeCodeForTokens: async () => ({ externalShopId: "999" }),
        },
      },
    );
    await assert.rejects(
      mismatch.service.connectShopeeAds("account-1", "code", { shopId: "321" }),
      /não corresponde/,
    );

    const missing = setup(
      {},
      {
        connection: null,
        ads: {
          exchangeCodeForTokens: async () => ({ externalShopId: "321" }),
        },
      },
    );
    await assert.rejects(
      missing.service.connectShopeeAds("account-1", "code", { shopId: "321" }),
      /não foi persistida/,
    );
  });

  it("trata conexão ausente sem inventar estado", async () => {
    const missing = setup({}, { connection: null }).service;
    assert.equal(await missing.getStatusForUser("user-1", "account-1"), null);
    await missing.disconnect("user-1", "account-1");
  });

  it("distingue conta inexistente de ownership divergente", async () => {
    const { service } = setup();
    Object.assign(service as unknown as { accountRepository: unknown }, {
      accountRepository: { findById: async () => null },
    });
    await assert.rejects(
      service.getStatusForUser("user-1", "missing"),
      /não encontrada/,
    );
  });
});
