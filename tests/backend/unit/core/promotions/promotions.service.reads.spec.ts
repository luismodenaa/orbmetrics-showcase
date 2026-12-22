import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { PromotionsService } from "@orbmetrics/core/promotions/promotions.service";

type AsyncMethod = (...args: any[]) => unknown;

function promotionRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "promotion-db-1",
    mlId: "PROMO-1",
    marketplaceAccountId: "account-1",
    userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE,
    type: "MARKETPLACE_CAMPAIGN",
    status: "started",
    name: "Campanha",
    startDate: new Date("2026-08-01T00:00:00.000Z"),
    finishDate: new Date("2026-08-31T23:59:59.000Z"),
    deadlineDate: null,
    subType: null,
    benefitType: "REBATE",
    benefitMeliPercent: 10,
    benefitSellerPercent: 10,
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    updatedAt: new Date("2026-08-01T00:00:00.000Z"),
    items: [],
    ...overrides,
  };
}

function promotionItem(overrides: Record<string, unknown> = {}) {
  return {
    id: "promotion-item-db-1",
    promotionId: "promotion-db-1",
    marketplaceAccountId: "account-1",
    mlItemId: "MLB1",
    offerId: "offer-1",
    refId: "ref-1",
    status: "started",
    originalPrice: 100,
    dealPrice: 80,
    discountPercent: 20,
    fixedPercentage: null,
    fixedAmount: null,
    meliPercent: 10,
    sellerPercent: 10,
    minDiscountedPrice: 70,
    maxDiscountedPrice: 90,
    suggestedPrice: 80,
    topDealPrice: 75,
    stockMin: 2,
    stockMax: 20,
    remainingStock: 12,
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    updatedAt: new Date("2026-08-01T00:00:00.000Z"),
    ...overrides,
  };
}

