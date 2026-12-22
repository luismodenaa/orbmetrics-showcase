import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OrderCostsQuery } from "@orbmetrics/core/orders/order-costs.query";

function createQuery(orders: any[] = []) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const orderRepository = {
    findConfirmedOrdersForMetrics: async (...args: unknown[]) => {
      calls.push({ method: "findConfirmedOrdersForMetrics", args });
      return orders;
    },
    sumShippingForMetrics: async (...args: unknown[]) => {
      calls.push({ method: "sumShippingForMetrics", args });
      return 12.34;
    },
  };
  const tax = {
    createTaxAmountResolver: async () => (order: { tax?: number }) => order.tax ?? 0,
    sumTaxesForOrders: async (rows: unknown[]) => {
      calls.push({ method: "sumTaxesForOrders", args: [rows] });
      return 7.5;
    },
    sumTaxesByItem: async (rows: unknown[]) => {
      calls.push({ method: "sumTaxesByItem", args: [rows] });
      return new Map([["tax-item", 7.5]]);
    },
  };
  return { calls, query: new OrderCostsQuery(orderRepository as never, tax as never) };
}

const date = (day: number) => new Date(Date.UTC(2026, 7, day, 12));
const order = (overrides: Record<string, unknown> = {}) => ({
  marketplaceAccountId: "account-1",
  marketplace: "MERCADO_LIVRE",
  status: "paid",
  dateCreated: date(1),
  dateClosed: date(1),
  totalAmount: 100,
  marketplaceFeeAmount: null,
  shippingCost: 10,
  tax: 5,
  orderItems: [
    { itemId: "MLB1", title: "A", unitPrice: 60, quantity: 1, saleFee: 6 },
    { item_id: "MLB2", title: "B", unit_price: 40, quantity: 1, sale_fee: 4 },
  ],
  ...overrides,
});

