import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { Marketplace } from "@prisma/client";
import { MarketplaceRateLimitError } from "@orbmetrics/core/integrations/base/marketplace-rate-limit.error";
import {
  PromotionAttributionService,
} from "@orbmetrics/core/promotions/promotion-attribution.service";
import type {
  CatalogItemForAttribution,
  PromotionOfferCandidate,
  UpsertOrderPromotionAttributionInput,
} from "@orbmetrics/core/promotions/promotion-attribution.repository";

interface AttributionOrder {
  externalId: string;
  userId: string;
  marketplace: Marketplace;
  status: string;
  dateCreated: Date;
  dateClosed: Date | null;
  totalAmount: number;
  shippingCost: number;
  taxesAmount: number;
  orderItems: unknown[];
}

interface AttributionHarnessOptions {
  order?: AttributionOrder | null;
  discounts?: unknown | null;
  discountsError?: Error;
  catalogItems?: Map<string, CatalogItemForAttribution>;
  offerCandidates?: PromotionOfferCandidate[];
  promotionCandidates?: (
    params: Record<string, unknown>,
  ) => PromotionOfferCandidate[];
  canonicalOffer?: {
    item_id: string;
    promotion_id: string;
    type: string;
  };
}

const soldAt = new Date("2026-05-10T15:00:00.000Z");

function buildOrder(input: Partial<AttributionOrder> = {}): AttributionOrder {
  return {
    externalId: "order-1",
    userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE,
    status: "paid",
    dateCreated: new Date("2026-05-10T14:00:00.000Z"),
    dateClosed: soldAt,
    totalAmount: 90,
    shippingCost: 0,
    taxesAmount: 0,
    orderItems: [
      {
        itemId: "MLB-1",
        title: "Produto",
        quantity: 1,
        unitPrice: 90,
        fullUnitPrice: 100,
        variationId: null,
        sellerSku: "SKU-ORDER",
        currencyId: "BRL",
        saleFee: 12,
      },
    ],
    ...input,
  };
}

function candidate(
  input: Partial<PromotionOfferCandidate> = {},
): PromotionOfferCandidate {
  return {
    id: "history-1",
    promotionInternalId: "promotion-internal-1",
    promotionMlId: "promotion-1",
    promotionType: "DEAL",
    mlItemId: "MLB-1",
    variationId: null,
    offerId: "offer-1",
    status: "started",
    originalPrice: 100,
    dealPrice: 90,
    discountPercent: 10,
    startsAt: new Date("2026-05-01T00:00:00.000Z"),
    finishesAt: new Date("2026-05-31T23:59:59.000Z"),
    ...input,
  };
}

function structuredDiscount(input: {
  offerId?: string;
  promotionId?: string;
  fundingMode?: string;
  total?: number;
  seller?: number;
  meli?: number;
} = {}) {
  return {
    details: [
      {
        ...(input.offerId ? { offer_id: input.offerId } : {}),
        ...(input.promotionId
          ? { promotion_id: input.promotionId }
          : {}),
        ...(input.fundingMode
          ? { funding_mode: input.fundingMode }
          : {}),
        items: [
          {
            id: "MLB-1",
            amounts: {
              total: input.total ?? 10,
              seller: input.seller ?? 7,
              meli: input.meli ?? 3,
            },
          },
        ],
      },
    ],
  };
}

function createAttributionHarness(options: AttributionHarnessOptions = {}) {
  const replacements: Array<{
    marketplaceAccountId: string;
    orderExternalId: string;
    inputs: UpsertOrderPromotionAttributionInput[];
  }> = [];
  const rebuiltDates: Date[][] = [];

  const findCatalogItems = mock.fn(async () => options.catalogItems ?? new Map());
  const findOfferCandidatesByOfferId = mock.fn(async () =>
    options.offerCandidates ?? [],
  );
  const findPromotionItemCandidates = mock.fn(
    async (params: Record<string, unknown>) =>
      options.promotionCandidates?.(params) ?? [],
  );
  const getOrderDiscounts = mock.fn(async () => {
    if (options.discountsError) throw options.discountsError;
    return options.discounts === null
      ? null
      : {
          orderId: "order-1",
          raw: options.discounts ?? null,
        };
  });
  const getOffer = mock.fn(async () =>
    options.canonicalOffer ?? {
      item_id: "MLB-1",
      promotion_id: "promotion-canonical",
      type: "DEAL",
    },
  );
  const syncSinglePromotion = mock.fn(async () => null);

  const service = new PromotionAttributionService(
    {
      findOrderForAttribution: async () =>
        options.order === null ? null : options.order ?? buildOrder(),
      findCatalogItems,
      findOfferCandidatesByOfferId,
      findPromotionItemCandidates,
      replaceOrderAttributions: async (
        marketplaceAccountId: string,
        orderExternalId: string,
        inputs: UpsertOrderPromotionAttributionInput[],
      ) => {
        replacements.push({ marketplaceAccountId, orderExternalId, inputs });
      },
      rebuildDailySnapshotsForDates: async (
        _marketplaceAccountId: string,
        dates: Date[],
      ) => {
        rebuiltDates.push(dates);
      },
    } as never,
    {
      resolve: () => ({ getOrderDiscounts }),
    } as never,
    {
      getOffer,
      syncSinglePromotion,
    } as never,
  );

  return {
    service,
    replacements,
    rebuiltDates,
    findCatalogItems,
    findOfferCandidatesByOfferId,
    findPromotionItemCandidates,
    getOrderDiscounts,
    getOffer,
    syncSinglePromotion,
  };
}