function createHarness(options: {
  account?: Record<string, unknown> | null;
  repository?: Record<string, AsyncMethod>;
  items?: Record<string, AsyncMethod>;
  orders?: Record<string, AsyncMethod>;
  cache?: Record<string, AsyncMethod>;
  mutation?: Record<string, AsyncMethod>;
  integration?: Record<string, AsyncMethod>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const tracked = (
    target: string,
    methods: Record<string, AsyncMethod> = {},
    defaults: Record<string, unknown> = {},
  ) =>
    new Proxy(methods, {
      get(source, property: string) {
        if (property === "then") return undefined;
        return (...args: unknown[]) => {
          calls.push({ target, method: property, args });
          return Promise.resolve(
            property in source ? source[property](...args) : defaults[property],
          );
        };
      },
    });

  const account =
    options.account === undefined
      ? {
          id: "account-1",
          userId: "user-1",
          marketplace: Marketplace.MERCADO_LIVRE,
          externalId: "seller-1",
          taxRatePercent: 5,
        }
      : options.account;
  const integration = tracked("integration", options.integration, {
    listUserPromotions: { results: [], paging: { total: 0 } },
  });
  const service = new PromotionsService(
    { resolve: () => integration } as never,
    tracked("accounts", { findById: () => account }) as never,
    tracked("items", options.items, {
      findByExternalIdsForAccount: [],
      findPromotionPriceMutationEligibilityForAccount: [],
    }) as never,
    tracked("orders", options.orders, {
      findRecentConfirmedOrdersForPromotionItemEstimates: [],
      findRecentConfirmedOrdersForMarketplaceFeeEstimate: [],
    }) as never,
    tracked("cache", options.cache, { get: null }) as never,
    tracked("repository", options.repository, {
      findByMlIdWithItems: null,
      findSellerCampaignParticipationsForItems: [],
    }) as never,
    tracked("mutation", options.mutation, {
      findLatestComposerConfigForCampaign: null,
    }) as never,
    tracked("attribution") as never,
  );

  return { service, calls };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("PromotionsService | leituras e estimativas", () => {
  it("enriquece itens e calcula subsídio, custos, lucro e participações", async () => {
    const record = promotionRecord({ items: [promotionItem()] });
    const participation = {
      ...promotionItem({ id: "participation-1", dealPrice: 85 }),
      promotion: promotionRecord({
        mlId: "PROMO-OTHER",
        name: "Outra campanha",
        items: undefined,
      }),
    };
    const { service, calls } = createHarness({
      repository: {
        findByMlIdWithItems: () => record,
        findSellerCampaignParticipationsForItems: () => [participation],
      },
      items: {
        findByExternalIdsForAccount: () => [
          {
            externalId: "MLB1",
            title: "Produto",
            thumbnail: "thumb.jpg",
            sku: "SKU-1",
            cost: 40,
            price: 100,
            priceAutomationEnabled: true,
            priceAutomationSyncedAt: new Date("2026-08-20T12:00:00.000Z"),
          },
        ],
        findPromotionPriceMutationEligibilityForAccount: () => [
          { externalId: "MLB1", variationCount: 2 },
        ],
      },
      orders: {
        findRecentConfirmedOrdersForPromotionItemEstimates: () => [
          {
            externalId: "ORDER-1",
            dateCreated: new Date("2026-08-18T10:00:00.000Z"),
            dateClosed: new Date("2026-08-18T12:00:00.000Z"),
            shippingCost: 8,
            shippingCostSyncedAt: new Date("2026-08-18T13:00:00.000Z"),
            orderItems: [
              { itemId: "MLB1", quantity: 1, unitPrice: 100, saleFee: 16 },
            ],
          },
        ],
      },
      mutation: {
        findLatestComposerConfigForCampaign: () => ({ strategy: "margin" }),
      },
    });

    const result = await service.getPromotionWithItems("account-1", "PROMO-1");

    assert.equal(result.totalItems, 1);
    assert.equal(result.avgDiscountPercent, 20);
    assert.equal(result.projectedProfit, 25.2);
    assert.deepEqual(result.composerConfig, { strategy: "margin" });
    assert.deepEqual(
      {
        title: result.items[0]?.title,
        hasVariations: result.items[0]?.hasVariations,
        effectiveDealPrice: result.items[0]?.effectiveDealPrice,
        meliSubsidyAmount: result.items[0]?.meliSubsidyAmount,
        realRevenue: result.items[0]?.realRevenue,
        feeRate: result.items[0]?.estimatedMarketplaceFeeRatePercent,
        feeAmount: result.items[0]?.estimatedMarketplaceFeeAmount,
        shipping: result.items[0]?.estimatedShippingCost,
        proceeds: result.items[0]?.estimatedProceedsAmount,
        tax: result.items[0]?.accountTaxAmount,
        profit: result.items[0]?.grossProfit,
        margin: result.items[0]?.marginPercent,
        participations: result.items[0]?.sellerCampaignParticipations.length,
      },
      {
        title: "Produto",
        hasVariations: true,
        effectiveDealPrice: 80,
        meliSubsidyAmount: 10,
        realRevenue: 90,
        feeRate: 16,
        feeAmount: 12.8,
        shipping: 8,
        proceeds: 69.2,
        tax: 4,
        profit: 25.2,
        margin: 28,
        participations: 1,
      },
    );
    assert.equal(
      calls.some((call) => call.method === "findSellerCampaignParticipationsForItems"),
      true,
    );
  });

  it("não inventa preço, desconto ou lucro para candidato sem preço efetivo", async () => {
    const record = promotionRecord({
      type: "DEAL",
      benefitMeliPercent: null,
      benefitSellerPercent: null,
      items: [
        promotionItem({
          status: "candidate",
          dealPrice: 0,
          discountPercent: 0,
          meliPercent: null,
          sellerPercent: null,
          stockMin: null,
          stockMax: null,
          remainingStock: null,
        }),
      ],
    });
    const { service, calls } = createHarness({
      repository: { findByMlIdWithItems: () => record },
      items: {
        findByExternalIdsForAccount: () => [{ externalId: "MLB1", cost: 20 }],
        findPromotionPriceMutationEligibilityForAccount: () => [],
      },
    });

    const result = await service.getPromotionWithItems("account-1", "PROMO-1");

    assert.equal(result.items[0]?.effectiveDealPrice, null);
    assert.equal(result.items[0]?.effectiveDiscountPercent, null);
    assert.equal(result.items[0]?.grossProfit, null);
    assert.equal(result.items[0]?.stock, null);
    assert.equal(result.avgDiscountPercent, 0);
    assert.equal(result.projectedProfit, null);
    assert.equal(
      calls.some((call) => call.method === "findSellerCampaignParticipationsForItems"),
      false,
    );
  });

  it("normaliza paginação e preserva custo apenas para anúncio sem variações", async () => {
    const { service, calls } = createHarness({
      items: {
        findPromotionCandidateItems: () => ({
          items: [
            {
              externalId: "MLB1",
              title: "Com variação",
              thumbnail: null,
              status: "active",
              price: 100,
              availableQty: 5,
              soldQty: 2,
              cost: 40,
              sku: null,
              priceAutomationEnabled: false,
              priceAutomationSyncedAt: null,
            },
            {
              externalId: "MLB2",
              title: "Simples",
              thumbnail: "thumb.jpg",
              status: "paused",
              price: 50,
              availableQty: 3,
              soldQty: 1,
              cost: 20,
              sku: "SKU-2",
              priceAutomationEnabled: true,
              priceAutomationSyncedAt: new Date("2026-08-20T00:00:00.000Z"),
            },
          ],
          page: 2,
          limit: 100,
          total: 250,
          totalPages: 3,
        }),
        findPromotionPriceMutationEligibilityForAccount: () => [
          { externalId: "MLB1", variationCount: 3 },
          { externalId: "MLB2", variationCount: 0 },
        ],
      },
    });

    const result = await service.listCampaignCandidates("account-1", {
      page: 2.9,
      pageSize: 999,
      search: "produto",
      onlyWithCost: true,
    });

    assert.equal(result.items[0]?.cost, null);
    assert.equal(result.items[0]?.hasVariations, true);
    assert.equal(result.items[1]?.cost, 20);
    assert.equal(result.items[1]?.hasVariations, false);
    assert.deepEqual(result.paging, {
      page: 2,
      pageSize: 100,
      total: 250,
      totalPages: 3,
      offset: 100,
      limit: 100,
      hasNextPage: true,
      hasPreviousPage: true,
    });
    const repositoryCall = calls.find(
      (call) => call.method === "findPromotionCandidateItems",
    );
    assert.deepEqual(repositoryCall?.args[1], {
      search: "produto",
      onlyWithCost: true,
      page: 2,
      limit: 100,
    });
  });

  it("valida campanha, tipo, elegibilidade e identidade do convite", async () => {
    const validRecord = promotionRecord({
      type: "SMART",
      items: [promotionItem({ status: "candidate", offerId: "offer-current" })],
    });
    const valid = createHarness({
      repository: { findByMlIdWithItems: () => validRecord },
    });
    await valid.service.validateParticipationItems(
      "account-1",
      "PROMO-1",
      " smart ",
      [{ mlItemId: "MLB1", offerId: "offer-current" }],
    );

    const missing = createHarness();
    await assert.rejects(
      missing.service.validateParticipationItems(
        "account-1",
        "PROMO-1",
        "SMART",
        [],
      ),
      (error) => statusOf(error) === 400 && /não encontrada/.test(String(error)),
    );
    await assert.rejects(
      valid.service.validateParticipationItems(
        "account-1",
        "PROMO-1",
        "DOD",
        [{ mlItemId: "MLB1" }],
      ),
      (error) => statusOf(error) === 400 && /sincronizada como SMART/.test(String(error)),
    );
    await assert.rejects(
      valid.service.validateParticipationItems(
        "account-1",
        "PROMO-1",
        "SMART",
        [{ mlItemId: "MLB2", offerId: "offer-current" }],
      ),
      (error) => statusOf(error) === 400 && /não está elegível/.test(String(error)),
    );
    await assert.rejects(
      valid.service.validateParticipationItems(
        "account-1",
        "PROMO-1",
        "SMART",
        [{ mlItemId: "MLB1", offerId: "offer-stale" }],
      ),
      (error) => statusOf(error) === 400 && /desatualizado/.test(String(error)),
    );
  });

  it("estima taxa histórica com aliases e ignora amostras inválidas", async () => {
    const { service, calls } = createHarness({
      orders: {
        findRecentConfirmedOrdersForMarketplaceFeeEstimate: () => [
          {
            orderItems: [
              { sale_fee: "12", unit_price: "100", quantity: "2" },
              { saleFee: 5, unitPrice: 50 },
              { saleFee: null, unitPrice: 10, quantity: 1 },
              { saleFee: 2, unitPrice: 0, quantity: 1 },
              { saleFee: 2, unitPrice: 10, quantity: 0 },
            ],
          },
          { orderItems: "invalid" },
        ],
      },
    });

    const result = await service.estimateMarketplaceFeeRate("account-1");

    assert.equal(result.source, "historical");
    assert.equal(result.ratePercent, 11.6);
    assert.equal(result.sampleOrders, 1);
    assert.equal(result.sampleItems, 2);
    assert.equal(result.revenueAmount, 250);
    assert.equal(result.feeAmount, 29);
    const cacheSet = calls.find((call) => call.target === "cache" && call.method === "set");
    assert.equal(cacheSet?.args[2], 21600);
  });

  it("usa cache, fallback padrão e tolera indisponibilidade do cache", async () => {
    const cachedEstimate = {
      marketplaceAccountId: "account-1",
      ratePercent: 9,
      source: "historical" as const,
      sampleOrders: 1,
      sampleItems: 1,
      revenueAmount: 100,
      feeAmount: 9,
      days: 15,
      generatedAt: "2026-08-20T00:00:00.000Z",
      cacheTtlSeconds: 21600,
    };
    const cached = createHarness({ cache: { get: () => cachedEstimate } });
    assert.equal(
      (await cached.service.estimateMarketplaceFeeRate("account-1")),
      cachedEstimate,
    );
    assert.equal(
      cached.calls.some((call) => call.target === "orders"),
      false,
    );

    const noAccount = createHarness({ account: null });
    const defaultEstimate = await noAccount.service.estimateMarketplaceFeeRate("missing");
    assert.equal(defaultEstimate.source, "default");
    assert.equal(defaultEstimate.ratePercent, 14);

    const brokenCache = createHarness({
      cache: {
        get: () => {
          throw new Error("redis down");
        },
        set: () => {
          throw new Error("redis still down");
        },
      },
    });
    const fallback = await brokenCache.service.estimateMarketplaceFeeRate("account-1");
    assert.equal(fallback.source, "default");
  });
});
