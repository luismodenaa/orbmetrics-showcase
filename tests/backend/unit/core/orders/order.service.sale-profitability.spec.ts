import * as assert from "node:assert/strict";
import { test } from "node:test";
import { OrderService } from "@orbmetrics/core/orders/order.service";

test("sale profitability reuses the canonical order result calculation", async () => {
  const lookups: unknown[][] = [];
  const order = {
    id: "order-1",
    userId: "user-1",
    externalId: "external-1",
    marketplaceAccountId: "account-1",
    marketplace: "MERCADO_LIVRE",
    status: "paid",
    totalAmount: 200,
    shippingCost: 10,
    escrowAmount: null,
    shippingId: null,
    currencyId: "BRL",
    dateCreated: new Date("2026-08-01T12:00:00Z"),
    dateClosed: new Date("2026-08-01T12:01:00Z"),
    orderItems: [
      {
        itemId: "MLB-1",
        title: "Produto",
        quantity: 2,
        unitPrice: 100,
        saleFee: 20,
        discountAmount: 0,
      },
    ],
  };
  const service = new OrderService(
    {
      findByExternalIdForUser: async (...args: unknown[]) => {
        lookups.push(args);
        return order;
      },
      findShippingGroupSummaries: async () => new Map(),
    } as never,
    {
      findOrderFinancialsByExternalIdsForScope: async () => [
        {
          id: "item-1",
          externalId: "MLB-1",
          marketplaceAccountId: "account-1",
          cost: 50,
          thumbnail: null,
          permalink: null,
        },
      ],
    } as never,
    {
      sumTaxesByOrderId: async () => new Map([["order-1", 20]]),
    } as never,
    {} as never,
  );

  const result = await service.getSaleProfitability(
    "user-1",
    "account-1",
    "external-1",
  );

  assert.deepEqual(lookups, [["user-1", "account-1", "external-1"]]);
  assert.deepEqual(result, {
    orderId: "order-1",
    externalId: "external-1",
    marketplaceAccountId: "account-1",
    totalAmount: 200,
    marketplaceFees: 40,
    productCost: 100,
    accountTax: 20,
    shippingCost: 10,
    contributionAmount: 30,
    contributionMarginPercent: 15,
    hasAllCostData: true,
  });
});

test("sale profitability stops when the tenant-scoped order is absent", async () => {
  let itemLookupCalled = false;
  const service = new OrderService(
    { findByExternalIdForUser: async () => null } as never,
    {
      findOrderFinancialsByExternalIdsForScope: async () => {
        itemLookupCalled = true;
        return [];
      },
    } as never,
    {} as never,
    {} as never,
  );

  assert.equal(
    await service.getSaleProfitability("other-user", "account-1", "external-1"),
    null,
  );
  assert.equal(itemLookupCalled, false);
});

test("order service delegates scopes and paginates empty results", async () => {
  const calls: Array<[string, unknown[]]> = [];
  const repository = {
    findByUserId: async (...args: unknown[]) => { calls.push(["findByUserId", args]); return []; },
    findByMarketplaceAccountId: async (...args: unknown[]) => { calls.push(["findByMarketplaceAccountId", args]); return []; },
    findPaginatedForList: async (...args: unknown[]) => { calls.push(["findPaginatedForList", args]); return { orders: [], total: 0 }; },
    findShippingGroupSummaries: async () => new Map(),
  };
  const scope = { resolve: async () => ["resolved-account"] };
  const service = new OrderService(
    repository as never,
    { findOrderFinancialsByExternalIdsForScope: async () => { throw new Error("não deveria consultar"); } } as never,
    { sumTaxesByOrderId: async () => new Map() } as never,
    scope as never,
  );

  await service.getOrdersByUser("user", "MERCADO_LIVRE" as never, 10, 2);
  await service.getOrdersByUser("user");
  await service.findByMarketplaceAccountId("account");
  assert.deepEqual(await service.findPaginatedForList("user", { page: 2, limit: 25 } as never), {
    orders: [], total: 0, page: 2, limit: 25, totalPages: 0,
  });
  assert.deepEqual(await service.findPaginatedForList("user", { accountIds: ["explicit"] } as never), {
    orders: [], total: 0, page: 1, limit: 50, totalPages: 0,
  });
  assert.deepEqual(calls[0], ["findByUserId", ["user", { marketplace: "MERCADO_LIVRE" }, 10, 2]]);
  assert.deepEqual(calls[1], ["findByUserId", ["user", undefined, undefined, undefined]]);
  assert.equal(calls.some(([method]) => method === "findByMarketplaceAccountId"), true);
});

