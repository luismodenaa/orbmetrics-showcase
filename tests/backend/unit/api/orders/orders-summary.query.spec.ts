import * as assert from "node:assert/strict";
import { test } from "node:test";
import { OrdersSummaryQuery } from "@orbmetrics/api/orders/orders-summary.query";

test("orders summary uses current snapshots and canonical costs without deltas", async () => {
  const calls = { scope: 0, revenue: 0, cmv: 0, costs: 0 };
  const query = new OrdersSummaryQuery(
    {
      resolve: async () => { calls.scope += 1; return ["account-1"]; },
    } as never,
    {
      getRevenue: async () => {
        calls.revenue += 1;
        return [
          { revenue: 200, orders: 2, cancelledOrders: 1, returnedOrders: 1 },
          { revenue: 100, orders: 1, cancelledOrders: 0, returnedOrders: 0 },
        ];
      },
      getCmvAndTaxes: async () => { calls.cmv += 1; return { cmv: 90, taxes: 0 }; },
    } as never,
    {
      getDashboardCostsForRanges: async () => {
        calls.costs += 1;
        return {
          current: { fees: 30, shipping: 20, accountTax: 10, refundedOrders: 99 },
          previous: { fees: 0, shipping: 0, accountTax: 0, refundedOrders: 0 },
        };
      },
    } as never,
  );

  const result = await query.execute("owner-1", {
    marketplaceAccountId: "account-1",
    dateFrom: "2026-08-01",
    dateTo: "2026-08-31",
    timezone: "America/Manaus",
  });

  assert.deepEqual(calls, { scope: 1, revenue: 1, cmv: 1, costs: 1 });
  assert.deepEqual(result, {
    confirmedOrders: 3,
    cancelledOrders: 1,
    returnedOrders: 1,
    refundedOrders: 1,
    grossRevenue: 300,
    contributionProfit: 150,
    contributionMarginPercent: 50,
  });
});
