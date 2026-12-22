import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { ShopeeAdsReadService } from "@orbmetrics/api/ads/shopee-ads-read.service";
import { ShopeeAdsReadController } from "@orbmetrics/api/ads/shopee-ads-read.controller";
import {
  ShopeeAdsBudgetQueryDto,
  ShopeeAdsDeletedItemsQueryDto,
} from "@orbmetrics/api/ads/dto/shopee-ads-read.dto";
function createHarness(
  input: {
    connected?: boolean;
    syncStatus?: string;
    scopeCount?: number;
    configured?: boolean;
    adsOverrides?: Record<string, unknown>;
  } = {},
) {
  const cache = new Map<string, unknown>();
  let balanceCalls = 0;
  const ads = {
    isConfigured: () => input.configured ?? true,
    getBalance: async () => {
      balanceCalls += 1;
      return { totalBalance: 50 };
    },
    getShopToggleInfo: async () => ({ autoTopUp: true }),
    getAdsFacilShopRate: async () => ({ rate: 0.03 }),
    getRecommendedItems: async () => [{ itemId: "item-1" }],
    getRecommendedKeywords: async (_id: string, params: unknown) => params,
    getBudgetSuggestion: async (_id: string, params: unknown) => params,
    getRecommendedRoiTarget: async (_id: string, params: unknown) => params,
    checkGmsEligibility: async () => ({ eligible: true }),
    listGmsDeletedItems: async (_id: string, params: unknown) => params,
    getAccountDailyPerformance: async () => [],
    getAccountHourlyPerformance: async () => [],
    listCampaignIds: async () => ({
      campaignIds: ["campaign-1"],
      hasNextPage: false,
    }),
    getCampaignSettings: async () => [
      {
        campaignId: "campaign-1",
        campaignType: "PRODUCT_AUTO",
        name: "Campaign",
        status: "ongoing",
        strategy: "auto",
        budget: 10,
        itemIds: [],
        roasTarget: null,
      },
    ],
    getCampaignDailyPerformance: async () => [],
    getCampaignHourlyPerformance: async () => [],
    getGmsCampaignPerformance: async () => [],
    getGmsItemPerformance: async () => ({ rows: [], hasNextPage: false }),
    ...input.adsOverrides,
  };
  const service = new ShopeeAdsReadService(
    {
      resolveWithAccounts: async () => ({
        accountIds: ["account-1"],
        accounts: Array.from({ length: input.scopeCount ?? 1 }, (_, index) => ({
          id: `account-${index + 1}`,
        })),
      }),
    } as never,
    { resolve: () => ({ ads }) } as never,
    {
      getStatusForUser: async () => ({
        connected: input.connected ?? true,
        syncStatus: input.syncStatus ?? "READY",
      }),
    } as never,
    {
      get: async (key: string) => cache.get(key) ?? null,
      set: async (key: string, value: unknown) => void cache.set(key, value),
    } as never,
  );
  return { service, getBalanceCalls: () => balanceCalls };
}

