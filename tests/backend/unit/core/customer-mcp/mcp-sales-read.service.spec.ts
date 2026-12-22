import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { McpSalesReadService } from "@orbmetrics/core/customer-mcp/services/mcp-sales-read.service";
import { TOOL_DESCRIPTIONS } from "@orbmetrics/customer-mcp/transport/tool-descriptions";
import type {
  IMcpSalesSnapshotRepository,
  McpCostUniverse,
  McpDailySalesRow,
  McpItemProfitRow,
  McpItemQuantityRow,
  McpItemRevenueRow,
  McpSalesSnapshotScope,
} from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-sales-snapshot.repository";
import { callContext } from "./fakes";

const AT = Date.parse("2026-11-08T15:00:00.000Z");

const row = (account: string, day: string, overrides: Partial<McpDailySalesRow> = {}): McpDailySalesRow => ({
  marketplaceAccountId: account,
  date: new Date(`${day}T00:00:00.000Z`),
  revenue: 100,
  returnedRevenue: 0,
  orders: 2,
  totalUnits: 3,
  cancelledOrders: 1,
  returnedOrders: 0,
  updatedAt: new Date(`${day}T22:00:00.000Z`),
  ...overrides,
});

const EMPTY_UNIVERSE: McpCostUniverse = {
  rows: 0, accountsWithData: 0,
  sums: { revenue: 0, fees: 0, shipping: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 },
  known: { fees: 0, shipping: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 },
  cmvBases: [], cmvComputedAtFrom: null, cmvComputedAtTo: null, dataThrough: null, updatedAt: null,
};
const KNOWN_UNIVERSE: McpCostUniverse = {
  rows: 2,
  accountsWithData: 1,
  sums: { revenue: 200, fees: 20, shipping: 10, accountTax: 4, estimatedCmv: 60, contributionProfit: 106 },
  known: { fees: 2, shipping: 2, accountTax: 2, estimatedCmv: 2, contributionProfit: 2 },
  cmvBases: ["CURRENT_REGISTERED_UNIT_COST"],
  cmvComputedAtFrom: new Date("2026-11-05T10:00:00.000Z"),
  cmvComputedAtTo: new Date("2026-11-06T10:00:00.000Z"),
  dataThrough: new Date("2026-11-02T00:00:00.000Z"),
  updatedAt: new Date("2026-11-06T10:00:00.000Z"),
};
const withUniverse = (overrides: Partial<McpCostUniverse>): McpCostUniverse => ({ ...KNOWN_UNIVERSE, ...overrides });

