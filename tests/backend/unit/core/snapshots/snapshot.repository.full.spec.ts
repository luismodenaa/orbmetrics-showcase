import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SnapshotRepository } from "@orbmetrics/core/snapshots/snapshot.repository";
import { NO_VARIATION_SNAPSHOT_KEY } from "@orbmetrics/core/snapshots/interfaces/i-snapshot.repository";

type Call = { model: string; method: string; args: unknown };
type Handler = (args: any) => unknown | Promise<unknown>;
type Overrides = Record<string, Record<string, Handler>>;

const modelNames = [
  "dailyRevenueSnapshot",
  "dailySalesByStateSnapshot",
  "weeklyRevenueSnapshot",
  "monthlyRevenueSnapshot",
  "itemPerformanceSnapshot",
  "itemSalesCostSnapshot",
  "dailyAdSnapshot",
  "dailyAdCampaignSnapshot",
  "dailyAdItemSnapshot",
  "item",
] as const;

function createRepository(options: {
  overrides?: Overrides;
  adRollups?: Array<{ date: Date; adSpend: number }>;
} = {}) {
  const calls: Call[] = [];
  const prisma: Record<string, any> = {};
  for (const model of modelNames) {
    prisma[model] = new Proxy(
      {},
      {
        get: (_target, method: string) => async (args: unknown) => {
          calls.push({ model, method, args });
          const handler = options.overrides?.[model]?.[method];
          if (handler) return handler(args);
          if (method === "aggregate") return { _max: { updatedAt: null } };
          if (method === "findMany" || method === "groupBy") return [];
          if (method === "findUnique") return null;
          return {};
        },
      },
    );
  }
  prisma.$transaction = async (work: unknown, args: unknown) => {
    calls.push({ model: "$transaction", method: "callback", args });
    return typeof work === "function"
      ? work(prisma)
      : Promise.all(work as Promise<unknown>[]);
  };
  const ads = {
    getDailyAccountRollupsByUserId: async (_userId: string, filters: unknown) => {
      calls.push({ model: "adsSnapshotRepository", method: "getDailyAccountRollupsByUserId", args: filters });
      return options.adRollups ?? [];
    },
  };
  return {
    calls,
    prisma,
    repository: new SnapshotRepository(prisma as never, ads as never),
  };
}

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const baseRevenue = {
  id: "row-1",
  userId: "user-1",
  marketplaceAccountId: "account-1",
  marketplace: "MERCADO_LIVRE",
  date: day("2026-08-01"),
  revenue: 100,
  orders: 2,
  totalUnits: null,
  avgTicket: 50,
  cancelledOrders: 0,
  returnedOrders: null,
  returnedRevenue: null,
  visits: null,
};

