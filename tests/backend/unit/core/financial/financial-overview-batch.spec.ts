import * as assert from "node:assert/strict";
import { test } from "node:test";
import { FinancialStatementSnapshotService } from "@orbmetrics/core/financial/financial-statement-snapshot.service";

const emptyManualTotals = {
  salesDeductions: 0,
  operationalExpenses: 0,
  financialExpenses: 0,
  otherIncome: 0,
  otherExpenses: 0,
  manualIncome: 0,
  manualExpenses: 0,
  importedAdjustments: 0,
  cogs: 0,
  taxes: 0,
};

test("financial overview batches canonical sources, deduplicates normalized periods and never writes", async () => {
  const calls = {
    revenue: 0,
    ads: 0,
    cmv: 0,
    costs: 0,
    manual: 0,
    metadata: 0,
    writes: 0,
  };
  const snapshotRepository = {
    getDailyRevenueForPeriods: async (_userId: string, _scope: unknown, periods: unknown[]) => {
      calls.revenue += 1;
      return periods.map((_, index) => [{
        date: new Date("2026-01-01T00:00:00.000Z"),
        revenue: 100 * (index + 1),
      }]);
    },
    getAdSpendForPeriods: async (_userId: string, _scope: unknown, periods: unknown[]) => {
      calls.ads += 1;
      return periods.map(() => 10);
    },
    getCmvAndTaxesForPeriods: async (_userId: string, _scope: unknown, periods: unknown[]) => {
      calls.cmv += 1;
      return periods.map(() => ({ cmv: 20, taxes: 0 }));
    },
  };
  const orderCosts = {
    getCostsForPeriods: async (_userId: string, periods: unknown[]) => {
      calls.costs += 1;
      return periods.map(() => ({ fees: 5, shipping: 3, accountTax: 2, refundedOrders: 0 }));
    },
  };
  const financialRepository = {
    aggregateManualStatementTotalsForPeriods: async (
      _userId: string,
      _scope: unknown,
      periods: unknown[],
    ) => {
      calls.manual += 1;
      return periods.map(() => ({ ...emptyManualTotals }));
    },
  };
  const service = new FinancialStatementSnapshotService(
    {
      findMetadataForMonths: async () => {
        calls.metadata += 1;
        return [{
          monthKey: new Date("2026-01-01T00:00:00.000Z"),
          status: "STALE",
          computedAt: new Date("2026-02-01T00:00:00.000Z"),
        }];
      },
      upsertByScope: async () => {
        calls.writes += 1;
        throw new Error("overview read-only não pode persistir");
      },
    } as never,
    financialRepository as never,
    snapshotRepository as never,
    orderCosts as never,
    {} as never,
  );

  const responses = await service.calculateStatementsReadOnly(
    "owner-1",
    [
      {
        periodStart: new Date("2026-01-05T00:00:00.000Z"),
        periodEnd: new Date("2026-01-10T23:59:59.999Z"),
      },
      {
        periodStart: new Date("2026-01-20T00:00:00.000Z"),
        periodEnd: new Date("2026-01-25T23:59:59.999Z"),
      },
      {
        periodStart: new Date("2026-02-01T00:00:00.000Z"),
        periodEnd: new Date("2026-02-28T23:59:59.999Z"),
      },
    ],
    {
      timezone: "America/Manaus",
      accountIds: ["account-1"],
      useSnapshotMetadata: true,
    },
  );

  assert.deepEqual(calls, {
    revenue: 1,
    ads: 1,
    cmv: 1,
    costs: 1,
    manual: 1,
    metadata: 1,
    writes: 0,
  });
  assert.equal(responses.length, 3);
  assert.deepEqual(responses[0].kpis, responses[1].kpis);
  assert.equal(responses[0].kpis.netRevenue, 100);
  assert.equal(responses[0].kpis.netProfit, 60);
  assert.equal(responses[2].kpis.netRevenue, 200);
  assert.equal(responses[2].kpis.netProfit, 160);
  assert.equal(responses[0].status, "STALE");
  assert.equal(responses[1].status, "STALE");
  assert.equal(responses[2].status, "MISSING");
  assert.equal(responses[2].computedAt, null);
});