interface AdsRollupDouble {
  marketplaceAccountId: string;
  date: Date;
  adSpend: number;
}
const daysOf = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00.000Z`); at <= Date.parse(`${to}T00:00:00.000Z`); at += 86_400_000) out.push(new Date(at).toISOString().slice(0, 10));
  return out;
};
/** A rollup for every account and day of the period: the first day carries the spend, the rest are explicit zeros. */
const fullAds = (total: number, accounts: string[] = ["acc-1"], from = "2026-11-01", to = "2026-11-03"): AdsRollupDouble[] =>
  accounts.flatMap((account) =>
    daysOf(from, to).map((day, index) => ({ marketplaceAccountId: account, date: new Date(`${day}T00:00:00.000Z`), adSpend: index === 0 ? total : 0 })),
  );
const adsRow = (account: string, day: string, adSpend: number): AdsRollupDouble => ({ marketplaceAccountId: account, date: new Date(`${day}T00:00:00.000Z`), adSpend });

function fixture(
  options: {
    ads?: AdsRollupDouble[];
    daily?: McpDailySalesRow[];
    ranked?: McpItemQuantityRow[];
    revenueRanked?: McpItemRevenueRow[];
    profitRanked?: McpItemProfitRow[];
    universe?: McpCostUniverse;
  } = {},
) {
  const calls: Array<{ method: string; scope: McpSalesSnapshotScope; limit?: number }> = [];
  const adsCalls: Array<{ userId: string; filters: Record<string, unknown> }> = [];
  const repository: IMcpSalesSnapshotRepository = {
    findDailyRows: async (scope) => {
      calls.push({ method: "daily", scope });
      return options.daily ?? [];
    },
    topItemsByQuantity: async (scope, limit) => {
      calls.push({ method: "topQuantity", scope, limit });
      return options.ranked ?? [];
    },
    topItemsByRevenue: async (scope, limit) => {
      calls.push({ method: "topRevenue", scope, limit });
      return options.revenueRanked ?? [];
    },
    topItemsByProfit: async (scope, limit) => {
      calls.push({ method: "topProfit", scope, limit });
      return options.profitRanked ?? [];
    },
    costUniverse: async (scope) => {
      calls.push({ method: "universe", scope });
      return options.universe ?? EMPTY_UNIVERSE;
    },
    // Used by the Ads tools only; the sales reads describe their own estimate through costUniverse.
    costEstimateWindow: async () => {
      throw new Error("sales reads never ask for the Ads estimate window");
    },
    itemSnapshotCoverage: async () => {
      const present = (options.ranked ?? options.revenueRanked ?? []).length > 0;
      return {
        accountsWithData: present ? 1 : 0,
        dataThrough: present ? new Date("2026-11-07T00:00:00.000Z") : null,
        updatedAt: present ? new Date("2026-11-07T23:00:00.000Z") : null,
      };
    },
    findItemIdentities: async (_owner, items) =>
      items.filter((item) => item.externalId !== "NOID").map((item) => ({ ...item, title: `Título ${item.externalId}`, sku: "sku-1" })),
  };
  const ads = {
    getDailyAccountRollupsByUserId: async (userId: string, filters: Record<string, unknown>) => {
      adsCalls.push({ userId, filters });
      return options.ads ?? [];
    },
  };
  return { service: new McpSalesReadService(repository, ads as never), calls, adsCalls, methods: () => calls.map((call) => call.method) };
}

const WEEK = { dateFrom: "2026-11-01", dateTo: "2026-11-03" };
const TWO_DAYS = [row("acc-1", "2026-11-01"), row("acc-1", "2026-11-02")];
const reasonFor = (result: { data: Record<string, unknown> }, metric: string) =>
  (result.data.unavailableMetrics as Array<{ metric: string; reason: string }>).find((item) => item.metric === metric)?.reason;
const hiddenRole = (...hiddenMetrics: string[]) =>
  callContext({ isOwner: false, permissions: { "dashboard.overview": { access: "read", hiddenMetrics } } });

describe("McpSalesReadService (snapshots only, BRL)", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("queries the tenant, the effective accounts and the civil-day keys of the period", async () => {
    const { service, calls } = fixture({ daily: [row("acc-2", "2026-11-02")] });
    await service.overview(callContext(), WEEK, ["acc-2"]);
    assert.equal(calls[0].scope.ownerId, "owner-1");
    assert.deepEqual(calls[0].scope.accountIds, ["acc-2"]);
    assert.equal(calls[0].scope.dateFrom.toISOString(), "2026-11-01T00:00:00.000Z");
    assert.equal(calls[0].scope.dateTo.toISOString(), "2026-11-03T00:00:00.000Z");
  });

  it("serves the existing snapshots in BRL: counts, revenue, returned value and ticket (no currency gate)", async () => {
    const { service } = fixture({
      daily: [row("acc-1", "2026-11-01", { revenue: 100.005, returnedRevenue: 10 }), row("acc-2", "2026-11-02", { revenue: 50, orders: 3 })],
    });
    const result = await service.overview(callContext(), WEEK, ["acc-1", "acc-2"]);
    assert.deepEqual(
      Object.fromEntries(Object.entries(result.data.summary as object).filter(([key]) => !["fees", "shippingCosts", "taxes", "estimatedCmv", "contributionProfit", "contributionMargin"].includes(key))),
      { totalOrders: 5, totalUnits: 6, cancelledOrders: 2, returnedOrders: 0, totalRevenue: 150.01, returnedRevenue: 10, avgTicket: 30 },
    );
    assert.equal(result.currency, "BRL");
    assert.equal(result.data.currency, "BRL");
    assert.doesNotMatch(JSON.stringify(result), /moeda (não|desconhecida)|CURRENCY_|ROLLOUT/i);
  });

  it("distinguishes a persisted zero row from an absent snapshot and reports real coverage", async () => {
    const zero = row("acc-1", "2026-11-01", { revenue: 0, orders: 0, totalUnits: 0, cancelledOrders: 0 });
    const withZero = await fixture({ daily: [zero] }).service.overview(callContext(), { dateFrom: "2026-11-01", dateTo: "2026-11-01" }, ["acc-1"]);
    const summary = withZero.data.summary as Record<string, unknown>;
    assert.deepEqual([summary.totalOrders, summary.totalRevenue, summary.avgTicket], [0, 0, null], "zero revenue is a value, no orders means no ticket");
    assert.equal(withZero.dataPresent, true, "presence comes from the source row, not from non-zero values");
    assert.equal(withZero.coverageStatus, "complete");

    const absent = await fixture({ daily: [] }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(absent.data.summary, null, "no snapshot is unknown, never zero");
    assert.equal(absent.dataPresent, false);
    assert.equal(absent.coverageStatus, "unavailable");
    assert.equal(absent.dataThrough, null);
    assert.equal(absent.syncedAt, undefined);
    assert.equal(absent.accountsWithData, 0);
    assert.equal(absent.currency, "BRL");
  });

  it("reports partial coverage by account and day with provable reference and update instants", async () => {
    const { service } = fixture({ daily: [row("acc-1", "2026-11-01"), row("acc-1", "2026-11-03")] });
    const result = await service.overview(callContext(), WEEK, ["acc-1", "acc-2"]);
    const coverage = result.data.snapshotCoverage as Record<string, unknown>;
    assert.equal(coverage.accountDaysExpected, 6);
    assert.equal(coverage.accountDaysPresent, 2);
    assert.equal(coverage.daysWithSnapshot, 2);
    assert.equal(result.coverageStatus, "partial");
    assert.equal(result.accountsQueried, 2);
    assert.equal(result.accountsWithData, 1);
    assert.equal(result.dataThrough, "2026-11-03");
    assert.equal(result.syncedAt, "2026-11-03T22:00:00.000Z");
  });

  it("returns one point per day with daily revenue, null for absent snapshots, summing accounts per day", async () => {
    const { service } = fixture({ daily: [row("acc-1", "2026-11-01"), row("acc-2", "2026-11-01", { orders: 4, revenue: 20 })] });
    const result = await service.trend(callContext(), WEEK, ["acc-1", "acc-2"]);
    const points = result.data.points as Array<Record<string, unknown>>;
    assert.equal(points.length, 3);
    assert.deepEqual(points[0], {
      date: "2026-11-01", snapshot: "present", accountsWithSnapshot: 2, orders: 6, totalUnits: 6, cancelledOrders: 2, returnedOrders: 0, revenue: 120,
    });
    assert.deepEqual(points[1], {
      date: "2026-11-02", snapshot: "absent", accountsWithSnapshot: 0, orders: null, totalUnits: null, cancelledOrders: null, returnedOrders: null, revenue: null,
    });
    assert.equal(result.currency, "BRL");
    assert.equal(result.dataPresent, true);
    const empty = await fixture().service.trend(callContext(), WEEK, ["acc-1"]);
    assert.equal(empty.dataPresent, false);
    assert.equal(empty.coverageStatus, "unavailable");
  });

  it("never calls the repository when no authorized account is left (empty means none, not all)", async () => {
    const { service, calls } = fixture();
    const overview = await service.overview(callContext(), {}, []);
    const trend = await service.trend(callContext(), {}, []);
    const top = await service.topProducts(callContext(), {}, []);
    assert.equal(calls.length, 0);
    assert.equal(overview.data.summary, null);
    assert.deepEqual(trend.data.points, []);
    assert.deepEqual(top.data.items, []);
    for (const result of [overview, trend, top]) {
      assert.equal(result.coverageStatus, "unavailable");
      assert.equal(result.accountsQueried, 0);
      assert.equal(result.dataPresent, undefined);
      assert.equal(result.currency, "BRL");
    }
  });

  it("removes revenue values and the derived ticket for roles that hide financial metrics, listing them as omitted", async () => {
    const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE }).service.overview(hiddenRole("revenue"), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, unknown>;
    for (const field of ["totalRevenue", "returnedRevenue", "avgTicket", "fees", "shippingCosts", "taxes", "estimatedCmv", "contributionProfit", "contributionMargin"]) {
      assert.equal(field in summary, false, field);
      assert.ok(result.omittedFields?.includes(field), field);
    }
    assert.equal(result.data.costEstimate, null);
    assert.equal(summary.totalOrders, 4);
  });

  it("regression: a role that hides only avgTicket cannot rebuild it from any response (overview, trend, rankings, subsets)", async () => {
    const role = hiddenRole("avgTicket");
    const daily = [row("acc-1", "2026-11-01", { revenue: 100, orders: 2 }), row("acc-2", "2026-11-01", { revenue: 50, orders: 1 })];
    const revenueRanked: McpItemRevenueRow[] = [{ marketplaceAccountId: "acc-1", externalId: "A", marketplace: "MERCADO_LIVRE", soldQty: 1, revenue: 100 }];
    for (const accounts of [["acc-1", "acc-2"], ["acc-1"]]) {
      const { service } = fixture({ daily, universe: KNOWN_UNIVERSE, ads: fullAds(30, accounts), revenueRanked });
      const overview = await service.overview(role, WEEK, accounts);
      const summary = overview.data.summary as Record<string, unknown>;
      // Orders stay visible, but no money value that could be divided by them (or that implies revenue) survives.
      assert.ok(typeof summary.totalOrders === "number" && summary.totalOrders > 0);
      for (const field of ["avgTicket", "totalRevenue", "returnedRevenue", "fees", "shippingCosts", "taxes", "estimatedCmv", "contributionProfit", "contributionMargin", "adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
        assert.equal(field in summary, false, `${field} (${accounts.length} account(s))`);
        assert.ok(overview.omittedFields?.includes(field), `${field} listed as omitted`);
      }
      assert.equal(overview.data.costEstimate, null);
      const trend = await service.trend(role, WEEK, accounts);
      assert.ok((trend.data.points as Array<Record<string, unknown>>).every((point) => !("revenue" in point) && point.orders !== undefined));
      assert.ok(trend.omittedFields?.includes("revenue"));
      for (const sortBy of ["revenue", "profit"] as const) {
        await assert.rejects(service.topProducts(role, { sortBy }, accounts), (error: unknown) => (error as { code?: string }).code === "FORBIDDEN");
      }
      const quantity = await service.topProducts(role, { sortBy: "quantity" }, accounts);
      assert.ok((quantity.data.items as Array<Record<string, unknown>>).every((item) => !("revenue" in item) && !("contributionProfit" in item)));
    }
  });

  it("hides the daily revenue from restricted roles while keeping the counts", async () => {
    const result = await fixture({ daily: TWO_DAYS }).service.trend(hiddenRole("profit"), WEEK, ["acc-1"]);
    assert.ok((result.data.points as Array<Record<string, unknown>>).every((point) => !("revenue" in point)));
    assert.ok(result.omittedFields?.includes("revenue"));
    assert.equal((result.data.points as Array<{ orders: number | null }>)[0].orders, 2);
  });

  it("ranks by quantity through the database with the limit applied there, enriching identification only", async () => {
    const ranked: McpItemQuantityRow[] = [
      { marketplaceAccountId: "acc-1", externalId: "LOW-REVENUE", marketplace: "MERCADO_LIVRE", soldQty: 900 },
      { marketplaceAccountId: "acc-1", externalId: "NOID", marketplace: "MERCADO_LIVRE", soldQty: 5 },
    ];
    const { service, calls } = fixture({ ranked });
    const result = await service.topProducts(callContext(), { limit: 2 }, ["acc-1"]);
    assert.equal(calls[0].limit, 2, "the limit reaches the repository so it is applied after global ordering");
    assert.equal(result.data.sortBy, "quantity", "quantity is the default sort");
    const items = result.data.items as Array<Record<string, unknown>>;
    assert.deepEqual(items.map((item) => item.externalId), ["LOW-REVENUE", "NOID"]);
    assert.equal(items[0].title, "Título LOW-REVENUE");
    assert.equal(items[1].title, null, "an item without identification stays in the ranking");
    assert.deepEqual(Object.keys(items[0]).sort(), ["externalId", "marketplace", "marketplaceAccountId", "sku", "soldQty", "title"]);
    assert.equal(result.dataThrough, "2026-11-07");
    assert.equal(result.syncedAt, "2026-11-07T23:00:00.000Z");
    assert.equal(result.dataPresent, true);
    assert.match(result.notes?.join(" ") ?? "", /somado e ordenado no banco antes do limite/);
  });

  it("clamps the limit and reports an empty ranking as unavailable, not as a zero list of proven data", async () => {
    const { service, calls } = fixture();
    const result = await service.topProducts(callContext(), { limit: 500 }, ["acc-1"]);
    assert.equal(calls[0].limit, 20);
    await service.topProducts(callContext(), { limit: 0 }, ["acc-1"]);
    assert.equal(calls[1].limit, 1);
    assert.equal(result.dataPresent, false);
    assert.equal(result.coverageStatus, "unavailable");
  });

  it("ranks by revenue globally in the database and declares BRL; an empty universe returns an empty ranking", async () => {
    const revenueRanked: McpItemRevenueRow[] = [
      { marketplaceAccountId: "acc-1", externalId: "BIG", marketplace: "MERCADO_LIVRE", soldQty: 1, revenue: 9000.126 },
      { marketplaceAccountId: "acc-1", externalId: "NOID", marketplace: "MERCADO_LIVRE", soldQty: 40, revenue: 100 },
    ];
    const { service, calls, methods } = fixture({ revenueRanked });
    const result = await service.topProducts(callContext(), { sortBy: "revenue", limit: 2 }, ["acc-1"]);
    assert.deepEqual(methods(), ["topRevenue"], "no proof query: existing snapshots are served");
    assert.equal(calls[0].limit, 2);
    const items = result.data.items as Array<Record<string, unknown>>;
    assert.deepEqual(items.map((item) => [item.externalId, item.revenue, item.soldQty]), [["BIG", 9000.13, 1], ["NOID", 100, 40]]);
    assert.equal(items[1].title, null);
    assert.equal(result.currency, "BRL");
    assert.equal(result.dataPresent, true);
    assert.deepEqual(result.omittedFields, ["profit", "netProfitAfterAds"]);
    const empty = await fixture().service.topProducts(callContext(), { sortBy: "revenue" }, ["acc-1"]);
    assert.deepEqual(empty.data.items, []);
    assert.equal(empty.coverageStatus, "unavailable");
  });

  it("refuses revenue and profit orderings to roles that hide financial metrics, but still ranks by quantity", async () => {
    const hidden = hiddenRole("revenue");
    for (const sortBy of ["revenue", "profit"] as const) {
      const guarded = fixture({ universe: KNOWN_UNIVERSE });
      await assert.rejects(guarded.service.topProducts(hidden, { sortBy }, ["acc-1"]), (error: unknown) => (error as { code?: string }).code === "FORBIDDEN");
      assert.equal(guarded.calls.length, 0, `${sortBy} ordering must not even query`);
    }
    const quantity = await fixture().service.topProducts(hidden, { sortBy: "quantity" }, ["acc-1"]);
    assert.equal(quantity.data.sortBy, "quantity");
  });
});

describe("McpSalesReadService persisted cost estimates and profit", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("returns the cost components and the canonical contribution profit, naming the CMV an estimate with basis and dates", async () => {
    const { service, methods } = fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE });
    const result = await service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, number>;
    assert.deepEqual(
      { fees: summary.fees, shippingCosts: summary.shippingCosts, taxes: summary.taxes, estimatedCmv: summary.estimatedCmv },
      { fees: 20, shippingCosts: 10, taxes: 4, estimatedCmv: 60 },
    );
    assert.equal(summary.contributionProfit, 200 - 20 - 10 - 60 - 4);
    assert.equal(summary.contributionMargin, 53);
    assert.equal("cmv" in summary, false, "never presented as realized/historical cmv");
    assert.deepEqual(result.data.costEstimate, {
      cmvBasis: ["CURRENT_REGISTERED_UNIT_COST"],
      cmvComputedAtFrom: "2026-11-05T10:00:00.000Z",
      cmvComputedAtTo: "2026-11-06T10:00:00.000Z",
      rowsConsidered: 2,
      rowsWithUnknownCost: 0,
    });
    assert.deepEqual(methods(), ["daily", "universe"]);
    assert.match(result.notes?.join(" ") ?? "", /ESTIMATIVAS persistidas/);
  });

  it("never invents the Ads spend: without Ads coverage adSpend and its derivatives stay unavailable (not zero), even with every cost known", async () => {
    // Previously these were always unavailable (ADS_SPEND_NOT_PROVEN); they now depend on the Ads snapshots covering the period.
    const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE }).service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, unknown>;
    for (const name of ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(name in summary, false, name);
      assert.equal(reasonFor(result, name), "ADS_COVERAGE_INCOMPLETE", name);
    }
    assert.deepEqual(result.data.adsCoverage, { dataThrough: null, spendAvailable: false, accountDaysExpected: 3, accountDaysPresent: 0 });
    for (const name of ["contributionProfit", "estimatedCmv", "fees"]) {
      assert.equal(reasonFor(result, name), undefined, `${name} is available`);
    }
  });

  it("a component with any unknown row is unavailable and blocks the profit, while the known components still come out", async () => {
    const universe = withUniverse({ known: { ...KNOWN_UNIVERSE.known, estimatedCmv: 1, contributionProfit: 1 } });
    const result = await fixture({ daily: TWO_DAYS, universe }).service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, number>;
    assert.equal(summary.fees, 20);
    assert.equal("estimatedCmv" in summary, false);
    assert.equal(reasonFor(result, "estimatedCmv"), "UNIT_COST_NOT_REGISTERED");
    assert.equal(reasonFor(result, "contributionProfit"), "PROFIT_COMPONENTS_INCOMPLETE");
    assert.equal(reasonFor(result, "contributionMargin"), "PROFIT_COMPONENTS_INCOMPLETE");
    assert.equal(summary.totalRevenue, 200, "revenue itself stays available");
    const nullShipping = withUniverse({ known: { ...KNOWN_UNIVERSE.known, shipping: 0, contributionProfit: 0 } });
    const second = await fixture({ daily: TWO_DAYS, universe: nullShipping }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(reasonFor(second, "shippingCosts"), "COMPONENT_INCOMPLETE");
    assert.equal("contributionProfit" in (second.data.summary as object), false, "an unknown freight is not a zero freight");
  });

  it("requires the cost rows to reconcile with the daily revenue, otherwise sales without an item row are missing", async () => {
    const universe = withUniverse({ sums: { ...KNOWN_UNIVERSE.sums, revenue: 150 } });
    const result = await fixture({ daily: TWO_DAYS, universe }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(reasonFor(result, "contributionProfit"), "COST_COVERAGE_INCOMPLETE");
    assert.equal("fees" in (result.data.summary as object), false, "no cost component is offered for a partially covered revenue");
    const rounding = withUniverse({ sums: { ...KNOWN_UNIVERSE.sums, revenue: 200.004 } });
    const ok = await fixture({ daily: TWO_DAYS, universe: rounding }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(reasonFor(ok, "contributionProfit"), undefined, "float rounding inside a cent is tolerated");
  });

  it("keeps costs unavailable for an absent cost snapshot or an absent sales snapshot, without querying the cost universe", async () => {
    const absentCosts = await fixture({ daily: TWO_DAYS, universe: withUniverse({ rows: 0 }) }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(reasonFor(absentCosts, "contributionProfit"), "COST_SNAPSHOT_ABSENT");
    assert.equal(absentCosts.data.costEstimate, null);
    assert.equal((absentCosts.data.summary as { totalRevenue: number }).totalRevenue, 200);
    const noSales = fixture({ daily: [], universe: KNOWN_UNIVERSE });
    const result = await noSales.service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(reasonFor(result, "contributionProfit"), "NO_SALES_SNAPSHOT");
    assert.deepEqual(noSales.methods(), ["daily"]);
  });

  it("ranks by profit only after the WHOLE universe is known, then asks the database for the global top", async () => {
    const profitRanked: McpItemProfitRow[] = [
      { marketplaceAccountId: "acc-1", externalId: "SMALL-BUT-PROFITABLE", marketplace: "MERCADO_LIVRE", soldQty: 3, revenue: 50.004, contributionProfit: 45.126 },
      { marketplaceAccountId: "acc-1", externalId: "NOID", marketplace: "MERCADO_LIVRE", soldQty: 9, revenue: 900, contributionProfit: 12 },
    ];
    const { service, calls, methods } = fixture({ profitRanked, universe: KNOWN_UNIVERSE });
    const result = await service.topProducts(callContext(), { sortBy: "profit", limit: 2 }, ["acc-1"]);
    assert.deepEqual(methods(), ["universe", "topProfit"], "the universe is judged before ranking");
    assert.equal(calls[1].limit, 2);
    const items = result.data.items as Array<Record<string, unknown>>;
    assert.deepEqual(items.map((item) => [item.externalId, item.contributionProfit, item.revenue]), [["SMALL-BUT-PROFITABLE", 45.13, 50], ["NOID", 12, 900]]);
    assert.equal(items[1].title, null);
    assert.equal(result.data.profitMetric, "contributionProfit");
    assert.equal(result.currency, "BRL");
    assert.equal(result.dataThrough, "2026-11-02");
    assert.equal(result.accountsWithData, 1);
    // Previously "complete" whenever every account had a row; item and cost rows exist only on sale days, so the day universe is unproven.
    assert.equal(result.coverageStatus, "unknown");
    assert.deepEqual(result.omittedFields, ["netProfitAfterAds"]);
    assert.deepEqual((result.data.costEstimate as { cmvBasis: string[] }).cmvBasis, ["CURRENT_REGISTERED_UNIT_COST"]);
  });

  it("refuses a profit ranking when any candidate anywhere has an unknown profit (no complete global top)", async () => {
    const universe = withUniverse({ rows: 500, known: { ...KNOWN_UNIVERSE.known, contributionProfit: 499 } });
    const { service, methods } = fixture({ universe, profitRanked: [{ marketplaceAccountId: "acc-1", externalId: "TOP", marketplace: "MERCADO_LIVRE", soldQty: 1, revenue: 1, contributionProfit: 1 }] });
    const result = await service.topProducts(callContext(), { sortBy: "profit" }, ["acc-1"]);
    assert.equal(result.data.items, null);
    assert.deepEqual(result.data.unavailable, {
      sortBy: "profit", reason: "PROFIT_COMPONENTS_INCOMPLETE", detail: { rowsWithUnknownProfit: 1, rows: 500 },
    });
    assert.deepEqual(methods(), ["universe"], "the known candidates are never offered as a global top");
    assert.equal(result.currency, "BRL");
  });

  it("refuses a profit ranking when there is no persisted cost estimate", async () => {
    const { service, methods } = fixture({ universe: withUniverse({ rows: 0 }) });
    const result = await service.topProducts(callContext(), { sortBy: "profit" }, ["acc-1"]);
    assert.deepEqual(result.data.unavailable, { sortBy: "profit", reason: "COST_SNAPSHOT_ABSENT" });
    assert.deepEqual(methods(), ["universe"]);
  });
});

describe("McpSalesReadService Ads spend and profit after Ads", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("adds the Ads spend and the dashboard's profit-after-Ads family with the shared formula when every account has every day", async () => {
    const { service, adsCalls } = fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: fullAds(30) });
    const result = await service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, number>;
    assert.equal(summary.adSpend, 30);
    assert.equal(summary.netProfitAfterAds, 200 - 20 - 10 - 60 - 30 - 4);
    assert.equal(summary.netMarginAfterAds, 38);
    assert.equal(summary.grossProfit, summary.netProfitAfterAds, "the dashboard calls the same value grossProfit");
    assert.equal(summary.profitMargin, summary.netMarginAfterAds);
    assert.equal(summary.contributionProfit, 106, "profit before Ads is untouched");
    assert.deepEqual(result.data.adsCoverage, { dataThrough: "2026-11-03", spendAvailable: true, accountDaysExpected: 3, accountDaysPresent: 3 });
    for (const name of ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(reasonFor(result, name), undefined, name);
    }
    assert.equal(adsCalls.length, 1, "one batched read of the daily rollups");
    assert.equal(adsCalls[0].userId, "owner-1");
    assert.deepEqual(adsCalls[0].filters, { dateFrom: new Date("2026-11-01T00:00:00.000Z"), dateTo: new Date("2026-11-03T00:00:00.000Z"), accountIds: ["acc-1"] });
  });

  it("keeps explicit zero-spend days as values: the persisted row says the day was collected", async () => {
    const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: fullAds(0) }).service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, number>;
    assert.equal(summary.adSpend, 0);
    assert.equal(summary.netProfitAfterAds, summary.contributionProfit);
  });

  it("regression: rollups for D-3 and D-1 without D-2 do NOT announce the spend (the gap is unknown, not zero)", async () => {
    // Period 11-05..11-07 with today 11-08: the latest date is D-1 and the account answered, yet D-2 was never collected.
    const ads = [adsRow("acc-1", "2026-11-05", 10), adsRow("acc-1", "2026-11-07", 20)];
    const { service } = fixture({ daily: [row("acc-1", "2026-11-05")], universe: KNOWN_UNIVERSE, ads });
    const result = await service.overview(callContext(), { dateFrom: "2026-11-05", dateTo: "2026-11-07" }, ["acc-1"]);
    const summary = result.data.summary as Record<string, unknown>;
    for (const name of ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(name in summary, false, name);
      assert.equal(reasonFor(result, name), "ADS_COVERAGE_INCOMPLETE", name);
    }
    assert.deepEqual(result.data.adsCoverage, { dataThrough: "2026-11-07", spendAvailable: false, accountDaysExpected: 3, accountDaysPresent: 2 });
    const filled = await fixture({ daily: [row("acc-1", "2026-11-05")], universe: KNOWN_UNIVERSE, ads: [...ads, adsRow("acc-1", "2026-11-06", 0)] }).service.overview(
      callContext(), { dateFrom: "2026-11-05", dateTo: "2026-11-07" }, ["acc-1"],
    );
    assert.equal((filled.data.summary as { adSpend: number }).adSpend, 30, "the same days with an explicit zero for D-2 are complete");
  });

  it("refuses incomplete coverage of any account, day or edge instead of filling the missing spend with zero", async () => {
    const two = ["acc-1", "acc-2"];
    const cases: Array<[string, AdsRollupDouble[], string[]]> = [
      ["no rollups at all", [], ["acc-1"]],
      ["an account without any rollup", fullAds(30, ["acc-1"]), two],
      ["a gap in the middle for one account", [...fullAds(30, ["acc-1"]), adsRow("acc-2", "2026-11-01", 5), adsRow("acc-2", "2026-11-03", 5)], two],
      ["data that stops before the period end", [adsRow("acc-1", "2026-11-01", 5), adsRow("acc-1", "2026-11-02", 5)], ["acc-1"]],
      ["data that starts after the period start", [adsRow("acc-1", "2026-11-02", 5), adsRow("acc-1", "2026-11-03", 5)], ["acc-1"]],
      ["rows only from an unrelated account and from outside the period", [adsRow("acc-9", "2026-11-01", 5), adsRow("acc-1", "2026-10-31", 5)], ["acc-1"]],
    ];
    for (const [label, ads, accounts] of cases) {
      const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads }).service.overview(callContext(), WEEK, accounts);
      assert.equal("adSpend" in (result.data.summary as object), false, label);
      assert.equal(reasonFor(result, "adSpend"), "ADS_COVERAGE_INCOMPLETE", label);
      assert.equal(reasonFor(result, "netProfitAfterAds"), "ADS_COVERAGE_INCOMPLETE", label);
    }
  });

  it("does not ask Ads for a period that reaches today: Ads are consolidated only until D-1", async () => {
    const { service, adsCalls } = fixture({ daily: [row("acc-1", "2026-11-08")], universe: KNOWN_UNIVERSE, ads: fullAds(30, ["acc-1"], "2026-11-06", "2026-11-08") });
    const result = await service.overview(callContext(), { dateFrom: "2026-11-06", dateTo: "2026-11-08" }, ["acc-1"]);
    assert.equal(adsCalls.length, 0);
    for (const name of ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(reasonFor(result, name), "ADS_NOT_CONSOLIDATED_FOR_PERIOD", name);
      assert.equal(name in (result.data.summary as object), false, name);
    }
    const yesterday = await fixture({ daily: [row("acc-1", "2026-11-07")], universe: KNOWN_UNIVERSE, ads: fullAds(30, ["acc-1"], "2026-11-07", "2026-11-07") }).service.overview(
      callContext(), { dateFrom: "2026-11-07", dateTo: "2026-11-07" }, ["acc-1"],
    );
    assert.equal(reasonFor(yesterday, "adSpend"), undefined, "a period ending yesterday is consolidated");
  });

  it("returns the spend but not the net profit when a cost component is unknown", async () => {
    const universe = withUniverse({ known: { ...KNOWN_UNIVERSE.known, estimatedCmv: 1, contributionProfit: 1 } });
    const result = await fixture({ daily: TWO_DAYS, universe, ads: fullAds(30) }).service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, unknown>;
    assert.equal(summary.adSpend, 30);
    for (const name of ["netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(name in summary, false, name);
      assert.equal(reasonFor(result, name), "PROFIT_COMPONENTS_INCOMPLETE", name);
    }
  });

  it("does not query Ads without a sales snapshot, and hides the spend and net profit from restricted roles", async () => {
    const empty = fixture({ daily: [], ads: fullAds(30) });
    const none = await empty.service.overview(callContext(), WEEK, ["acc-1"]);
    assert.equal(empty.adsCalls.length, 0);
    assert.equal(reasonFor(none, "adSpend"), "NO_SALES_SNAPSHOT");
    const hidden = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: fullAds(30) }).service.overview(hiddenRole("cost"), WEEK, ["acc-1"]);
    for (const name of ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) {
      assert.equal(name in (hidden.data.summary as object), false, name);
      assert.ok(hidden.omittedFields?.includes(name), name);
    }
  });
});

describe("McpSalesReadService ranking coverage never claims days it cannot prove", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  const MONTH = { dateFrom: "2026-10-01", dateTo: "2026-10-30" };
  const quantityRow: McpItemQuantityRow = { marketplaceAccountId: "acc-1", externalId: "A", marketplace: "MERCADO_LIVRE", soldQty: 4 };
  const revenueRow: McpItemRevenueRow = { ...quantityRow, revenue: 40 };
  const profitRow: McpItemProfitRow = { ...revenueRow, contributionProfit: 10 };

  it("regression: a single sale on the first of 30 days is not 'complete', in quantity, revenue and profit rankings", async () => {
    // Every queried account has at least one row, which the previous code read as full coverage.
    const results = [
      await fixture({ ranked: [quantityRow] }).service.topProducts(callContext(), { ...MONTH, sortBy: "quantity" }, ["acc-1"]),
      await fixture({ revenueRanked: [revenueRow] }).service.topProducts(callContext(), { ...MONTH, sortBy: "revenue" }, ["acc-1"]),
      await fixture({ profitRanked: [profitRow], universe: KNOWN_UNIVERSE }).service.topProducts(callContext(), { ...MONTH, sortBy: "profit" }, ["acc-1"]),
    ];
    for (const result of results) {
      assert.notEqual(result.coverageStatus, "complete");
      assert.equal(result.coverageStatus, "unknown");
      assert.equal(result.dataPresent, true, "the existing snapshots are still ranked");
      assert.match((result.notes ?? []).join(" "), /não provam que todos os dias.*cobertura de conta × dia é desconhecida/);
    }
  });

  it("an account without any snapshot makes the ranking partial; no rows at all is unavailable", async () => {
    const partial = await fixture({ ranked: [quantityRow] }).service.topProducts(callContext(), { ...MONTH, sortBy: "quantity" }, ["acc-1", "acc-2"]);
    assert.equal(partial.coverageStatus, "partial");
    assert.equal(partial.accountsWithData, 1);
    const none = await fixture().service.topProducts(callContext(), { ...MONTH, sortBy: "quantity" }, ["acc-1"]);
    assert.equal(none.coverageStatus, "unavailable");
    const profitPartial = await fixture({ profitRanked: [profitRow], universe: withUniverse({ accountsWithData: 1 }) }).service.topProducts(
      callContext(), { ...MONTH, sortBy: "profit" }, ["acc-1", "acc-2"],
    );
    assert.equal(profitPartial.coverageStatus, "partial");
  });

  it("keeps the global ordering before the limit and the unknown-profit barrier regardless of the coverage label", async () => {
    const { service, methods, calls } = fixture({ ranked: [quantityRow] });
    await service.topProducts(callContext(), { ...MONTH, sortBy: "quantity", limit: 3 }, ["acc-1"]);
    assert.deepEqual(methods(), ["topQuantity"]);
    assert.equal(calls[0].limit, 3);
    const blocked = await fixture({ profitRanked: [profitRow], universe: withUniverse({ rows: 3, known: { ...KNOWN_UNIVERSE.known, contributionProfit: 2 } }) }).service.topProducts(
      callContext(), { ...MONTH, sortBy: "profit" }, ["acc-1"],
    );
    assert.equal(blocked.data.items, null);
  });
});

describe("McpSalesReadService notes agree with what the response returns", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  const notesOf = (result: { notes?: string[] }) => (result.notes ?? []).join(" ");
  const present = ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"];

  it("complete state: values present, the note says they were calculated and never that they are unavailable", async () => {
    const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: fullAds(30) }).service.overview(callContext(), WEEK, ["acc-1"]);
    for (const name of present) assert.ok(name in (result.data.summary as object), name);
    assert.match(notesOf(result), /Gasto com Ads e lucro após Ads calculados nesta resposta/);
    assert.doesNotMatch(notesOf(result), /não é calculado|indisponíve(l|is)/);
  });

  it("incomplete Ads coverage or a period reaching today: values absent, the note says so with the reason, and promises nothing", async () => {
    const gap = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: [] }).service.overview(callContext(), WEEK, ["acc-1"]);
    for (const name of present) assert.equal(name in (gap.data.summary as object), false, name);
    assert.match(notesOf(gap), /Gasto com Ads e lucro após Ads indisponíveis nesta resposta \(ADS_COVERAGE_INCOMPLETE\)/);
    assert.doesNotMatch(notesOf(gap), /calculados nesta resposta/);
    const today = await fixture({ daily: [row("acc-1", "2026-11-08")], universe: KNOWN_UNIVERSE }).service.overview(callContext(), { dateFrom: "2026-11-06", dateTo: "2026-11-08" }, ["acc-1"]);
    assert.match(notesOf(today), /indisponíveis nesta resposta \(ADS_NOT_CONSOLIDATED_FOR_PERIOD\)/);
  });

  it("spend present but a cost unknown: the note says exactly that", async () => {
    const universe = withUniverse({ known: { ...KNOWN_UNIVERSE.known, estimatedCmv: 1, contributionProfit: 1 } });
    const result = await fixture({ daily: TWO_DAYS, universe, ads: fullAds(30) }).service.overview(callContext(), WEEK, ["acc-1"]);
    assert.ok("adSpend" in (result.data.summary as object));
    assert.equal("netProfitAfterAds" in (result.data.summary as object), false);
    assert.match(notesOf(result), /Gasto com Ads disponível nesta resposta.*lucro após Ads indisponível porque algum componente de custo é desconhecido/);
  });

  it("restricted role: financial fields are omitted and the note neither promises nor denies them", async () => {
    const result = await fixture({ daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: fullAds(30) }).service.overview(hiddenRole("cost"), WEEK, ["acc-1"]);
    for (const name of present) assert.equal(name in (result.data.summary as object), false, name);
    assert.match(notesOf(result), /campos financeiros restritos pela função do usuário foram omitidos/);
    assert.doesNotMatch(notesOf(result), /calculados nesta resposta|indisponíveis nesta resposta/);
  });

  it("trend and rankings state their own limits, not the overview's", async () => {
    const trend = await fixture({ daily: TWO_DAYS }).service.trend(callContext(), WEEK, ["acc-1"]);
    assert.match(notesOf(trend), /não são fornecidos por dia/);
    assert.doesNotMatch(notesOf(trend), /lucro após Ads não é calculado/);
    const ranking = await fixture({ profitRanked: [], universe: KNOWN_UNIVERSE }).service.topProducts(callContext(), { sortBy: "profit" }, ["acc-1"]);
    assert.match(notesOf(ranking), /Este ranking não inclui Ads/);
  });
});

describe("McpSalesReadService matches the catalog when the spend comes without the profit", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("the real case: a complete Ads period with an unknown cost returns adSpend and no profit, exactly as the description separates them", async () => {
    const universe = withUniverse({ known: { ...KNOWN_UNIVERSE.known, estimatedCmv: 1, contributionProfit: 1 } });
    const result = await fixture({ daily: TWO_DAYS, universe, ads: fullAds(30) }).service.overview(callContext(), WEEK, ["acc-1"]);
    const summary = result.data.summary as Record<string, unknown>;
    // Behavior.
    assert.equal(summary.adSpend, 30);
    for (const name of ["netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"]) assert.equal(name in summary, false, name);
    // Catalog: the spend sentence has no cost condition, the profit sentence adds it.
    const sentences = TOOL_DESCRIPTIONS.get_sales_overview.split(/(?<=\.)\s+/);
    const spend = sentences.find((sentence) => sentence.startsWith("Gasto com Ads aparece")) ?? "";
    const profit = sentences.find((sentence) => sentence.startsWith("Lucro após Ads e margens")) ?? "";
    assert.doesNotMatch(spend, /custo/i);
    assert.match(profit, /componentes de custo/);
    // Note: the specific truth of this response.
    const notes = (result.notes ?? []).join(" ");
    assert.match(notes, /Gasto com Ads disponível nesta resposta.*lucro após Ads indisponível porque algum componente de custo é desconhecido/);
  });

  it("unavailable notes give the specific reason of this call, never a general rule that may not apply", async () => {
    const cases: Array<[string, Parameters<typeof fixture>[0], { dateFrom: string; dateTo: string }, RegExp]> = [
      ["coverage", { daily: TWO_DAYS, universe: KNOWN_UNIVERSE, ads: [] }, WEEK, /\(ADS_COVERAGE_INCOMPLETE\): falta rollup diário de Ads em alguma conta e dia do período\./],
      ["today", { daily: [row("acc-1", "2026-11-08")], universe: KNOWN_UNIVERSE }, { dateFrom: "2026-11-06", dateTo: "2026-11-08" }, /\(ADS_NOT_CONSOLIDATED_FOR_PERIOD\): o período termina depois de D-1/],
      ["no sales", { daily: [] }, WEEK, /\(NO_SALES_SNAPSHOT\): não há snapshot de vendas no período\./],
    ];
    for (const [label, options, period, expected] of cases) {
      const notes = ((await fixture(options).service.overview(callContext(), period, ["acc-1"])).notes ?? []).join(" ");
      assert.match(notes, expected, label);
      assert.doesNotMatch(notes, /só aparecem|todos os custos conhecidos/, `${label}: no general rule restated as the cause`);
    }
  });
});

describe("McpSalesReadService estimate window when the cost rows carry no computation instant", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  // Legacy-like universe: the estimates exist, but no row proves when they were computed.
  const UNDATED = withUniverse({ cmvBases: [], cmvComputedAtFrom: null, cmvComputedAtTo: null });

  it("the overview reports a null interval instead of inventing one", async () => {
    const result = await fixture({ daily: TWO_DAYS, universe: UNDATED }).service.overview(callContext(), WEEK, ["acc-1"]);
    const estimate = result.data.costEstimate as Record<string, unknown>;
    assert.deepEqual([estimate.cmvComputedAtFrom, estimate.cmvComputedAtTo, estimate.cmvBasis], [null, null, []]);
    assert.equal((result.data.summary as { contributionProfit: number }).contributionProfit, 106, "values are unaffected by the missing instant");
  });

  it("the profit ranking reports a null interval and the bases actually present, never a made-up date", async () => {
    const profitRanked: McpItemProfitRow[] = [{ marketplaceAccountId: "acc-1", externalId: "A", marketplace: "MERCADO_LIVRE", soldQty: 1, revenue: 10, contributionProfit: 4 }];
    const result = await fixture({ profitRanked, universe: UNDATED }).service.topProducts(callContext(), { sortBy: "profit" }, ["acc-1"]);
    const estimate = result.data.costEstimate as Record<string, unknown>;
    assert.deepEqual([estimate.cmvComputedAtFrom, estimate.cmvComputedAtTo, estimate.cmvBasis], [null, null, []]);
    assert.equal((result.data.items as unknown[]).length, 1);
  });
});