describe("SnapshotRepository", () => {
  it("lê apenas dias com visitas confirmadas para o anúncio e a conta", async () => {
    const { repository, calls } = createRepository({ overrides: {
      itemPerformanceSnapshot: { findMany: async () => [{ date: day("2026-10-10") }, { date: day("2026-10-11") }] },
    } });
    assert.deepEqual(await repository.findMeasuredItemVisitDates("account-1", "MLB-1", day("2026-10-10"), day("2026-10-12")), [day("2026-10-10"), day("2026-10-11")]);
    const call = calls.find((entry) => entry.model === "itemPerformanceSnapshot" && entry.method === "findMany");
    assert.ok(call);
    assert.deepEqual((call.args as { where: unknown }).where, { marketplaceAccountId: "account-1", externalId: "MLB-1", date: { gte: day("2026-10-10"), lte: day("2026-10-12") }, visitsMeasuredAt: { not: null } });
  });
  it("agrupa métricas de diagnóstico apenas em snapshots ML do escopo", async () => {
    const { repository, calls } = createRepository({ overrides: {
      itemPerformanceSnapshot: { groupBy: async ({ where }) => where.visitsMeasuredAt ? [{
        marketplaceAccountId: "account-1", externalId: "MLB-1",
        _sum: { visits: 80 }, _count: { visitsMeasuredAt: 7 }, _max: { visitsMeasuredAt: day("2026-08-07") },
      }] : [{
        marketplaceAccountId: "account-1", externalId: "MLB-1",
        _sum: { visits: 999, soldQty: 3, ordersCount: 2 },
        _count: { ordersCount: 7 },
      }] },
    } });
    assert.deepEqual(await repository.getItemDiagnosticMetrics("user-1", [], day("2026-08-07")), []);
    const rows = await repository.getItemDiagnosticMetrics("user-1", [{ marketplaceAccountId: "account-1", dateFrom: day("2026-08-01") }], day("2026-08-07"));
    assert.deepEqual(rows, [{ marketplaceAccountId: "account-1", externalId: "MLB-1", visits: 80, soldQty: 3, ordersCount: 2, measuredDays: 7, ordersMeasuredDays: 7, measuredAt: day("2026-08-07") }]);
    const call = calls.find((entry) => entry.model === "itemPerformanceSnapshot" && entry.method === "groupBy")!;
    assert.deepEqual((call.args as any).where, { userId: "user-1", marketplace: "MERCADO_LIVRE", date: { lte: day("2026-08-07") }, OR: [{ marketplaceAccountId: { in: ["account-1"] }, date: { gte: day("2026-08-01") } }] });
    const visitsCall = calls.filter((entry) => entry.model === "itemPerformanceSnapshot" && entry.method === "groupBy")[1];
    assert.deepEqual((visitsCall?.args as any).where, { ...(call.args as any).where, visitsMeasuredAt: { not: null } });
    const incomplete = createRepository({ overrides: {
      itemPerformanceSnapshot: { groupBy: async ({ where }) => where.visitsMeasuredAt ? [] : [{
        marketplaceAccountId: "account-1", externalId: "MLB-2",
        _sum: { visits: null, soldQty: null, ordersCount: null },
        _count: { visitsMeasuredAt: 0, ordersCount: 0 },
        _max: { visitsMeasuredAt: null },
      }] },
    } });
    assert.deepEqual(await incomplete.repository.getItemDiagnosticMetrics("user-1", [{ marketplaceAccountId: "account-1", dateFrom: day("2026-08-01") }], day("2026-08-07")), [{
      marketplaceAccountId: "account-1", externalId: "MLB-2", visits: 0, soldQty: 0,
      ordersCount: null, measuredDays: 0, ordersMeasuredDays: 0, measuredAt: null,
    }]);
    await repository.getItemDiagnosticMetrics("user-1", [
      { marketplaceAccountId: "account-1", dateFrom: day("2026-08-01") },
      { marketplaceAccountId: "account-2", dateFrom: day("2026-08-01") },
      { marketplaceAccountId: "account-3", dateFrom: day("2026-08-04") },
    ], day("2026-08-07"));
    const groupCalls = calls.filter((entry) => entry.model === "itemPerformanceSnapshot" && entry.method === "groupBy");
    const grouped = groupCalls[groupCalls.length - 1]!;
    assert.deepEqual((grouped.args as any).where.OR, [
      { marketplaceAccountId: { in: ["account-1", "account-2"] }, date: { gte: day("2026-08-01") } },
      { marketplaceAccountId: { in: ["account-3"] }, date: { gte: day("2026-08-04") } },
    ]);
  });
  it("substitui e agrega snapshots geográficos por escopo", async () => {
    const { repository, calls } = createRepository({
      overrides: {
        dailySalesByStateSnapshot: {
          groupBy: async () => [
            {
              stateCode: "SP",
              _sum: { revenue: 150.126, orders: 2, totalUnits: 3 },
            },
            {
              stateCode: "AC",
              _sum: { revenue: null, orders: null, totalUnits: null },
            },
          ],
        },
      },
    });

    await repository.replaceDailySalesByState("account-1", [
      {
        marketplaceAccountId: "account-1",
        userId: "user-1",
        marketplace: "MERCADO_LIVRE" as never,
        date: day("2026-09-16"),
        stateCode: "SP",
        revenue: 150,
        orders: 2,
        totalUnits: 3,
      },
    ]);
    await repository.replaceDailySalesByState("account-1", []);
    const rows = await repository.getSalesByState("user-1", {
      accountIds: ["account-1"],
      dateFrom: day("2026-09-01"),
      dateTo: day("2026-09-30"),
    });

    assert.deepEqual(rows, [
      { stateCode: "SP", revenue: 150.13, orders: 2, totalUnits: 3 },
      { stateCode: "AC", revenue: 0, orders: 0, totalUnits: 0 },
    ]);
    assert.equal(
      calls.some(
        (call) =>
          call.model === "dailySalesByStateSnapshot" &&
          call.method === "deleteMany",
      ),
      true,
    );
  });

  it("agrega cobertura geográfica por marketplace usando somente snapshots", async () => {
    const { repository } = createRepository({
      overrides: {
        dailyRevenueSnapshot: {
          groupBy: async () => [
            { marketplace: "MERCADO_LIVRE", _sum: { orders: 2 } },
            { marketplace: "SHOPEE", _sum: { orders: 4 } },
            { marketplace: "MAGALU", _sum: { orders: null } },
          ],
        },
        dailySalesByStateSnapshot: {
          groupBy: async () => [
            { marketplace: "MERCADO_LIVRE", _sum: { orders: 2 } },
            { marketplace: "AMAZON", _sum: { orders: null } },
          ],
        },
      },
    });

    assert.deepEqual(
      await repository.getSalesByStateCoverage("user-1", {
        marketplace: "SHOPEE" as never,
        accountIds: ["account-1"],
        dateFrom: day("2026-09-01"),
        dateTo: day("2026-09-30"),
      }),
      [
        {
          marketplace: "MERCADO_LIVRE",
          totalOrders: 2,
          identifiedOrders: 2,
        },
        { marketplace: "SHOPEE", totalOrders: 4, identifiedOrders: 0 },
        { marketplace: "MAGALU", totalOrders: 0, identifiedOrders: 0 },
      ],
    );
  });
  it("seleciona granularidade diária, semanal e mensal e normaliza nulos", async () => {
    const { repository, calls } = createRepository({
      overrides: {
        dailyRevenueSnapshot: { findMany: async () => [baseRevenue] },
        weeklyRevenueSnapshot: {
          findMany: async () => [{ ...baseRevenue, weekStart: day("2026-01-05") }],
        },
        monthlyRevenueSnapshot: {
          findMany: async () => [{ ...baseRevenue, monthStart: day("2025-01-01") }],
        },
      },
    });
    const daily = await repository.getRevenue("user-1", {
      accountIds: ["account-1"],
      dateFrom: day("2026-08-01"),
      dateTo: day("2026-08-31"),
    });
    assert.equal(daily[0]!.totalUnits, 0);
    assert.equal(daily[0]!.returnedRevenue, 0);
    assert.equal(daily[0]!.periodLabel, "01/08");

    const weekly = await repository.getRevenue("user-1", {
      marketplace: "MERCADO_LIVRE" as never,
      dateFrom: day("2026-01-01"),
      dateTo: day("2026-08-01"),
    });
    assert.equal(weekly[0]!.date.toISOString(), day("2026-01-05").toISOString());

    const monthly = await repository.getRevenue("user-1", {
      dateFrom: day("2024-01-01"),
      dateTo: day("2026-08-01"),
    });
    assert.equal(monthly[0]!.date.toISOString(), day("2025-01-01").toISOString());
    assert.equal(calls.some((call) => call.model === "dailyRevenueSnapshot"), true);
    assert.equal(calls.some((call) => call.model === "weeklyRevenueSnapshot"), true);
    assert.equal(calls.some((call) => call.model === "monthlyRevenueSnapshot"), true);
  });

  it("consulta dois ranges em uma query e separa cada janela", async () => {
    const rows = [
      { ...baseRevenue, id: "previous", date: day("2026-07-01") },
      { ...baseRevenue, id: "current", date: day("2026-08-01") },
    ];
    const { repository, calls } = createRepository({
      overrides: { dailyRevenueSnapshot: { findMany: async () => rows } },
    });
    const result = await repository.getRevenueForRanges(
      "user-1",
      { accountIds: ["account-1"], dateFrom: day("2026-08-01"), dateTo: day("2026-08-10") },
      { accountIds: ["account-1"], dateFrom: day("2026-07-01"), dateTo: day("2026-07-10") },
    );
    assert.deepEqual(result.current.map((row) => row.id), ["current"]);
    assert.deepEqual(result.previous.map((row) => row.id), ["previous"]);
    assert.equal(calls.filter((call) => call.method === "findMany").length, 1);
  });

  it("agrupa períodos de receita, Ads e rollups sem consultar conta vazia", async () => {
    const periods = [
      { dateFrom: day("2026-08-01"), dateTo: day("2026-08-02") },
      { dateFrom: day("2026-08-03"), dateTo: day("2026-08-04") },
    ];
    const { repository } = createRepository({
      overrides: {
        dailyRevenueSnapshot: {
          findMany: async () => [
            { ...baseRevenue, date: day("2026-08-01") },
            { ...baseRevenue, id: "row-2", date: day("2026-08-03") },
          ],
        },
      },
      adRollups: [
        { date: day("2026-08-01"), adSpend: 1.115 },
        { date: day("2026-08-03"), adSpend: 2.225 },
      ],
    });
    const revenue = await repository.getDailyRevenueForPeriods("user-1", {}, periods);
    assert.deepEqual(revenue.map((rows) => rows.length), [1, 1]);
    assert.deepEqual(await repository.getAdSpendForPeriods("user-1", {}, periods), [1.12, 2.23]);
    assert.deepEqual((await repository.getAdRollupsForPeriods("user-1", {}, periods)).map((rows) => rows.length), [1, 1]);
    assert.deepEqual(await repository.getAdSpendForPeriods("user-1", { accountIds: [] }, periods), [0, 0]);
    assert.deepEqual(await repository.getAdRollupsForPeriods("user-1", { accountIds: [] }, periods), [[], []]);
    assert.deepEqual(await repository.getDailyRevenueForPeriods("user-1", {}, []), []);
  });

  it("encontra o update mais recente e soma receita vitalícia por conta", async () => {
    const dates = [day("2026-08-01"), day("2026-08-03"), null, day("2026-08-02")];
    let aggregateIndex = 0;
    const { repository } = createRepository({
      overrides: {
        dailyRevenueSnapshot: {
          aggregate: async () => ({ _max: { updatedAt: dates[aggregateIndex++] } }),
          groupBy: async () => [
            { marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", _sum: { revenue: 10.111 } },
          ],
        },
        itemPerformanceSnapshot: {
          aggregate: async () => ({ _max: { updatedAt: dates[aggregateIndex++] } }),
        },
        dailyAdSnapshot: {
          aggregate: async () => ({ _max: { updatedAt: dates[aggregateIndex++] } }),
        },
        dailyAdCampaignSnapshot: {
          aggregate: async () => ({ _max: { updatedAt: dates[aggregateIndex++] } }),
        },
        weeklyRevenueSnapshot: {
          groupBy: async () => [
            { marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", _sum: { revenue: 20.222 } },
          ],
        },
        monthlyRevenueSnapshot: {
          groupBy: async () => [
            { marketplaceAccountId: "account-2", marketplace: "SHOPEE", _sum: { revenue: null } },
          ],
        },
      },
    });
    const latest = await repository.findLatestStatementSourceUpdatedAt("user-1", {
      dateFrom: day("2026-08-01"),
      dateTo: day("2026-08-31"),
    });
    assert.equal(latest?.toISOString(), day("2026-08-03").toISOString());
    const lifetime = await repository.getLifetimeRevenueByAccount("user-1", {});
    assert.deepEqual(lifetime, [
      { marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", revenue: 30.33 },
      { marketplaceAccountId: "account-2", marketplace: "SHOPEE", revenue: 0 },
    ]);
  });

  it("faz upserts de receita e visitas preservando campos de cada domínio", async () => {
    const { repository, calls } = createRepository();
    const revenue = {
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: "MERCADO_LIVRE" as never,
      date: day("2026-08-01"),
      revenue: 100,
      orders: 2,
      totalUnits: 3,
      avgTicket: 50,
      cancelledOrders: 1,
      returnedOrders: 1,
      returnedRevenue: 20,
    };
    await repository.upsertDailyRevenue([revenue]);
    await repository.upsertDailyVisits([{ ...revenue, visits: 25 }]);
    await repository.upsertItemVisits([{
      marketplaceAccountId: "account-1",
      userId: "user-1",
      externalId: "MLB1",
      marketplace: "MERCADO_LIVRE" as never,
      date: day("2026-08-01"),
      visits: 7,
      measuredAt: day("2026-08-02"),
    }]);
    await repository.upsertDailyRevenue([]);
    await repository.upsertDailyVisits([]);
    await repository.upsertItemVisits([]);
    const dailyCalls = calls.filter((call) => call.model === "dailyRevenueSnapshot" && call.method === "upsert");
    assert.equal(dailyCalls.length, 2);
    assert.equal((dailyCalls[0]!.args as any).update.revenue, 100);
    assert.equal((dailyCalls[1]!.args as any).update.visits, 25);
    const itemCall = calls.find((call) => call.model === "itemPerformanceSnapshot" && call.method === "upsert")!;
    assert.deepEqual((itemCall.args as any).update, { visits: 7, visitsMeasuredAt: day("2026-08-02") });
    assert.equal((itemCall.args as any).create.ordersCount, 0);
    const legacyZero = calls.find((call) => call.model === "itemPerformanceSnapshot" && call.method === "updateMany")!;
    assert.deepEqual((legacyZero.args as any).where, {
      soldQty: 0, ordersCount: null,
      OR: [{ marketplaceAccountId: "account-1", externalId: "MLB1", date: day("2026-08-01") }],
    });
    assert.deepEqual((legacyZero.args as any).data, { ordersCount: 0 });
  });

  it("substitui vendas e custos em transações com reset e lotes", async () => {
    const { repository, calls } = createRepository();
    const sales = Array.from({ length: 251 }, (_, index) => ({
      marketplaceAccountId: "account-1",
      userId: "user-1",
      externalId: `MLB${index}`,
      marketplace: "MERCADO_LIVRE" as never,
      date: day("2026-08-01"),
      revenue: index,
      soldQty: 1,
      ordersCount: 1,
      visits: 0,
    }));
    await repository.replaceItemPerformanceSales("account-1", sales);
    await repository.replaceItemSalesCosts("account-1", Array.from({ length: 1001 }, (_, index) => ({
      marketplaceAccountId: "account-1",
      userId: "user-1",
      externalId: `MLB${index}`,
      marketplace: "MERCADO_LIVRE" as never,
      variationKey: NO_VARIATION_SNAPSHOT_KEY,
      date: day("2026-08-01"),
      revenue: 10,
      soldQty: 1,
    })));
    assert.equal(calls.filter((call) => call.model === "itemPerformanceSnapshot" && call.method === "updateMany").length, 2);
    assert.equal((calls.find((call) => call.model === "itemPerformanceSnapshot" && call.method === "upsert")!.args as any).update.ordersCount, 1);
    assert.equal(calls.filter((call) => call.model === "itemPerformanceSnapshot" && call.method === "upsert").length, 251);
    assert.equal(calls.filter((call) => call.model === "itemSalesCostSnapshot" && call.method === "createMany").length, 2);
    assert.equal(calls.filter((call) => call.model === "$transaction").length, 2);
  });

  it("calcula CMV por variação sem misturar contas e sinaliza custos ausentes", async () => {
    const rows = [
      {
        marketplaceAccountId: "account-1",
        externalId: "MLB1",
        marketplace: "MERCADO_LIVRE",
        variationKey: "v1",
        date: day("2026-08-01"),
        revenue: 100,
        soldQty: 2,
      },
      {
        marketplaceAccountId: "account-1",
        externalId: "MLB1",
        marketplace: "MERCADO_LIVRE",
        variationKey: "missing",
        date: day("2026-08-02"),
        revenue: 50,
        soldQty: 1,
      },
      {
        marketplaceAccountId: "account-2",
        externalId: "MLB1",
        marketplace: "MERCADO_LIVRE",
        variationKey: NO_VARIATION_SNAPSHOT_KEY,
        date: day("2026-08-01"),
        revenue: 30,
        soldQty: 1,
      },
    ];
    const { repository } = createRepository({
      overrides: {
        itemSalesCostSnapshot: { findMany: async () => rows },
        item: {
          findMany: async () => [
            { marketplaceAccountId: "account-1", externalId: "MLB1", marketplace: "MERCADO_LIVRE", cost: 8, variations: [{ externalVariationId: "v1", cost: 10 }] },
            { marketplaceAccountId: "account-2", externalId: "MLB1", marketplace: "MERCADO_LIVRE", cost: 5, variations: [] },
          ],
        },
      },
    });
    const aggregates = await repository.getItemCostAggregates("user-1", {
      dateFrom: day("2026-08-01"),
      dateTo: day("2026-08-31"),
    });
    const account1 = aggregates.get("MLB1:MERCADO_LIVRE:account-1")!;
    assert.equal(account1.cmv, 20);
    assert.equal(account1.missingSoldQty, 1);
    assert.equal(account1.hasAllCostData, false);
    const account2 = aggregates.get("MLB1:MERCADO_LIVRE:account-2")!;
    assert.equal(account2.weightedUnitCost, 5);
    const missing = await repository.getMissingProductCostSales("user-1", {
      dateFrom: day("2026-08-01"), dateTo: day("2026-08-31"),
    });
    assert.deepEqual(missing, { count: 1, soldQty: 1, revenue: 50 });
    const cmv = await repository.getCmvAndTaxes("user-1", {
      dateFrom: day("2026-08-01"), dateTo: day("2026-08-31"),
    });
    assert.deepEqual(cmv, {
      cmv: 25,
      taxes: 0,
      hasAllCostData: false,
      missingSoldQty: 1,
      missingRevenue: 50,
    });
  });

  it("agrega financeiro por item e mantém campos legados como indisponíveis", async () => {
    const { repository } = createRepository({
      overrides: {
        itemSalesCostSnapshot: {
          findMany: async () => [
            {
              marketplaceAccountId: "account-1",
              externalId: "MLB1",
              marketplace: "MERCADO_LIVRE",
              revenue: 100,
              marketplaceFees: 10,
              shippingCost: 4,
              accountTax: 5,
            },
            {
              marketplaceAccountId: "account-1",
              externalId: "MLB1",
              marketplace: "MERCADO_LIVRE",
              revenue: 50,
              marketplaceFees: null,
              shippingCost: 2,
              accountTax: 2.5,
            },
            {
              marketplaceAccountId: "account-1",
              externalId: "MLB2",
              marketplace: "MERCADO_LIVRE",
              revenue: 10.111,
              marketplaceFees: 1.005,
              shippingCost: 2.005,
              accountTax: 3.005,
            },
            {
              marketplaceAccountId: "account-1",
              externalId: "MLB3",
              marketplace: "MERCADO_LIVRE",
              revenue: 20,
              marketplaceFees: 2,
              shippingCost: null,
              accountTax: null,
            },
          ],
        },
      },
    });

    const rows = await repository.getItemSalesFinancialAggregates("user-1", {
      dateFrom: day("2026-08-01"),
      dateTo: day("2026-08-31"),
    });

    assert.deepEqual(rows.get("MLB1:MERCADO_LIVRE:account-1"), {
      marketplaceAccountId: "account-1",
      externalId: "MLB1",
      marketplace: "MERCADO_LIVRE",
      revenue: 150,
      marketplaceFees: null,
      shippingCost: 6,
      accountTax: 7.5,
    });
    assert.deepEqual(rows.get("MLB2:MERCADO_LIVRE:account-1"), {
      marketplaceAccountId: "account-1",
      externalId: "MLB2",
      marketplace: "MERCADO_LIVRE",
      revenue: 10.11,
      marketplaceFees: 1,
      shippingCost: 2.01,
      accountTax: 3.01,
    });
    assert.deepEqual(rows.get("MLB3:MERCADO_LIVRE:account-1"), {
      marketplaceAccountId: "account-1",
      externalId: "MLB3",
      marketplace: "MERCADO_LIVRE",
      revenue: 20,
      marketplaceFees: 2,
      shippingCost: null,
      accountTax: null,
    });
  });

  it("agrega top items, visitas, Ads e o resumo atual/anterior", async () => {
    const performanceRows = [
      { userId: "user-1", marketplaceAccountId: "account-1", externalId: "MLB1", marketplace: "MERCADO_LIVRE", revenue: 100, soldQty: 2, visits: 10, date: day("2026-08-01") },
      { userId: "user-1", marketplaceAccountId: "account-1", externalId: "MLB1", marketplace: "MERCADO_LIVRE", revenue: 50, soldQty: 1, visits: 5, date: day("2026-07-01") },
      { userId: "user-1", marketplaceAccountId: "account-2", externalId: "MLB1", marketplace: "MERCADO_LIVRE", revenue: 200, soldQty: 1, visits: 7, date: day("2026-08-01") },
    ];
    const costRows = [
      { marketplaceAccountId: "account-1", externalId: "MLB1", marketplace: "MERCADO_LIVRE", variationKey: NO_VARIATION_SNAPSHOT_KEY, date: day("2026-08-01"), revenue: 100, soldQty: 2 },
      { marketplaceAccountId: "account-2", externalId: "MLB1", marketplace: "MERCADO_LIVRE", variationKey: NO_VARIATION_SNAPSHOT_KEY, date: day("2026-08-01"), revenue: 200, soldQty: 1 },
    ];
    const { repository } = createRepository({
      overrides: {
        itemPerformanceSnapshot: { findMany: async () => performanceRows },
        itemSalesCostSnapshot: { findMany: async () => costRows },
        dailyAdItemSnapshot: {
          findMany: async (args: unknown) => {
            const where = (args as {
              where: { OR?: Array<Record<string, unknown>> };
            }).where;
            assert.deepEqual(where.OR, [
              { marketplace: { not: "SHOPEE" } },
              { campaignType: { not: "SHOP_GMV_MAX" } },
              { campaignType: null },
            ]);
            return [
              {
                itemId: "MLB1",
                marketplaceAccountId: "account-1",
                marketplace: "MERCADO_LIVRE",
                adSpend: 1.111,
              },
              {
                itemId: "MLB1",
                marketplaceAccountId: "account-1",
                marketplace: "MERCADO_LIVRE",
                adSpend: 2.222,
              },
              {
                itemId: "SHOPEE1",
                marketplaceAccountId: "account-1",
                marketplace: "SHOPEE",
                campaignType: "SHOP_GMV_MAX",
                adSpend: 202.28,
              },
              {
                itemId: "SHOPEE2",
                marketplaceAccountId: "account-1",
                marketplace: "SHOPEE",
                campaignType: "PRODUCT_MANUAL",
                adSpend: 12,
              },
              {
                itemId: "SHOPEE3",
                marketplaceAccountId: "account-1",
                marketplace: "SHOPEE",
                campaignType: null,
                adSpend: 5,
              },
            ].filter(
              (row) =>
                row.marketplace !== "SHOPEE" ||
                row.campaignType === undefined ||
                row.campaignType === null ||
                row.campaignType !== "SHOP_GMV_MAX",
            );
          },
        },
        item: { findMany: async () => [
          { marketplaceAccountId: "account-1", externalId: "MLB1", marketplace: "MERCADO_LIVRE", title: "Produto A", thumbnail: null, sku: "SKU-A", price: 80, cost: 10, variations: [] },
          { marketplaceAccountId: "account-2", externalId: "MLB1", marketplace: "MERCADO_LIVRE", title: "Produto B", thumbnail: "b.jpg", sku: null, price: 200, cost: null, variations: [] },
        ] },
        dailyRevenueSnapshot: { findMany: async () => [{ ...baseRevenue, visits: 10 }] },
      },
      adRollups: [{ date: day("2026-08-01"), adSpend: 1.111 }, { date: day("2026-08-02"), adSpend: 2.222 }],
    });
    const filters = { dateFrom: day("2026-08-01"), dateTo: day("2026-08-31") };
    const top = await repository.getTopItems("user-1", filters, 2);
    assert.deepEqual(top.map((row) => row.marketplaceAccountId), ["account-2", "account-1"]);
    const ads = await repository.getAdSpendByItem("user-1", filters);
    assert.equal(ads.get("MLB1:MERCADO_LIVRE:account-1"), 3.33);
    assert.equal(ads.has("SHOPEE1:SHOPEE:account-1"), false);
    assert.equal(ads.get("SHOPEE2:SHOPEE:account-1"), 12);
    assert.equal(ads.get("SHOPEE3:SHOPEE:account-1"), 5);
    assert.equal(await repository.sumVisits("user-1", filters), 10);
    assert.equal(await repository.sumAdSpend("user-1", filters), 3.33);
    const summary = await repository.getDashboardItemPerformanceForRanges("user-1", {
      current: filters,
      previous: { dateFrom: day("2026-07-01"), dateTo: day("2026-07-31") },
      limit: 2,
    });
    assert.equal(summary.current.visits, 17);
    assert.equal(summary.current.topItems[0]!.title, "Produto B");
    assert.equal(summary.current.topItems[1]!.adSpend, 3.33);
    assert.equal(summary.previous.visits, 5);
  });

  it("migra diário para semanal e semanal para mensal antes de remover origens", async () => {
    const dailyRows = [
      { ...baseRevenue, id: "d1", date: day("2026-08-03"), totalUnits: 1, returnedOrders: 0, returnedRevenue: 0, visits: 2 },
      { ...baseRevenue, id: "d2", date: day("2026-08-04"), revenue: 50, orders: 1, totalUnits: 2, returnedOrders: 1, returnedRevenue: 10, visits: 3 },
    ];
    const weeklyRows = [
      { ...baseRevenue, id: "w1", weekStart: day("2026-08-03"), totalUnits: 1, returnedOrders: 0, returnedRevenue: 0, visits: 2 },
      { ...baseRevenue, id: "w2", weekStart: day("2026-08-10"), revenue: 50, orders: 0, totalUnits: 2, returnedOrders: 1, returnedRevenue: 10, visits: 3 },
    ];
    const { repository, calls } = createRepository({
      overrides: {
        dailyRevenueSnapshot: { findMany: async () => dailyRows },
        weeklyRevenueSnapshot: { findMany: async () => weeklyRows },
      },
    });
    await repository.migrateDailyToWeekly(day("2026-08-01"), day("2026-08-31"));
    await repository.migrateWeeklyToMonthly(day("2026-08-01"), day("2026-08-31"));
    await repository.deleteMonthlyOlderThan(day("2025-01-01"));
    const weeklyUpsert = calls.find((call) => call.model === "weeklyRevenueSnapshot" && call.method === "upsert")!;
    assert.equal((weeklyUpsert.args as any).create.revenue, 150);
    assert.equal((weeklyUpsert.args as any).create.avgTicket, 50);
    assert.equal(calls.some((call) => call.model === "dailyRevenueSnapshot" && call.method === "deleteMany"), true);
    assert.equal(calls.filter((call) => call.model === "monthlyRevenueSnapshot" && call.method === "upsert").length, 1);
    assert.equal(calls.some((call) => call.model === "weeklyRevenueSnapshot" && call.method === "deleteMany"), true);
    assert.equal(calls.some((call) => call.model === "monthlyRevenueSnapshot" && call.method === "deleteMany"), true);
  });

  it("retorna e atualiza receita diária por identidade composta", async () => {
    const found = createRepository({
      overrides: { dailyRevenueSnapshot: { findUnique: async () => ({ revenue: 42.5 }) } },
    });
    assert.deepEqual(await found.repository.getRevenueForDay("account-1", day("2026-08-01")), { revenue: 42.5 });
    await found.repository.updateDailyRevenueAds("account-1", day("2026-08-01"), {
      adSpend: 5,
      grossProfit: 20,
      profitMargin: 40,
    });
    const update = found.calls.find((call) => call.method === "update")!;
    assert.deepEqual((update.args as any).data, { adSpend: 5, grossProfit: 20, profitMargin: 40 });
    const missing = createRepository();
    assert.equal(await missing.repository.getRevenueForDay("account-1", day("2026-08-01")), null);
  });

  it("separa ranges semanais e mensais normalizando valores ausentes", async () => {
    const weekly = createRepository({
      overrides: {
        weeklyRevenueSnapshot: {
          findMany: async () => [{
            ...baseRevenue,
            weekStart: day("2026-03-02"),
            totalUnits: null,
            returnedOrders: null,
            returnedRevenue: null,
            visits: null,
          }],
        },
      },
    });
    const weeklyResult = await weekly.repository.getRevenueForRanges(
      "user-1",
      { dateFrom: day("2026-01-01"), dateTo: day("2026-08-01") },
      { dateFrom: day("2026-03-01"), dateTo: day("2026-03-31") },
    );
    assert.equal(weeklyResult.current[0]!.visits, 0);
    assert.equal(weeklyResult.previous[0]!.totalUnits, 0);

    const monthly = createRepository({
      overrides: {
        monthlyRevenueSnapshot: {
          findMany: async () => [{
            ...baseRevenue,
            monthStart: day("2025-01-01"),
            totalUnits: null,
            returnedOrders: null,
            returnedRevenue: null,
            visits: null,
          }],
        },
      },
    });
    const monthlyResult = await monthly.repository.getRevenueForRanges(
      "user-1",
      { dateFrom: day("2024-01-01"), dateTo: day("2026-08-01") },
      { dateFrom: day("2025-01-01"), dateTo: day("2025-01-31") },
    );
    assert.equal(monthlyResult.current[0]!.returnedRevenue, 0);
    assert.equal(monthlyResult.previous[0]!.periodLabel, "Jan/25");
  });

  it("migra métricas nulas e calcula ticket zero em agregações repetidas", async () => {
    const nullRevenue = {
      ...baseRevenue,
      revenue: 0,
      orders: 0,
      totalUnits: null,
      returnedOrders: null,
      returnedRevenue: null,
      visits: null,
    };
    const { repository, calls } = createRepository({
      overrides: {
        dailyRevenueSnapshot: {
          findMany: async () => [
            { ...nullRevenue, id: "d-null-1", date: day("2026-08-03") },
            { ...nullRevenue, id: "d-null-2", date: day("2026-08-04") },
          ],
        },
        weeklyRevenueSnapshot: {
          findMany: async () => [
            { ...nullRevenue, id: "w-null-1", weekStart: day("2026-08-03") },
            { ...nullRevenue, id: "w-null-2", weekStart: day("2026-08-10") },
          ],
        },
      },
    });

    await repository.migrateDailyToWeekly(day("2026-08-01"), day("2026-08-31"));
    await repository.migrateWeeklyToMonthly(day("2026-08-01"), day("2026-08-31"));

    const weeklyUpsert = calls.find((call) => call.model === "weeklyRevenueSnapshot" && call.method === "upsert")!;
    const monthlyUpsert = calls.find((call) => call.model === "monthlyRevenueSnapshot" && call.method === "upsert")!;
    assert.deepEqual(
      {
        avgTicket: (weeklyUpsert.args as any).create.avgTicket,
        totalUnits: (weeklyUpsert.args as any).create.totalUnits,
        returnedOrders: (weeklyUpsert.args as any).create.returnedOrders,
        returnedRevenue: (weeklyUpsert.args as any).create.returnedRevenue,
        visits: (weeklyUpsert.args as any).create.visits,
      },
      { avgTicket: 0, totalUnits: 0, returnedOrders: 0, returnedRevenue: 0, visits: 0 },
    );
    assert.equal((monthlyUpsert.args as any).create.avgTicket, 0);
  });

  it("cobre respostas vazias e agrega custos por dia", async () => {
    const empty = createRepository();
    const filters = { dateFrom: day("2026-08-01"), dateTo: day("2026-08-31") };
    assert.deepEqual(await empty.repository.getItemCostAggregates("user-1", filters), new Map());
    assert.deepEqual(await empty.repository.getAdSpendForPeriods("user-1", {}, []), []);
    assert.deepEqual(await empty.repository.getAdRollupsForPeriods("user-1", {}, []), []);
    assert.deepEqual(await empty.repository.getCmvAndTaxesForPeriods("user-1", {}, []), []);
    await empty.repository.migrateDailyToWeekly(day("2026-08-01"), day("2026-08-31"));
    await empty.repository.migrateWeeklyToMonthly(day("2026-08-01"), day("2026-08-31"));
    assert.equal(empty.calls.some((call) => call.method === "upsert"), false);

    const daily = createRepository({
      overrides: {
        itemSalesCostSnapshot: {
          findMany: async () => [{
            marketplaceAccountId: "account-1",
            externalId: "MLB1",
            marketplace: "MERCADO_LIVRE",
            variationKey: NO_VARIATION_SNAPSHOT_KEY,
            date: day("2026-08-01"),
            revenue: 12.34,
            soldQty: 2,
          }],
        },
        item: {
          findMany: async () => [{
            marketplaceAccountId: "account-1",
            externalId: "MLB1",
            marketplace: "MERCADO_LIVRE",
            cost: 2.5,
            variations: [],
          }],
        },
      },
    });
    const byDate = await daily.repository.getDailyItemCostAggregates("user-1", filters);
    assert.equal(byDate.get("MLB1:MERCADO_LIVRE:account-1:2026-08-01T00:00:00.000Z")!.cmv, 5);
    const periods = await daily.repository.getCmvAndTaxesForPeriods("user-1", {}, [
      { dateFrom: day("2026-08-01"), dateTo: day("2026-08-01") },
      { dateFrom: day("2026-08-02"), dateTo: day("2026-08-02") },
    ]);
    assert.deepEqual(periods, [
      { cmv: 5, taxes: 0, hasAllCostData: true, missingSoldQty: 0, missingRevenue: 0 },
      { cmv: 0, taxes: 0, hasAllCostData: true, missingSoldQty: 0, missingRevenue: 0 },
    ]);
  });

  it("mantém dashboard vazio sem carregar cadastro de item", async () => {
    const { repository, calls } = createRepository();
    const result = await repository.getDashboardItemPerformanceForRanges("user-1", {
      current: { dateFrom: day("2026-08-01"), dateTo: day("2026-08-31") },
      previous: { dateFrom: day("2026-09-01"), dateTo: day("2026-09-30") },
      limit: 10,
    });
    assert.deepEqual(result, {
      current: { cmv: 0, visits: 0, topItems: [] },
      previous: { cmv: 0, visits: 0 },
    });
    assert.equal(calls.filter((call) => call.model === "item" && call.method === "findMany").length, 0);
  });

  it("resume item sem cadastro, custo ou Ads usando fallbacks seguros", async () => {
    const row = {
      userId: "user-1",
      marketplaceAccountId: "account-1",
      externalId: "MLB-SEM-CADASTRO",
      marketplace: "MERCADO_LIVRE",
      revenue: 20,
      soldQty: 1,
      visits: 2,
      date: day("2026-08-01"),
    };
    const { repository } = createRepository({
      overrides: {
        itemPerformanceSnapshot: {
          findMany: async () => [row, { ...row, revenue: 30, soldQty: 2, visits: 3 }],
        },
      },
    });

    const result = await repository.getDashboardItemPerformanceForRanges("user-1", {
      current: { dateFrom: day("2026-08-01"), dateTo: day("2026-08-31") },
      previous: { dateFrom: day("2026-07-01"), dateTo: day("2026-07-31") },
      limit: 10,
    });

    assert.deepEqual(result.current.topItems, [{
      userId: "user-1",
      marketplaceAccountId: "account-1",
      externalId: "MLB-SEM-CADASTRO",
      marketplace: "MERCADO_LIVRE",
      revenue: 50,
      soldQty: 3,
      visits: 5,
      title: "MLB-SEM-CADASTRO",
      thumbnail: "",
      sku: null,
      price: 0,
      cost: null,
      cmv: 0,
      hasAllCostData: false,
      adSpend: 0,
    }]);
  });
});