describe("OrderCostsQuery", () => {
  it("soma taxa explícita por item, por pedido e fallback por venda", async () => {
    const { query, calls } = createQuery([
      order(),
      order({ marketplaceFeeAmount: 12, orderItems: [{ itemId: "MLB3", unitPrice: 100, quantity: 1 }] }),
      order({ totalAmount: 200, orderItems: null }),
    ]);
    assert.equal(await query.sumFees("user-1", date(1), date(2), "America/Sao_Paulo", "MERCADO_LIVRE", ["account-1"]), 50);
    const request = calls[0]!.args;
    assert.equal(request[3], "MERCADO_LIVRE");
    assert.deepEqual(request[4], ["account-1"]);
    assert.equal((request[1] as Date).toISOString(), "2026-08-01T03:00:00.000Z");

    const invalid = createQuery([]);
    await invalid.query.sumFees("user-1", date(1), date(2), "UTC", "INVALID");
    assert.equal(invalid.calls[0]!.args[3], undefined);
  });

  it("calcula ranges em uma leitura e preserva breakdown por item", async () => {
    const current = order({ dateClosed: date(10), tax: 5 });
    const previous = order({
      dateClosed: date(2),
      status: "refunded",
      tax: 3,
      marketplaceFeeAmount: 10,
      orderItems: [
        { itemId: "MLB1", unitPrice: 75, quantity: 1 },
        { itemId: "MLB2", unitPrice: 25, quantity: 1 },
      ],
    });
    const cancelled = order({ dateClosed: date(10), status: "cancelled" });
    const { query, calls } = createQuery([current, previous, cancelled]);
    const result = await query.getDashboardCostsForRanges(
      "user-1",
      { dateFrom: date(8), dateTo: date(15) },
      { dateFrom: date(1), dateTo: date(7) },
      "UTC",
      "MERCADO_LIVRE",
      ["account-1"],
    );
    assert.deepEqual(
      { fees: result.current.fees, shipping: result.current.shipping, accountTax: result.current.accountTax, refundedOrders: result.current.refundedOrders },
      { fees: 10, shipping: 10, accountTax: 5, refundedOrders: 0 },
    );
    assert.deepEqual(
      { fees: result.previous.fees, shipping: result.previous.shipping, accountTax: result.previous.accountTax, refundedOrders: result.previous.refundedOrders },
      { fees: 0, shipping: 0, accountTax: 0, refundedOrders: 1 },
    );
    assert.equal(result.current.itemBreakdown?.feesByItem.size, 2);
    assert.equal(result.current.itemBreakdown?.shippingByItem.size, 2);
    assert.equal(result.current.itemBreakdown?.accountTaxByItem.size, 2);
    assert.equal(calls[0]!.args[5], true);
  });

  it("agrega períodos e retorna zeros sem consultar conta vazia", async () => {
    const periods = [
      { dateFrom: date(1), dateTo: date(5) },
      { dateFrom: date(6), dateTo: date(10) },
    ];
    const { query, calls } = createQuery([order({ dateClosed: date(2) }), order({ dateClosed: date(8), shippingCost: 5, tax: 2 })]);
    const metrics = await query.getCostsForPeriods("user-1", periods, "UTC");
    assert.deepEqual(metrics.map((row) => row.shipping), [10, 5]);
    assert.deepEqual(metrics.map((row) => row.accountTax), [5, 2]);
    assert.equal("itemBreakdown" in metrics[0]!, false);
    assert.deepEqual(await query.getCostsForPeriods("user-1", [], "UTC"), []);
    assert.deepEqual(await query.getCostsForPeriods("user-1", periods, "UTC", undefined, []), [
      { fees: 0, shipping: 0, accountTax: 0, refundedOrders: 0 },
      { fees: 0, shipping: 0, accountTax: 0, refundedOrders: 0 },
    ]);
    assert.equal(calls.filter((call) => call.method === "findConfirmedOrdersForMetrics").length, 1);
  });

  it("rateia fee de pedido e usa fallback de 14% somente no item sem taxa", async () => {
    const { query } = createQuery([
      order({
        marketplaceFeeAmount: 20,
        orderItems: [
          { itemId: "MLB1", unitPrice: 75, quantity: 1 },
          { itemId: "MLB2", unitPrice: 25, quantity: 1 },
        ],
      }),
      order({
        marketplaceAccountId: "account-2",
        marketplaceFeeAmount: null,
        orderItems: [{ itemId: "MLB3", unitPrice: 50, quantity: 2 }],
      }),
      order({ orderItems: "invalid" }),
    ]);
    const fees = await query.sumFeesByItem("user-1", date(1), date(2), "UTC");
    assert.deepEqual([...fees.values()].sort((a, b) => a - b), [5, 14, 15]);
  });

  it("rateia frete por receita e ignora frete ou payload inválido", async () => {
    const { query } = createQuery([
      order({ shippingCost: 12, orderItems: [
        { itemId: "MLB1", unitPrice: 75, quantity: 1 },
        { itemId: "MLB2", unitPrice: 25, quantity: 1 },
      ] }),
      order({ shippingCost: 0 }),
      order({ shippingCost: 10, orderItems: [] }),
      order({ shippingCost: 10, orderItems: [{ itemId: "MLB3", unitPrice: 0, quantity: 1 }] }),
    ]);
    const shipping = await query.sumShippingByItem("user-1", date(1), date(2), "UTC");
    assert.deepEqual([...shipping.values()].sort((a, b) => a - b), [3, 9]);
  });

  it("delega frete e impostos usando os mesmos bounds canônicos", async () => {
    const { query, calls } = createQuery([order()]);
    assert.equal(await query.sumShipping("user-1", date(1), date(2), "UTC"), 12.34);
    assert.equal(await query.sumAccountTax("user-1", date(1), date(2), "UTC"), 7.5);
    assert.deepEqual(await query.sumAccountTaxByItem("user-1", date(1), date(2), "UTC"), new Map([["tax-item", 7.5]]));
    assert.equal(calls.some((call) => call.method === "sumShippingForMetrics"), true);
    assert.equal(calls.some((call) => call.method === "sumTaxesForOrders"), true);
    assert.equal(calls.some((call) => call.method === "sumTaxesByItem"), true);
  });

  it("normaliza aliases, ausências e acumuladores defensivos", () => {
    const internal = createQuery().query as any;
    assert.equal(internal.itemRevenue({ unit_price: 10 }), 10);
    assert.equal(internal.itemRevenue({}), 0);
    assert.equal(internal.marketplaceFeeForOrder({
      totalAmount: 100,
      marketplaceFeeAmount: Number.NaN,
      orderItems: [{ sale_fee: 2 }],
    }), 2);
    assert.equal(internal.round(internal.marketplaceFeeForOrder({
      totalAmount: 100,
      marketplaceFeeAmount: Number.NaN,
      orderItems: [{ quantity: 1 }],
    })), 14);
    assert.equal(internal.numberFromUnknown("10"), 0);

    const accumulator = internal.createMetricsAccumulator(true);
    internal.accumulateOrderCosts(accumulator, order({
      orderItems: [
        { unit_price: 10, sale_fee: 1 },
        { item_id: "MLB-ALIAS", unit_price: 20 },
      ],
      marketplaceFeeAmount: 6,
      shippingCost: null,
    }), 0);
    const finalized = internal.finalizeMetrics(accumulator);
    assert.equal(finalized.fees, 1);
    assert.equal(finalized.shipping, 0);
    assert.equal(finalized.itemBreakdown.feesByItem.get("MLB-ALIAS:MERCADO_LIVRE:account-1"), 2.8);

    const refunded = internal.createMetricsAccumulator(false);
    internal.accumulateOrderCosts(refunded, order({ status: "refunded" }), 0);
    assert.equal(internal.finalizeMetrics(refunded).refundedOrders, 1);
  });

  it("seleciona bounds corretos quando os ranges chegam em ordem inversa", async () => {
    const { query, calls } = createQuery([order({ dateClosed: date(12) })]);
    await query.getDashboardCostsForRanges(
      "user-1",
      { dateFrom: date(1), dateTo: date(5) },
      { dateFrom: date(10), dateTo: date(15) },
      "UTC",
    );
    const args = calls.find((call) => call.method === "findConfirmedOrdersForMetrics")!.args;
    assert.equal((args[1] as Date).toISOString(), "2026-08-01T00:00:00.000Z");
    assert.equal((args[2] as Date).toISOString(), "2026-08-15T23:59:59.999Z");

    await query.getCostsForPeriods("user-1", [
      { dateFrom: date(10), dateTo: date(15) },
      { dateFrom: date(1), dateTo: date(5) },
    ], "UTC");
    assert.equal(calls.filter((call) => call.method === "findConfirmedOrdersForMetrics").length, 2);
  });

  it("usa dateCreated e defaults defensivos em rateios e breakdown", async () => {
    const fallbackDate = order({
      dateClosed: null,
      dateCreated: date(3),
      marketplaceFeeAmount: 2,
      orderItems: [
        {},
        { itemId: "MLB-DEFAULT", unit_price: 10 },
      ],
    });
    const { query } = createQuery([fallbackDate]);

    const ranges = await query.getDashboardCostsForRanges(
      "user-1",
      { dateFrom: date(3), dateTo: date(3) },
      { dateFrom: date(1), dateTo: date(2) },
      "UTC",
    );
    assert.equal(ranges.current.fees, 2);

    const periods = await query.getCostsForPeriods(
      "user-1",
      [{ dateFrom: date(3), dateTo: date(3) }],
      "UTC",
    );
    assert.equal(periods[0]!.fees, 2);

    const fees = await query.sumFeesByItem(
      "user-1",
      date(1),
      date(4),
      "UTC",
    );
    assert.equal(fees.get("MLB-DEFAULT:MERCADO_LIVRE:account-1"), 2);

    const internal = query as any;
    const invalidItems = internal.createMetricsAccumulator(true);
    internal.accumulateOrderCosts(
      invalidItems,
      order({ orderItems: "invalid", shippingCost: null }),
      0,
    );
    assert.equal(internal.finalizeMetrics(invalidItems).shipping, 0);
  });

  it("ignora item sem identidade ao ratear frete com receita válida", async () => {
    const { query } = createQuery([
      order({
        shippingCost: 10,
        orderItems: [
          { unitPrice: 10 },
          { itemId: "MLB-VALID", unit_price: 10 },
        ],
      }),
    ]);
    const result = await query.sumShippingByItem(
      "user-1",
      date(1),
      date(2),
      "UTC",
    );
    assert.equal(result.get("MLB-VALID:MERCADO_LIVRE:account-1"), 5);
  });
});
