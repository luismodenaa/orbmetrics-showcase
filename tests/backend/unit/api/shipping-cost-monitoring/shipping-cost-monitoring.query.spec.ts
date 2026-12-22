import * as assert from "node:assert/strict";
import { test } from "node:test";
import { ShippingCostMonitoringQuery } from "@orbmetrics/api/shipping-cost-monitoring/shipping-cost-monitoring.query";
import type { ShippingCostMonitoringHistoryGroup } from "@orbmetrics/core";

test("shipping list and summary keep independent contracts and filters", async () => {
  let listFilters: Record<string, unknown> | null = null;
  let summaryFilters: Record<string, unknown> | null = null;
  let historyFilters: Record<string, unknown> | null = null;
  const query = new ShippingCostMonitoringQuery(
    {
      listEvents: async (_userId: string, filters: Record<string, unknown>) => {
        listFilters = filters;
        return { items: [], page: 2, pageSize: 25, total: 30 };
      },
      getMonitoringSummary: async (
        _userId: string,
        filters: Record<string, unknown>,
      ) => {
        summaryFilters = filters;
        return {
          monitoredCount: 4,
          confirmedIncreases: 2,
          confirmedDecreases: 1,
          suspectedCount: 1,
          estimatedMonthlyImpactCents: 900,
        };
      },
      getMonitoringHistory: async (
        _userId: string,
        filters: Record<string, unknown>,
      ) => {
        historyFilters = filters;
        return [];
      },
    } as never,
    { resolve: async () => ["account-1"] } as never,
  );
  const common = {
    companyId: "company-1",
    dateFrom: "2026-08-01",
    dateTo: "2026-08-31",
  };
  const list = await query.list("owner-1", "America/Sao_Paulo", {
    ...common,
    systemStatus: "CONFIRMED",
    search: "MLB",
    page: 2,
    pageSize: 25,
  } as never);
  const summary = await query.summary(
    "owner-1",
    "America/Sao_Paulo",
    common as never,
  );

  assert.deepEqual(list, { items: [], page: 2, pageSize: 25, total: 30 });
  assert.equal(listFilters?.systemStatus, "CONFIRMED");
  assert.equal(listFilters?.search, "MLB");
  assert.equal("systemStatus" in (summaryFilters ?? {}), false);
  assert.equal("search" in (summaryFilters ?? {}), false);
  assert.equal(summary.monitoredCount, 4);
  assert.deepEqual(historyFilters, summaryFilters);
  assert.equal(summary.history.length, 31);
  assert.deepEqual(summary.history[0], {
    date: "2026-08-01",
    confirmedIncreases: 0,
    confirmedDecreases: 0,
    suspectedCount: 0,
  });
});

function historyQuery(groups: ShippingCostMonitoringHistoryGroup[]) {
  return new ShippingCostMonitoringQuery(
    {
      getMonitoringSummary: async () => ({
        monitoredCount: 4,
        confirmedIncreases: 2,
        confirmedDecreases: 1,
        suspectedCount: 1,
        estimatedMonthlyImpactCents: 900,
      }),
      getMonitoringHistory: async () => groups,
    } as never,
    { resolve: async () => ["account-1"] } as never,
  );
}