test("order service enriches variable, missing and grouped shipping costs", async () => {
  const orders = [
    {
      id: "order-1", externalId: "ext-1", marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
      status: "paid", totalAmount: 100, shippingCost: 12, escrowAmount: 80, shippingId: "shipment-1", currencyId: "BRL",
      dateCreated: new Date("2026-08-01T00:00:00Z"), dateClosed: null,
      orderItems: [
        { itemId: "variable", variationId: "v1", title: "V", quantity: 2, unitPrice: 30, saleFee: 3, discountAmount: 10, listingTypeId: "gold", listingTypeLabel: "Premium", raw: {} },
        { itemId: "missing", title: "M", quantity: 1, unitPrice: 40, thumbnail: "raw-thumb", raw: { image_info: { image_url: "nested-thumb" } } },
      ],
    },
  ];
  const repository = {
    findPaginatedForList: async () => ({ orders, total: 1 }),
    findShippingGroupSummaries: async () => new Map([["account-1:shipment-1", { orderCount: 2, totalCost: 20 }]]),
  };
  const service = new OrderService(
    repository as never,
    { findOrderFinancialsByExternalIdsForScope: async () => [
      { id: "item-v", externalId: "variable", marketplaceAccountId: "account-1", cost: 999, thumbnail: "item-thumb", permalink: "url", variations: [{ externalVariationId: "v1", cost: 5 }] },
      { id: "item-m", externalId: "missing", marketplaceAccountId: "account-1", cost: null, thumbnail: null, permalink: null, variations: [] },
    ] } as never,
    { sumTaxesByOrderId: async () => new Map([["order-1", 7]]) } as never,
    { resolve: async () => ["account-1"] } as never,
  );
  const result = await service.findPaginatedForList("user", {} as never);
  const order = result.orders[0]!;
  assert.equal(order.marketplaceUrl, "https://www.mercadolivre.com.br/vendas/ext-1/detalhe");
  assert.equal(order.dateClosed, null);
  assert.equal(order.costTotal, 10);
  assert.equal(order.accountTaxTotal, 7);
  assert.equal(order.shippingGroupSize, 2);
  assert.equal(order.shippingTotalCost, 20);
  assert.equal(order.repasse, 80);
  assert.equal(order.resultado, 63);
  assert.equal(order.hasAllCostData, false);
  assert.equal(order.items[0]!.thumbnail, "item-thumb");
  assert.equal(order.items[1]!.thumbnail, "raw-thumb");
});

test("order service treats a Shopee default model as an item without variation", async () => {
  const service = new OrderService(
    {
      findPaginatedForList: async () => ({ orders: [order], total: 1 }),
      findShippingGroupSummaries: async () => new Map(),
    } as never,
    {
      findOrderFinancialsByExternalIdsForScope: async () => [
        {
          id: "item-1",
          externalId: "item-1",
          marketplaceAccountId: "account-1",
          cost: null,
          variations: [],
        },
      ],
    } as never,
    { sumTaxesByOrderId: async () => new Map() } as never,
    { resolve: async () => ["account-1"] } as never,
  );
  const order = {
    id: "order-1",
    externalId: "order-1",
    marketplaceAccountId: "account-1",
    marketplace: "SHOPEE",
    status: "paid",
    totalAmount: 19,
    shippingCost: 0,
    escrowAmount: null,
    shippingId: null,
    currencyId: "BRL",
    dateCreated: new Date("2026-08-27T00:00:00Z"), dateClosed: null,
    orderItems: [{
      itemId: "item-1",
      variationId: "0",
      title: "Produto simples",
      quantity: 1,
      unitPrice: 19,
      saleFee: 0,
      discountAmount: 0,
    }],
  };

  const result = await service.findPaginatedForList("user-1", {} as never);

  assert.equal(result.orders[0]?.items[0]?.variationId, null);
});