describe("consultas sob demanda Shopee Ads", () => {
  it("agrega estado da conta e aplica cache curto por conta", async () => {
    const harness = createHarness();
    const first = await harness.service.getAccountState("user-1", "account-1");
    const second = await harness.service.getAccountState("user-1", "account-1");

    assert.deepEqual(first, {
      balance: { totalBalance: 50 },
      toggles: { autoTopUp: true },
      facilShopRate: { rate: 0.03 },
    });
    assert.deepEqual(second, first);
    assert.equal(harness.getBalanceCalls(), 1);
  });

  it("encaminha recomendações e paginação sem expor credenciais", async () => {
    const { service } = createHarness();
    assert.deepEqual(
      await service.getRecommendedKeywords("user-1", {
        marketplaceAccountId: "account-1",
        itemId: "item-1",
        inputKeyword: "tenis",
      }),
      { itemId: "item-1", inputKeyword: "tenis" },
    );
    assert.deepEqual(
      await service.listDeletedItems("user-1", {
        marketplaceAccountId: "account-1",
        offset: 10,
        limit: 20,
      }),
      { offset: 10, limit: 20 },
    );
  });

  it("recusa conexão Ads inativa ou token inválido", async () => {
    for (const input of [
      { connected: false },
      { syncStatus: "RECONNECT_REQUIRED" },
    ]) {
      const { service } = createHarness(input);
      await assert.rejects(
        service.getEligibility("user-1", "account-1"),
        /Conexão Shopee Ads inativa ou inválida/,
      );
    }
  });

  it("encaminha todas as consultas auxiliares e seus parâmetros", async () => {
    const { service } = createHarness();
    assert.deepEqual(await service.getEligibility("user-1", "account-1"), {
      eligible: true,
    });
    assert.deepEqual(await service.getRecommendedItems("user-1", "account-1"), [
      { itemId: "item-1" },
    ]);
    assert.deepEqual(
      await service.getBudgetSuggestion("user-1", {
        marketplaceAccountId: "account-1",
        itemId: "item-1",
        referenceId: "ref-1",
        biddingMethod: "manual",
        campaignPlacement: "search",
        productSelection: "single",
      }),
      {
        itemId: "item-1",
        referenceId: "ref-1",
        biddingMethod: "manual",
        campaignPlacement: "search",
        productSelection: "single",
      },
    );
    assert.deepEqual(
      await service.getRecommendedRoiTarget("user-1", {
        marketplaceAccountId: "account-1",
        itemId: "item-1",
        referenceId: "ref-1",
      }),
      { itemId: "item-1", referenceId: "ref-1" },
    );
  });

  it("recusa escopo ambíguo, reconexão pendente e integração indisponível", async () => {
    await assert.rejects(
      createHarness({ scopeCount: 0 }).service.getAccountState(
        "user-1",
        "account-1",
      ),
      /Conta Shopee inválida/,
    );
    await assert.rejects(
      createHarness({ scopeCount: 2 }).service.getAccountState(
        "user-1",
        "account-1",
      ),
      /Conta Shopee inválida/,
    );
    await assert.rejects(
      createHarness({
        syncStatus: "RECONNECT_REQUIRED",
      }).service.getAccountState("user-1", "account-1"),
      /inativa ou inválida/,
    );
    await assert.rejects(
      createHarness({ configured: false }).service.getAccountState(
        "user-1",
        "account-1",
      ),
      /indisponível/,
    );
  });

  it("transforma e valida paginação, listas, booleanos e valores de planejamento", async () => {
    const budget = plainToInstance(ShopeeAdsBudgetQueryDto, {
      marketplaceAccountId: "account-1",
      itemId: "item-1",
      referenceId: "reference-1",
      biddingMethod: "manual",
      campaignPlacement: "search",
      productSelection: "single",
      discoveryAdsLocationNames: "home, search, ,",
      enhancedCpc: "true",
      roasTarget: "4.5",
    });
    assert.deepEqual(await validate(budget), []);
    assert.deepEqual(budget.discoveryAdsLocationNames, ["home", "search"]);
    assert.equal(budget.enhancedCpc, true);
    assert.equal(budget.roasTarget, 4.5);

    const native = plainToInstance(ShopeeAdsBudgetQueryDto, {
      marketplaceAccountId: "account-1",
      itemId: "item-1",
      referenceId: "reference-1",
      biddingMethod: "manual",
      campaignPlacement: "search",
      productSelection: "single",
      discoveryAdsLocationNames: ["home"],
      enhancedCpc: false,
    });
    assert.deepEqual(await validate(native), []);
    assert.deepEqual(native.discoveryAdsLocationNames, ["home"]);
    assert.equal(native.enhancedCpc, false);

    const deleted = plainToInstance(ShopeeAdsDeletedItemsQueryDto, {
      marketplaceAccountId: "account-1",
      offset: "-1",
      limit: "101",
    });
    assert.deepEqual(
      (await validate(deleted)).map((error) => error.property).sort(),
      ["limit", "offset"],
    );
  });

  it("controller prioriza ownerId e usa id como fallback", async () => {
    const calls: unknown[][] = [];
    const controller = new ShopeeAdsReadController({
      getAccountState: async (...args: unknown[]) => void calls.push(args),
      getEligibility: async (...args: unknown[]) => void calls.push(args),
    } as never);
    await controller.accountState(
      { user: { ownerId: "owner-1", id: "member-1" } },
      { marketplaceAccountId: "account-1" },
    );
    await controller.eligibility(
      { user: { id: "user-1" } },
      { marketplaceAccountId: "account-2" },
    );
    assert.deepEqual(calls, [
      ["owner-1", "account-1"],
      ["user-1", "account-2"],
    ]);
  });
});
