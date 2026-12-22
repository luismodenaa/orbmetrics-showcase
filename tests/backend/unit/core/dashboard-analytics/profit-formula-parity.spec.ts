import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RevenueOverviewQuery } from "@orbmetrics/core/dashboard-analytics/queries/revenue-overview.query";
import { TopItemsQuery } from "@orbmetrics/core/dashboard-analytics/queries/top-items.query";

/**
 * Characterization of the dashboard arithmetic around the shared profit formulas. The expected numbers
 * are written out by hand (the original inline expressions), not produced by the helpers under test.
 */
describe("dashboard profit formulas keep their previous results", () => {
  it("RevenueOverviewQuery: contribution profit/margin, profit after Ads and the previous period", async () => {
    const row = (revenue: number, orders: number) => ({
      revenue, orders, totalUnits: orders, cancelledOrders: 0, returnedOrders: 0, returnedRevenue: 0, visits: 10,
    });
    const snapshots = {
      getRevenueForRanges: async () => ({ current: [row(1000, 10)], previous: [row(500, 5)] }),
      getDashboardItemPerformanceForRanges: async () => ({
        current: { cmv: 300, topItems: [] },
        previous: { cmv: 120, topItems: [] },
      }),
      getAdRollupsForPeriods: async () => [[{ adSpend: 50 }], [{ adSpend: 20 }]],
    };
    const costs = {
      getDashboardCostsForRanges: async () => ({
        current: { fees: 100, shipping: 40, accountTax: 30 },
        previous: { fees: 45, shipping: 15, accountTax: 10 },
      }),
    };
    const summary = await new RevenueOverviewQuery(snapshots as never, costs as never).execute("owner-1", {
      dateFrom: "2026-11-01", dateTo: "2026-11-07", timezone: "America/Sao_Paulo",
    });
    // 1000 - 100 - 40 - 300 - 30
    assert.equal(summary.contributionProfit, 530);
    assert.equal(summary.contributionMargin, 53);
    assert.equal(summary.netProfitAfterAds, 480);
    assert.equal(summary.netMarginAfterAds, 48);
    assert.equal(summary.grossProfit, 480);
    // previous: 500 - 45 - 15 - 120 - 10 = 310 -> calcDelta rounds to one decimal: (530 - 310) / 310 = 70.97% -> 71
    assert.equal(summary.contributionProfitDelta, 71);
  });

  it("RevenueOverviewQuery: no revenue means 0% margin, as before", async () => {
    const snapshots = {
      getRevenueForRanges: async () => ({ current: [], previous: [] }),
      getDashboardItemPerformanceForRanges: async () => ({ current: { cmv: 0, topItems: [] }, previous: { cmv: 0, topItems: [] } }),
      getAdRollupsForPeriods: async () => [[], []],
    };
    const costs = {
      getDashboardCostsForRanges: async () => ({
        current: { fees: 0, shipping: 0, accountTax: 0 },
        previous: { fees: 0, shipping: 0, accountTax: 0 },
      }),
    };
    const summary = await new RevenueOverviewQuery(snapshots as never, costs as never).execute("owner-1", {
      dateFrom: "2026-11-01", dateTo: "2026-11-07", timezone: "UTC",
    });
    assert.equal(summary.contributionMargin, 0);
    assert.equal(summary.netMarginAfterAds, 0);
  });

  it("TopItemsQuery: item profit keeps revenue - fees - shipping - cmv - ads - tax, with the legacy 14% fee fallback", async () => {
    const aggregate = (externalId: string, revenue: number) => ({
      externalId, marketplace: "MERCADO_LIVRE", marketplaceAccountId: "acc-1", revenue, soldQty: 2, cmv: 30, adSpend: 8, visits: 0,
      title: externalId, thumbnail: null, sku: null,
    });
    const snapshots = {
      getDashboardItemPerformanceForRanges: async () => ({
        current: { topItems: [aggregate("WITH-FEES", 200), aggregate("FALLBACK", 100)] },
      }),
    };
    const costs = {
      getDashboardCostsForRanges: async () => ({
        current: {
          itemBreakdown: {
            feesByItem: new Map([["WITH-FEES:MERCADO_LIVRE:acc-1", 20]]),
            shippingByItem: new Map([["WITH-FEES:MERCADO_LIVRE:acc-1", 10]]),
            accountTaxByItem: new Map([["WITH-FEES:MERCADO_LIVRE:acc-1", 4]]),
          },
        },
      }),
    };
    const items = await new TopItemsQuery(snapshots as never, costs as never).execute("owner-1", {
      dateFrom: "2026-11-01", dateTo: "2026-11-07", timezone: "UTC",
    }, 10);
    const byId = new Map(items.map((item) => [item.externalId, item]));
    // 200 - 20 - 10 - 30 - 8 - 4
    assert.equal(byId.get("WITH-FEES")!.profit, 128);
    assert.equal(byId.get("WITH-FEES")!.profitMargin, 64);
    // fallback fee 14% of 100, no shipping/tax: 100 - 14 - 0 - 30 - 8 - 0
    assert.equal(byId.get("FALLBACK")!.profit, 48);
    assert.equal(byId.get("FALLBACK")!.profitMargin, 48);
  });
});
