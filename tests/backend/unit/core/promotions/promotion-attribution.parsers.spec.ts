import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { PromotionAttributionService } from "@orbmetrics/core/promotions/promotion-attribution.service";
import { MlRateLimitError } from "@orbmetrics/core/integrations/mercadolivre/errors/ml-rate-limit.error";

function createHarness(options: {
  order?: any;
  discounts?: unknown;
  catalog?: Map<string, unknown>;
  getDiscountsError?: unknown;
  getOffer?: () => unknown;
  syncPromotion?: () => unknown;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const repository = new Proxy({
    findOrderForAttribution: () => options.order ?? null,
    replaceOrderAttributions: () => undefined,
    rebuildDailySnapshotsForDates: () => undefined,
    findCatalogItems: () => options.catalog ?? new Map(),
    getPromotionPerformance: (params: unknown) => params,
    getPromotionsPerformanceOverview: (params: unknown) => params,
  } as Record<string, (...args: any[]) => unknown>, {
    get(source, property: string) {
      return (...args: unknown[]) => {
        calls.push({ method: property, args });
        if (!(property in source)) return Promise.resolve([]);
        return Promise.resolve(source[property](...args));
      };
    },
  });
  const service = new PromotionAttributionService(
    repository as never,
    { resolve: () => ({ getOrderDiscounts: async () => {
      if (options.getDiscountsError !== undefined) throw options.getDiscountsError;
      return options.discounts ?? null;
    } }) } as never,
    {
      getOffer: async () => options.getOffer?.() ?? ({ item_id: "MLB1", promotion_id: "PROMO1", type: "DOD" }),
      syncSinglePromotion: async () => options.syncPromotion?.() ?? null,
    } as never,
  );
  return { service, calls };
}

describe("PromotionAttributionService | períodos e parsers", () => {
  it("delega performance e resolve todos os presets de overview", async () => {
    const { service } = createHarness();
    assert.deepEqual(await service.getPerformance({ marketplaceAccountId: "account-1", promotionMlId: "promo-1" }), { marketplaceAccountId: "account-1", promotionMlId: "promo-1" });
    for (const [period, days, label] of [
      ["yesterday", 0, "Ontem"], ["1d", 0, "Hoje"], ["7d", 6, "7 dias"],
      ["14d", 13, "14 dias"], ["30d", 29, "30 dias"], ["last_7_days", 6, "7 dias"],
      ["last_30_days", 29, "30 dias"], ["current_month", 29, "30 dias"], ["invalid", 6, "7 dias"],
    ] as const) {
      const result = await service.getOverview({ marketplaceAccountIds: ["account-1"], period, timezone: "America/Sao_Paulo" }) as any;
      assert.equal(result.period.label, label);
      const difference = Math.round((result.period.dateTo.getTime() - result.period.dateFrom.getTime()) / 86_400_000);
      assert.equal(difference, days);
    }
    const custom = await service.getOverview({ marketplaceAccountIds: ["account-1"], period: "custom", dateFrom: "2026-08-01", dateTo: "2026-08-03", timezone: "UTC" }) as any;
    assert.equal(custom.period.key, "custom");
    assert.equal(custom.period.dateFrom.toISOString(), "2026-08-01T00:00:00.000Z");
  });

  it("retorna cedo para pedido ausente, vazio ou sem receita", async () => {
    const missing = createHarness();
    await missing.service.attributeOrder("account-1", "missing");
    assert.equal(missing.calls.length, 1);

    const empty = createHarness({ order: {
      userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE, status: "paid",
      dateCreated: new Date(), dateClosed: null, orderItems: "invalid", totalAmount: 0,
      shippingCost: 0, taxesAmount: 0,
    } });
    await empty.service.attributeOrder("account-1", "empty");
    assert.equal(empty.calls.some((call) => call.method === "replaceOrderAttributions"), false);

    const canceled = createHarness({ order: {
      userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE, status: "cancelled",
      dateCreated: new Date(), dateClosed: new Date(), orderItems: [], totalAmount: 0,
      shippingCost: 0, taxesAmount: 0,
    } });
    await canceled.service.attributeOrder("account-1", "cancelled");
    assert.deepEqual(canceled.calls.find((call) => call.method === "replaceOrderAttributions")?.args[2], []);
    assert.equal(canceled.calls.some((call) => call.method === "rebuildDailySnapshotsForDates"), true);
  });

  it("rateia pedido zerado e resolve custos e SKUs pelos fallbacks do catálogo", async () => {
    const soldAt = new Date("2026-08-21T12:00:00.000Z");
    const { service, calls } = createHarness({
      order: {
        userId: "user-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        status: "paid",
        dateCreated: soldAt,
        dateClosed: null,
        totalAmount: 0,
        shippingCost: 10,
        taxesAmount: 5,
        orderItems: [
          { itemId: "MLB1", variationId: "v1", unitPrice: 10, quantity: 2 },
          { itemId: "MLB2", unitPrice: 5, quantity: 1 },
          { itemId: "MLB3", variationId: "missing", unitPrice: 1, quantity: 1 },
        ],
      },
      catalog: new Map([
        ["MLB1", { externalId: "MLB1", sku: "BASE", cost: 99, variations: [{ externalVariationId: "v1", sku: "VAR", cost: 3 }] }],
        ["MLB2", { externalId: "MLB2", sku: "SIMPLE", cost: 4, variations: [] }],
        ["MLB3", { externalId: "MLB3", sku: null, cost: 8, variations: [{ externalVariationId: "other", sku: null, cost: null }] }],
      ]),
    });

    await service.attributeOrder("account-1", "order-1");

    const persisted = calls.find((call) => call.method === "replaceOrderAttributions")!
      .args[2] as Array<Record<string, unknown>>;
    assert.equal(persisted[0]!.sellerSku, "VAR");
    assert.equal(persisted[0]!.costAmount, 6);
    assert.equal(persisted[1]!.sellerSku, "SIMPLE");
    assert.equal(persisted[1]!.costAmount, 4);
    assert.equal(persisted[2]!.sellerSku, null);
    assert.equal(persisted[2]!.costAmount, 0);
    assert.equal(persisted.every((row) => row.shippingCostAllocated === 0), true);
  });

  it("normaliza itens válidos e ignora payloads incompletos", () => {
    const { service } = createHarness();
    const parse = (service as any).parseOrderItems.bind(service);
    const result = parse([
      null,
      { itemId: "", unitPrice: 10, quantity: 1 },
      { itemId: "MLB0", unitPrice: 10, quantity: 0 },
      { itemId: "MLB1", title: 123, unitPrice: "80", quantity: "2", saleFee: "5", sellerSku: "SKU", variationId: "v1", raw: { full_unit_price: 100 } },
      { itemId: "MLB2", unitPrice: 50, quantity: 2, grossPrice: 120, fullUnitPrice: 120 },
      { itemId: "MLB3", unitPrice: 20, quantity: 3, discountAmount: 7 },
      { itemId: "MLB4", unitPrice: 10, quantity: 2, fullUnitPrice: 12 },
    ]);
    assert.equal(result.length, 4);
    assert.deepEqual(
      result.map((item: any) => ({ id: item.itemId, quantity: item.quantity, full: item.fullUnitPrice, discount: item.discountAmount })),
      [
        { id: "MLB1", quantity: 2, full: 100, discount: 40 },
        { id: "MLB2", quantity: 2, full: 60, discount: 20 },
        { id: "MLB3", quantity: 3, full: null, discount: 7 },
        { id: "MLB4", quantity: 2, full: 12, discount: 4 },
      ],
    );
    assert.deepEqual(parse({}), []);
  });

  it("extrai sinal estruturado com rateio seller/Meli", () => {
    const { service } = createHarness();
    const parsedItem = (service as any).parseOrderItems([{ itemId: "MLB1", unitPrice: 80, quantity: 1 }])[0];
    const signal = (service as any).extractDiscountSignal({
      details: [
        { offer_id: "offer-1", promotion_id: "promo-1", funding_mode: "shared", items: [{ id: "MLB1", amounts: { total: 20, seller: 8, meli: 12 } }] },
      ],
    }, parsedItem, 1);
    assert.deepEqual(
      { offerId: signal.offerId, promotionMlId: signal.promotionMlId, fundingMode: signal.fundingMode, total: signal.discountTotal, seller: signal.discountSeller, meli: signal.discountMeli },
      { offerId: "offer-1", promotionMlId: "promo-1", fundingMode: "shared", total: 20, seller: 8, meli: 12 },
    );
  });

  it("extrai descontos genéricos aninhados e evita ambiguidade", () => {
    const { service } = createHarness();
    const parsedItem = (service as any).parseOrderItems([{ itemId: "MLB1", unitPrice: 80, quantity: 1 }])[0];
    const signal = (service as any).extractDiscountSignal({ wrapper: [
      { item_id: "MLB1", offer_id: "offer-1", promotion_id: "promo-1", funding_mode: "meli", discount: { amount: "20", seller: "5" } },
      { item_id: "MLB1", offer_id: "offer-1", promotion_id: "promo-1", funding_mode: "meli", discount_amount: 10, seller: 2 },
    ] }, parsedItem, 1);
    assert.equal(signal.offerId, "offer-1");
    assert.equal(signal.discountTotal, 30);
    assert.equal(signal.discountSeller, 7);
    assert.equal(signal.discountMeli, 23);

    const ambiguous = (service as any).extractDiscountSignal([
      { item_id: "OTHER", offer_id: "a", discount: 1 },
      { item_id: "OTHER2", offer_id: "b", discount: 2 },
    ], parsedItem, 2);
    assert.equal(ambiguous.offerId, null);
    assert.equal(ambiguous.discountTotal, null);
  });

  it("cobre helpers de funding, coletores e JSON defensivo", () => {
    const { service } = createHarness();
    const instance = service as any;
    assert.equal(instance.defaultSellerDiscount({ discountTotal: 20, fundingMode: "meli", discountSeller: null, discountMeli: null }, { discountAmount: 10 }), 0);
    assert.equal(instance.defaultSellerDiscount({ discountTotal: null, fundingMode: "seller", discountSeller: null, discountMeli: null }, { discountAmount: 10 }), 10);
    assert.equal(instance.collectObjects([1, { a: [{ b: 2 }] }]).length, 2);
    assert.deepEqual(instance.collectStringValues({ offer_id: 123, nested: [{ offerId: "a" }] }, ["offer_id", "offerId"]), ["123", "a"]);
    assert.deepEqual(instance.collectNumberValues({ amount: "-2", nested: [{ amount: "bad" }, { amount: 3 }] }, ["amount"]), [2, 3]);
    assert.equal(instance.optionalNumber(Number.NaN), null);
    assert.equal(instance.optionalNumber("bad"), null);
    assert.equal(instance.valueAtPath({ a: 1 }, ["a", "b"]), null);
    assert.deepEqual(instance.toJsonInput(undefined, { fallback: true }), { fallback: true });
    assert.deepEqual(instance.collectNumberValues({ amount: {} }, ["amount"]), []);
  });

  it("cobre candidatos, preços, chaves e sinais auxiliares", () => {
    const instance = createHarness().service as any;
    const candidates = [
      { promotionMlId: "p1", offerId: "o1", status: "candidate", dealPrice: 10 },
      { promotionMlId: "p1", offerId: "o1", status: "active", dealPrice: 10 },
      { promotionMlId: "p2", offerId: null, status: "paused", dealPrice: null },
      { promotionMlId: "p2", offerId: "o2", status: "active", dealPrice: 11 },
    ];
    assert.deepEqual(instance.filterUsableCandidates(candidates).map((value: any) => value.status), ["active", "paused", "active"]);
    assert.deepEqual(instance.uniquePromotionCandidates(candidates).map((value: any) => value.promotionMlId), ["p1", "p2"]);
    assert.equal(instance.priceMatches(candidates[1], { unitPrice: 10.04 }), true);
    assert.equal(instance.priceMatches(candidates[1], { unitPrice: 10.06 }), false);
    assert.equal(instance.priceMatches(candidates[2], { unitPrice: 10 }), false);
    assert.deepEqual(instance.offerIds(candidates), ["o1", "o2"]);
    assert.equal(instance.orderLineKey({ itemId: "MLB1", variationId: null, unitPrice: 10, quantity: 2 }, 0), "0:MLB1:no-variation:10:2");
    assert.equal(instance.orderLineKey({ itemId: "MLB1", variationId: "v1", unitPrice: 10, quantity: 2 }, 1), "1:MLB1:v1:10:2");
    assert.equal(instance.nodeLooksLikeDiscount({ safe: true }), false);
    assert.equal(instance.nodeLooksLikeDiscount({ promotion_id: "p" }), true);
    assert.equal(instance.nodeMentionsItem({ nested: { id: "MLB1" } }, "MLB1", null), true);
    assert.equal(instance.nodeMentionsItem({ id: "OTHER" }, "MLB1", null), false);
    assert.equal(instance.hasB2bSignal(null), false);
    assert.equal(instance.hasB2bSignal({ flow: "B2B" }), true);
    assert.equal(instance.hasB2bSignal({ flow: "normal" }), false);
  });

  it("normaliza todas as fontes de descontos estruturados e genéricos", () => {
    const instance = createHarness().service as any;
    assert.equal(instance.extractDiscountAmount({ safe: 1 }), null);
    assert.equal(instance.extractDiscountAmount({ amount: 2, nested: { amount: 5 } }), 5);
    assert.equal(instance.extractDiscountFundingAmounts({ safe: 1 }), null);
    assert.deepEqual(instance.extractDiscountFundingAmounts({ amount: 10 }), { total: 10, seller: null, meli: null });
    assert.deepEqual(instance.extractDiscountFundingAmounts({ amount: 10, seller: 20 }), { total: 10, seller: 10, meli: 0 });

    assert.equal(instance.extractDiscountFundingAmountsFromItem({}), null);
    assert.deepEqual(instance.extractDiscountFundingAmountsFromItem({ amounts: { amount: 10, seller: 3 } }), { total: 10, seller: 3, meli: 7 });
    assert.deepEqual(instance.extractDiscountFundingAmountsFromItem({ discount_amount: 10, marketplace: 8 }), { total: 10, seller: null, meli: 8 });
    assert.deepEqual(instance.extractDiscountFundingAmountsFromItem({ discountAmount: 10, meli: 6, seller: 4 }), { total: 10, seller: 4, meli: 6 });

    const detail = { offer_id: "o", items: [{ id: "MLB1", amount: 10 }] };
    assert.deepEqual(instance.collectDiscountDetails({ details: [detail, null, detail] }), [detail]);
    assert.deepEqual(instance.collectDiscountDetails([{ funding_mode: "seller", items: [{ id: "MLB1" }] }, 1]), [{ funding_mode: "seller", items: [{ id: "MLB1" }] }]);
    assert.deepEqual(instance.collectDiscountDetails({ items: [] }), []);
    assert.equal(instance.discountItemMatches({ id: "MLB1" }, "MLB1", null), true);
    assert.equal(instance.discountItemMatches({ id: "OTHER" }, "MLB1", null), false);

    assert.deepEqual(instance.collectStringValues([null, { offer_id: "o", nested: { offer_id: null } }], ["offer_id"]), ["o"]);
    assert.deepEqual(instance.collectNumberValues([null, { amount: -2, nested: { amount: "3", bad: {} } }], ["amount"]), [2, 3]);
    assert.deepEqual(instance.uniqueStrings(["a", "", "a", "b"]), ["a", "b"]);
    assert.deepEqual([instance.optionalString(null), instance.optionalString(undefined), instance.optionalString(""), instance.optionalString(0)], [null, null, null, "0"]);
    assert.deepEqual([instance.optionalNumber(1), instance.optionalNumber(Number.NaN), instance.optionalNumber("2"), instance.optionalNumber("bad"), instance.optionalNumber({})], [1, null, 2, null, null]);
    assert.equal(instance.numberFromPaths({ a: { b: "3" } }, [["x"], ["a", "b"]]), 3);
    assert.equal(instance.numberFromPaths({}, [["x"]]), null);
    assert.equal(instance.valueAtPath(null, ["x"]), null);
    assert.equal(instance.isRecord([]), false);
    assert.equal(instance.isRecord({}), true);
    assert.equal(instance.toJsonInput(null, "fallback"), "fallback");
    assert.deepEqual(instance.toJsonInput({ a: 1 }), { a: 1 });
  });

  it("cobre sinais vazios, fallback monoitem e ambiguidades", () => {
    const instance = createHarness().service as any;
    const item = instance.parseOrderItems([{ itemId: "MLB1", unitPrice: 80, quantity: 1, discountAmount: 20 }])[0];
    assert.deepEqual(instance.extractDiscountSignal(null, item, 1), instance.emptyDiscountSignal(null));
    const fallback = instance.extractStructuredDiscountSignal({ details: [{ offer_id: "o", items: [{ amounts: { total: 20 } }] }] }, item, 1);
    assert.equal(fallback.discountTotal, 20);
    assert.equal(fallback.discountSeller, null);
    assert.equal(fallback.discountMeli, null);
    assert.equal(instance.extractStructuredDiscountSignal({ details: [{ items: [{ id: "OTHER", amount: 10 }, { id: "OTHER2", amount: 10 }] }] }, item, 2), null);
    assert.equal(instance.extractStructuredDiscountSignal({ details: [{ items: [{ id: "MLB1" }] }] }, item, 1), null);

    const ambiguous = instance.extractDiscountSignal({ wrappers: [
      { item_id: "MLB1", offer_id: "o1", promotion_id: "p1", funding_mode: "seller", discount_amount: 10 },
      { item_id: "MLB1", offer_id: "o2", promotion_id: "p2", funding_mode: "meli", discount_amount: 5 },
    ] }, item, 1);
    assert.equal(ambiguous.offerId, null);
    assert.equal(ambiguous.promotionMlId, null);
    assert.equal(ambiguous.fundingMode, null);
    assert.equal(ambiguous.discountTotal, 15);
    assert.equal(ambiguous.discountSeller, null);
    assert.equal(ambiguous.discountMeli, null);
  });

  it("cobre B2B sem candidato, cache de oferta e falhas defensivas", async () => {
    const harness = createHarness({
      getDiscountsError: "discounts indisponíveis",
    });
    const instance = harness.service as any;
    const item = instance.parseOrderItems([
      { itemId: "MLB1", unitPrice: 10, quantity: 1 },
    ])[0];

    const b2b = await instance.resolveAttribution(
      "account-1",
      item,
      new Date("2026-08-21T12:00:00.000Z"),
      instance.emptyDiscountSignal({ flow: "B2B" }),
    );
    assert.equal(b2b.status, "EXPLICIT_FLOW_ONLY");
    assert.equal(b2b.method, "order_context.flow");

    const first = await instance.getCanonicalOfferOnce("account-1", "offer-1");
    const second = await instance.getCanonicalOfferOnce("account-1", "offer-1");
    assert.deepEqual(second, first);

    const expiredKey = "account-1:expired";
    instance.canonicalOfferCache.set(expiredKey, {
      value: first,
      expiresAt: 0,
    });
    assert.deepEqual(
      await instance.getCanonicalOfferOnce("account-1", "expired"),
      first,
    );

    assert.equal(
      await instance.getOrderDiscountsSafe(
        Marketplace.MERCADO_LIVRE,
        "account-1",
        "order-1",
      ),
      null,
    );

    const limited = createHarness({
      getDiscountsError: new MlRateLimitError("orders"),
    }).service as any;
    await assert.rejects(
      limited.getOrderDiscountsSafe(
        Marketplace.MERCADO_LIVRE,
        "account-1",
        "order-1",
      ),
      (error: unknown) => error instanceof MlRateLimitError,
    );
  });
});