test("shipping history counts the complete detection period in the user timezone", async () => {
  const query = historyQuery([
    {
      detectedAt: new Date("2026-08-01T03:00:00Z"),
      systemStatus: "CONFIRMED",
      direction: "INCREASE",
      count: 7,
    },
    {
      detectedAt: new Date("2026-08-02T02:59:59Z"),
      systemStatus: "CONFIRMED",
      direction: "INCREASE",
      count: 31,
    },
    {
      detectedAt: new Date("2026-08-02T03:00:00Z"),
      systemStatus: "CONFIRMED",
      direction: "DECREASE",
      count: 2,
    },
    {
      detectedAt: new Date("2026-08-02T04:00:00Z"),
      systemStatus: "SUSPECTED",
      direction: "INCREASE",
      count: 3,
    },
    {
      detectedAt: new Date("2026-08-02T05:00:00Z"),
      systemStatus: "SUSPECTED",
      direction: "DECREASE",
      count: 4,
    },
    {
      detectedAt: new Date("2026-08-02T06:00:00Z"),
      systemStatus: "DISMISSED",
      direction: "INCREASE",
      count: 9,
    },
    {
      detectedAt: new Date("2026-08-01T02:59:59Z"),
      systemStatus: "CONFIRMED",
      direction: "INCREASE",
      count: 99,
    },
    {
      detectedAt: new Date("2026-08-04T03:00:00Z"),
      systemStatus: "CONFIRMED",
      direction: "INCREASE",
      count: 99,
    },
  ]);
  const summary = await query.summary("owner-1", "America/Sao_Paulo", {
    dateFrom: "2026-08-01",
    dateTo: "2026-08-03",
  });

  assert.deepEqual(summary.history, [
    {
      date: "2026-08-01",
      confirmedIncreases: 38,
      confirmedDecreases: 0,
      suspectedCount: 0,
    },
    {
      date: "2026-08-02",
      confirmedIncreases: 0,
      confirmedDecreases: 2,
      suspectedCount: 7,
    },
    {
      date: "2026-08-03",
      confirmedIncreases: 0,
      confirmedDecreases: 0,
      suspectedCount: 0,
    },
  ]);
});

test("shipping history preserves civil dates across DST and month/year boundaries", async () => {
  const dst = await historyQuery([
    {
      detectedAt: new Date("2026-03-08T04:59:59Z"),
      systemStatus: "SUSPECTED",
      direction: "INCREASE",
      count: 1,
    },
    {
      detectedAt: new Date("2026-03-08T05:00:00Z"),
      systemStatus: "CONFIRMED",
      direction: "INCREASE",
      count: 1,
    },
    {
      detectedAt: new Date("2026-03-09T03:59:59Z"),
      systemStatus: "CONFIRMED",
      direction: "DECREASE",
      count: 1,
    },
    {
      detectedAt: new Date("2026-03-09T04:00:00Z"),
      systemStatus: "SUSPECTED",
      direction: "DECREASE",
      count: 1,
    },
  ]).summary("owner-1", "America/New_York", {
    dateFrom: "2026-03-07",
    dateTo: "2026-03-09",
  });
  assert.deepEqual(dst.history, [
    {
      date: "2026-03-07",
      confirmedIncreases: 0,
      confirmedDecreases: 0,
      suspectedCount: 1,
    },
    {
      date: "2026-03-08",
      confirmedIncreases: 1,
      confirmedDecreases: 1,
      suspectedCount: 0,
    },
    {
      date: "2026-03-09",
      confirmedIncreases: 0,
      confirmedDecreases: 0,
      suspectedCount: 1,
    },
  ]);

  const boundary = await historyQuery([]).summary("owner-1", "Asia/Tokyo", {
    dateFrom: "2025-12-31",
    dateTo: "2026-01-01",
  });
  assert.deepEqual(
    boundary.history.map((point) => point.date),
    ["2025-12-31", "2026-01-01"],
  );

  const longRange = await historyQuery([]).summary(
    "owner-1",
    "America/Sao_Paulo",
    {
      dateFrom: "2026-01-01",
      dateTo: "2026-06-29",
    },
  );
  assert.equal(longRange.history.length, 180);
  assert.equal(
    longRange.history[longRange.history.length - 1]?.date,
    "2026-06-29",
  );
});

test("shipping history propagates repository failure without returning a false zero series", async () => {
  const failure = new Error("history unavailable");
  const query = new ShippingCostMonitoringQuery(
    {
      getMonitoringSummary: async () => ({ monitoredCount: 4 }),
      getMonitoringHistory: async () => {
        throw failure;
      },
    } as never,
    { resolve: async () => ["account-1"] } as never,
  );
  await assert.rejects(
    query.summary("owner-1", "America/Sao_Paulo", {
      dateFrom: "2026-08-01",
      dateTo: "2026-08-01",
    }),
    failure,
  );
});
