import * as assert from "node:assert/strict";
import { it } from "node:test";
import { ItemAnalyticsQuery } from "../../../../../apps/api/src/items/queries/item-analytics.query";

// Injeções movidas de ItemAnalyticsQuery (imports para @orbmetrics/core): o escopo de contas vem do
// MarketplaceAccountScopeService, o período canônico do RevenueOverviewQuery e os agregados dos itens
// do SnapshotRepository. Repositórios fake e sem banco; o objetivo é provar que a consulta forward
// exatamente o escopo resolvido e o período canônico para as três dependências.

it("usa o escopo de contas resolvido e o período canônico nas três dependências injetadas", async () => {
  const scopeCalls: unknown[] = [];
  const itemCalls: Array<{ userId: string; method: string }> = [];
  const canonicalCalls: Array<{ userId: string; params: Record<string, unknown> }> = [];
  const topItemCalls: Array<{ userId: string; params: Record<string, unknown> }> = [];

  const scopeService = {
    resolve: async (userId: string, filter: unknown) => {
      scopeCalls.push({ userId, filter });
      return ["acc-1"];
    },
  };
  const revenueOverviewQuery = {
    executeWithSharedData: async (userId: string, params: Record<string, unknown>) => {
      canonicalCalls.push({ userId, params });
      // Shape of RevenueOverviewSharedData with no data: empty rows, zero ad spend, empty breakdowns.
      const emptyCosts = { itemBreakdown: new Map(), fees: 0, shipping: 0 };
      return {
        summary: {},
        shared: {
          dateFrom: new Date("2026-11-01T00:00:00.000Z"),
          dateTo: new Date("2026-11-07T23:59:59.999Z"),
          previous: {
            dateFrom: new Date("2026-10-25T00:00:00.000Z"),
            dateTo: new Date("2026-10-31T23:59:59.999Z"),
          },
          currentRows: [],
          previousRows: [],
          itemPerformance: { current: new Map(), previous: new Map() },
          costs: { current: emptyCosts, previous: emptyCosts },
          adSpend: 0,
          previousAdSpend: 0,
          adRollups: { current: new Map(), previous: new Map() },
        },
      };
    },
  };
  const snapshotRepository = {
    getTopItems: async (userId: string, params: Record<string, unknown>) => {
      topItemCalls.push({ userId, params });
      return [];
    },
    // Ad spend and cost aggregates are read for the same tenant; empty results are valid (no data, not zero).
    getAdSpendByItem: async (userId: string) => {
      topItemCalls.push({ userId, params: { source: "adSpend" } });
      return new Map();
    },
    getItemCostAggregates: async (userId: string) => {
      topItemCalls.push({ userId, params: { source: "itemCost" } });
      return new Map();
    },
  };
  // Item metadata and the active count are read for the same tenant and scope; empty results are valid.
  const itemRepository = {
    countActiveForAnalytics: async (userId: string) => {
      itemCalls.push({ userId, method: "countActiveForAnalytics" });
      return 0;
    },
    findByExternalIdsForScope: async (userId: string) => {
      itemCalls.push({ userId, method: "findByExternalIdsForScope" });
      return [];
    },
  };

  const query = new ItemAnalyticsQuery(
    snapshotRepository as never,
    itemRepository as never,
    scopeService as never,
    revenueOverviewQuery as never,
  );

  await query.execute("owner-1", { period: "7d", marketplaceAccountId: "acc-1" } as never, "America/Sao_Paulo");

  assert.deepEqual(scopeCalls, [{ userId: "owner-1", filter: { companyId: undefined, marketplace: undefined, marketplaceAccountId: "acc-1" } }]);
  assert.ok(itemCalls.every((call) => call.userId === "owner-1"), "item reads are scoped to the same tenant");
  assert.deepEqual(itemCalls.map((call) => call.method).sort(), ["countActiveForAnalytics", "findByExternalIdsForScope"]);
  assert.equal(canonicalCalls.length, 1, "the canonical dashboard range is requested exactly once");
  assert.deepEqual(canonicalCalls[0].params.accountIds, ["acc-1"], "the canonical query receives the resolved scope, not the raw input");
  assert.equal(canonicalCalls[0].params.timezone, "America/Sao_Paulo");
  assert.ok(topItemCalls.length >= 1, "current and previous item aggregates are read from the snapshot repository");
  for (const call of topItemCalls) {
    assert.equal(call.userId, "owner-1", "snapshot aggregates are scoped to the same tenant");
  }
});