function onlyAttribution(
  harness: ReturnType<typeof createAttributionHarness>,
): UpsertOrderPromotionAttributionInput {
  assert.equal(harness.replacements.length, 1);
  assert.equal(harness.replacements[0]!.inputs.length, 1);
  return harness.replacements[0]!.inputs[0]!;
}

describe("ATTR-001 | prioridade de resolução da promoção", () => {
  it("prioriza offer_id exato sobre campanha e candidatos genéricos", async () => {
    const exact = candidate({
      promotionMlId: "promotion-by-offer",
      offerId: "offer-exact",
    });
    const harness = createAttributionHarness({
      discounts: structuredDiscount({
        offerId: "offer-exact",
        promotionId: "promotion-explicit",
      }),
      offerCandidates: [exact],
      promotionCandidates: () => [
        candidate({ promotionMlId: "promotion-other" }),
      ],
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "EXACT_OFFER");
    assert.equal(attribution.attributionMethod, "order_discounts.offer_id");
    assert.equal(attribution.promotionMlId, "promotion-by-offer");
    assert.equal(harness.findPromotionItemCandidates.mock.callCount(), 0);
  });

  it("usa campanha explícita quando não há offer_id", async () => {
    const harness = createAttributionHarness({
      discounts: structuredDiscount({ promotionId: "promotion-explicit" }),
      promotionCandidates: (params) =>
        params.promotionMlId === "promotion-explicit"
          ? [candidate({ promotionMlId: "promotion-explicit" })]
          : [],
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "EXACT_CAMPAIGN");
    assert.equal(attribution.promotionMlId, "promotion-explicit");
  });

  it("aceita candidato único compatível por item e tempo", async () => {
    const harness = createAttributionHarness({
      discounts: null,
      promotionCandidates: () => [
        candidate({ promotionMlId: "promotion-unique" }),
      ],
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "UNIQUE_MATCH");
    assert.equal(attribution.promotionMlId, "promotion-unique");
  });

  it("desempata múltiplos candidatos somente por preço compatível", async () => {
    const harness = createAttributionHarness({
      discounts: null,
      promotionCandidates: () => [
        candidate({
          promotionMlId: "promotion-price",
          offerId: "offer-price",
          dealPrice: 90.04,
        }),
        candidate({
          id: "history-2",
          promotionMlId: "promotion-different-price",
          offerId: "offer-other",
          dealPrice: 80,
        }),
      ],
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "PRICE_TIME_MATCH");
    assert.equal(attribution.promotionMlId, "promotion-price");
    assert.equal(attribution.candidateCount, 2);
  });
});

describe("ATTR-002/003/004 | proteção contra falsos vínculos", () => {
  it("marca múltiplos candidatos compatíveis como AMBIGUOUS", async () => {
    const harness = createAttributionHarness({
      discounts: null,
      promotionCandidates: () => [
        candidate({ offerId: "offer-a", promotionMlId: "promotion-a" }),
        candidate({
          id: "history-2",
          offerId: "offer-b",
          promotionMlId: "promotion-b",
        }),
      ],
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "AMBIGUOUS");
    assert.equal(attribution.ignoredFromCampaignMetrics, true);
    assert.equal(attribution.promotionMlId, null);
    assert.equal(attribution.candidateCount, 2);
    assert.deepEqual(attribution.candidateOfferIds, ["offer-a", "offer-b"]);
  });

  it("ignora candidate, pending, eligible e invited", async () => {
    const harness = createAttributionHarness({
      discounts: null,
      promotionCandidates: () =>
        ["candidate", "pending", "eligible", "invited"].map(
          (status, index) =>
            candidate({
              id: `history-${index}`,
              promotionMlId: `promotion-${status}`,
              status,
            }),
        ),
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "NONE");
    assert.equal(attribution.ignoredFromCampaignMetrics, true);
    assert.equal(attribution.candidateCount, 0);
  });

  it("não vincula oferta canônica pertencente a outro item", async () => {
    const harness = createAttributionHarness({
      discounts: structuredDiscount({ offerId: "offer-wrong-item" }),
      offerCandidates: [],
      promotionCandidates: () => [],
      canonicalOffer: {
        item_id: "MLB-OTHER",
        promotion_id: "promotion-other-item",
        type: "DEAL",
      },
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.equal(attribution.attributionStatus, "NONE");
    assert.equal(attribution.promotionMlId, null);
    assert.equal(attribution.ignoredFromCampaignMetrics, true);
    assert.equal(harness.getOffer.mock.callCount(), 1);
    assert.equal(harness.syncSinglePromotion.mock.callCount(), 0);
  });
});

describe("ATTR-005/006/007 | falhas, valores e reatribuição", () => {
  it("propaga MarketplaceRateLimitError sem publicar atribuição parcial", async () => {
    const rateLimitError = new MarketplaceRateLimitError(
      "MERCADO_LIVRE",
      "order_discounts",
    );
    const harness = createAttributionHarness({ discountsError: rateLimitError });

    await assert.rejects(
      harness.service.attributeOrder("account-1", "order-1"),
      (error: unknown) => error === rateLimitError,
    );

    assert.equal(harness.replacements.length, 0);
    assert.equal(harness.rebuiltDates.length, 0);
  });

  it("persiste funding e rateio monetário determinísticos por linha", async () => {
    const harness = createAttributionHarness({
      order: buildOrder({
        totalAmount: 30,
        shippingCost: 3.01,
        taxesAmount: 1.01,
        orderItems: [
          {
            itemId: "MLB-1",
            title: "Produto",
            quantity: 2,
            unitPrice: 10,
            fullUnitPrice: 15,
            saleFee: 1.23,
          },
        ],
      }),
      discounts: structuredDiscount({
        offerId: "offer-1",
        fundingMode: "shared",
        total: 10.005,
        seller: 6.675,
        meli: 3.33,
      }),
      offerCandidates: [candidate()],
      catalogItems: new Map([
        [
          "MLB-1",
          {
            externalId: "MLB-1",
            cost: 3.335,
            sku: "SKU-CATALOG",
            variations: [],
          },
        ],
      ]),
    });

    await harness.service.attributeOrder("account-1", "order-1");

    const attribution = onlyAttribution(harness);
    assert.deepEqual(
      {
        quantity: attribution.quantity,
        unitPrice: attribution.unitPrice,
        fullUnitPrice: attribution.fullUnitPrice,
        shipping: attribution.shippingCostAllocated,
        tax: attribution.taxAmount,
        cost: attribution.costAmount,
        discountTotal: attribution.discountTotal,
        discountSeller: attribution.discountSeller,
        discountMeli: attribution.discountMeli,
        fundingMode: attribution.fundingMode,
        lineKey: attribution.orderLineKey,
      },
      {
        quantity: 2,
        unitPrice: 10,
        fullUnitPrice: 15,
        shipping: 2.01,
        tax: 0.67,
        cost: 6.67,
        discountTotal: 10.01,
        discountSeller: 6.68,
        discountMeli: 3.33,
        fundingMode: "shared",
        lineKey: "0:MLB-1:no-variation:10:2",
      },
    );
  });

  it("remove atribuições antigas e refaz o dia quando a order deixa de ser receita", async () => {
    const harness = createAttributionHarness({
      order: buildOrder({ status: "cancelled" }),
    });

    await harness.service.attributeOrder("account-1", "order-1");

    assert.deepEqual(harness.replacements, [
      {
        marketplaceAccountId: "account-1",
        orderExternalId: "order-1",
        inputs: [],
      },
    ]);
    assert.deepEqual(harness.rebuiltDates, [[soldAt]]);
    assert.equal(harness.findCatalogItems.mock.callCount(), 0);
    assert.equal(harness.getOrderDiscounts.mock.callCount(), 0);
  });
});