test("order service keeps a variable item without its recorded variation incomplete", async () => {
  const order = {
    id: "order-1",
    externalId: "order-1",
    marketplaceAccountId: "account-1",
    marketplace: "MERCADO_LIVRE",
    status: "paid",
    totalAmount: 19,
    shippingCost: 0,
    escrowAmount: null,
    shippingId: null,
    currencyId: "BRL",
    dateCreated: new Date("2026-08-27T00:00:00Z"),
    dateClosed: null,
    orderItems: [{
      itemId: "item-1",
      title: "Produto variável",
      quantity: 1,
      unitPrice: 19,
      saleFee: 0,
      discountAmount: 0,
    }],
  };
  const service = new OrderService(
    {
      findPaginatedForList: async () => ({ orders: [order], total: 1 }),
      findShippingGroupSummaries: async () => new Map(),
    } as never,
    {
      findOrderFinancialsByExternalIdsForScope: async () => [
        {
          id: "item-1",
          externalId: "item-1",
          marketplaceAccountId: "account-1",
          cost: 10,
          variations: [{ externalVariationId: "v1", cost: 10 }],
        },
      ],
    } as never,
    { sumTaxesByOrderId: async () => new Map() } as never,
    { resolve: async () => ["account-1"] } as never,
  );

  const result = await service.findPaginatedForList("user-1", {} as never);

  assert.equal(result.orders[0]?.items[0]?.variationId, null);
  assert.equal(result.orders[0]?.items[0]?.cost, null);
});

test("order service zeros cancelled orders and covers safe helper fallbacks", async () => {
  const service = new OrderService(
    { findShippingGroupSummaries: async () => new Map() } as never,
    {} as never,
    { sumTaxesByOrderId: async () => new Map() } as never,
    {} as never,
  );
  const internal = service as any;
  const order = {
    id: "cancelled", externalId: "x", marketplaceAccountId: "account", marketplace: "SHOPEE", status: "cancelled",
    totalAmount: 0, shippingCost: 10, escrowAmount: null, shippingId: null, currencyId: "BRL",
    dateCreated: new Date("2026-08-01T00:00:00Z"), dateClosed: new Date("2026-08-02T00:00:00Z"),
    orderItems: [{ itemId: "parent", variationId: "unknown", title: "P", quantity: 1, unitPrice: 0, saleFee: null, discountAmount: null, raw: { image_info: { image_url: " nested " } } }],
  };
  const itemMap = new Map([["parent:account", { id: "p", externalId: "parent", marketplaceAccountId: "account", cost: 5, variations: [{ externalVariationId: "v1", cost: 2 }] }]]);
  const result = internal._enrichOrder(order, itemMap, 20);
  assert.equal(result.marketplaceUrl, null);
  assert.equal(result.commission, 0);
  assert.equal(result.costTotal, 0);
  assert.equal(result.accountTaxTotal, 0);
  assert.equal(result.shippingCost, 0);
  assert.equal(result.shippingTotalCost, 0);
  assert.equal(result.repasse, 0);
  assert.equal(result.commissionPct, 0);
  assert.equal(result.discountPct, 0);
  assert.equal(result.hasAllCostData, true);
  assert.equal(result.items[0].cost, null);
  assert.equal(result.items[0].thumbnail, " nested ");
  assert.equal(internal._buildOrderUrl("OTHER", "x"), null);
  assert.equal(internal.shippingGroupKey("a", "s"), "a:s");
  assert.equal(internal.orderItemRawThumbnail(null), null);
  assert.equal(internal.orderItemRawThumbnail({}), null);
  assert.equal(internal.orderItemRawThumbnail({ image_info: [] }), null);
  assert.equal(internal.orderItemRawThumbnail({ image_info: { image_url: " " } }), null);
  assert.equal(internal.orderItemRawThumbnail({ image_info: { image_url: 1 } }), null);
});
