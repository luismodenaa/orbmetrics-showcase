import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { McpSalesSnapshotRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-sales-snapshot.repository";
import { McpSalesReadService } from "@orbmetrics/core/customer-mcp/services/mcp-sales-read.service";

interface SnapshotRow {
  userId: string;
  marketplaceAccountId: string;
  externalId: string;
  marketplace: string;
  date: Date;
  revenue: number;
  soldQty: number;
  updatedAt: Date;
}

type GroupArgs = {
  by: string[];
  where: { userId: string; marketplaceAccountId: { in: string[] }; date: { gte: Date; lte: Date } };
  _sum?: { soldQty: true };
  _max?: Record<string, true>;
  having?: { soldQty: { _sum: { gt: number } } };
  orderBy?: Array<Record<string, unknown>>;
  take?: number;
};

/** Executes groupBy/findMany semantics (filter, group, sum, having, order, take) over in-memory rows. */
function database(rows: SnapshotRow[]) {
  const calls: Array<{ method: string; args: unknown }> = [];
  const filter = (where: GroupArgs["where"]) =>
    rows.filter(
      (item) =>
        item.userId === where.userId &&
        where.marketplaceAccountId.in.includes(item.marketplaceAccountId) &&
        item.date >= where.date.gte &&
        item.date <= where.date.lte,
    );
  const prisma = {
    itemPerformanceSnapshot: {
      groupBy: async (args: GroupArgs) => {
        calls.push({ method: "groupBy", args });
        const groups = new Map<string, SnapshotRow[]>();
        for (const item of filter(args.where)) {
          const key = args.by.map((field) => String(item[field as keyof SnapshotRow])).join("|");
          groups.set(key, [...(groups.get(key) ?? []), item]);
        }
        let result = [...groups.values()].map((members) => ({
          marketplaceAccountId: members[0].marketplaceAccountId,
          externalId: members[0].externalId,
          marketplace: members[0].marketplace,
          _sum: { soldQty: members.reduce((total, item) => total + item.soldQty, 0) },
          _max: {
            date: new Date(Math.max(...members.map((item) => item.date.getTime()))),
            updatedAt: new Date(Math.max(...members.map((item) => item.updatedAt.getTime()))),
          },
        }));
        if (args.having) {
          result = result.filter((group) => group._sum.soldQty > args.having!.soldQty._sum.gt);
        }
        if (args.orderBy) {
          result.sort((left, right) => {
            for (const order of args.orderBy!) {
              if ("_sum" in order) {
                const delta = right._sum.soldQty - left._sum.soldQty;
                if (delta !== 0) return delta;
              } else {
                const [field, direction] = Object.entries(order)[0] as [keyof typeof left, string];
                const compare = String(left[field]).localeCompare(String(right[field]));
                if (compare !== 0) return direction === "asc" ? compare : -compare;
              }
            }
            return 0;
          });
        }
        return args.take ? result.slice(0, args.take) : result;
      },
    },
    dailyRevenueSnapshot: {
      findMany: async (args: unknown) => {
        calls.push({ method: "dailyFindMany", args });
        return [];
      },
    },
    item: {
      findMany: async (args: unknown) => {
        calls.push({ method: "itemFindMany", args });
        return [];
      },
    },
  };
  return { repository: new McpSalesSnapshotRepository(prisma as never), calls };
}

const D = (day: string) => new Date(`${day}T00:00:00.000Z`);
const snap = (account: string, externalId: string, day: string, soldQty: number, revenue: number): SnapshotRow => ({
  userId: "owner-1",
  marketplaceAccountId: account,
  externalId,
  marketplace: "MERCADO_LIVRE",
  date: D(day),
  revenue,
  soldQty,
  updatedAt: new Date(`${day}T20:00:00.000Z`),
});
const scope = { ownerId: "owner-1", accountIds: ["acc-1", "acc-2"], dateFrom: D("2026-11-01"), dateTo: D("2026-11-07") };

describe("McpSalesSnapshotRepository", () => {
  it("regression: a product outside the top 100 by revenue wins the global quantity ranking", async () => {
    // 120 expensive items with few units, and one cheap item (rank 121 by revenue) with the most units.
    const rows = Array.from({ length: 120 }, (_, index) => snap("acc-1", `P${index}`, "2026-11-02", 1, 1_000 - index));
    rows.push(snap("acc-1", "ZZ-CHEAP-BULK", "2026-11-02", 400, 1), snap("acc-1", "ZZ-CHEAP-BULK", "2026-11-03", 100, 1));
    const { repository } = database(rows);
    const top = await repository.topItemsByQuantity(scope, 3);
    assert.equal(top[0].externalId, "ZZ-CHEAP-BULK");
    assert.equal(top[0].soldQty, 500, "quantities are summed across days before ordering");
    assert.equal(top.length, 3);
    // A window of the 100 highest-revenue items (the previous behavior) could never contain it.
    const revenueRank = [...rows].sort((a, b) => b.revenue - a.revenue).slice(0, 100).map((item) => item.externalId);
    assert.ok(!revenueRank.includes("ZZ-CHEAP-BULK"));
  });

  it("orders, filters and limits in the database with a deterministic tie-break", async () => {
    const rows = [
      snap("acc-1", "B", "2026-11-02", 10, 1),
      snap("acc-1", "A", "2026-11-02", 10, 1),
      snap("acc-2", "A", "2026-11-02", 10, 1),
      snap("acc-1", "ZERO", "2026-11-02", 0, 99),
      snap("acc-3", "OTHER-ACCOUNT", "2026-11-02", 999, 1),
      { ...snap("acc-1", "OTHER-TENANT", "2026-11-02", 999, 1), userId: "owner-2" },
      snap("acc-1", "OUT-OF-PERIOD", "2026-10-01", 999, 1),
    ];
    const { repository, calls } = database(rows);
    const top = await repository.topItemsByQuantity(scope, 10);
    assert.deepEqual(top.map((item) => `${item.marketplaceAccountId}:${item.externalId}`), ["acc-1:A", "acc-2:A", "acc-1:B"]);
    const args = calls[0].args as GroupArgs;
    assert.deepEqual(args.by, ["marketplaceAccountId", "externalId", "marketplace"]);
    assert.equal(args.take, 10);
    assert.deepEqual(args.having, { soldQty: { _sum: { gt: 0 } } });
    assert.deepEqual(args.orderBy?.[0], { _sum: { soldQty: "desc" } });
    assert.equal(args.where.userId, "owner-1");
    assert.deepEqual(args.where.marketplaceAccountId, { in: ["acc-1", "acc-2"] });
  });

  it("reports item snapshot coverage from existing rows only", async () => {
    const { repository } = database([snap("acc-1", "A", "2026-11-02", 1, 1), snap("acc-1", "B", "2026-11-05", 1, 1)]);
    const coverage = await repository.itemSnapshotCoverage(scope);
    assert.equal(coverage.accountsWithData, 1);
    assert.equal(coverage.dataThrough?.toISOString(), "2026-11-05T00:00:00.000Z");
    assert.equal(coverage.updatedAt?.toISOString(), "2026-11-05T20:00:00.000Z");
    const none = await database([]).repository.itemSnapshotCoverage(scope);
    assert.deepEqual(none, { accountsWithData: 0, dataThrough: null, updatedAt: null });
  });

  it("reads daily rows with a narrow, tenant- and account-scoped projection: revenue columns, never Ads or cost columns", async () => {
    const { repository, calls } = database([]);
    assert.deepEqual(await repository.findDailyRows(scope), []);
    const args = calls[0].args as { where: Record<string, unknown>; select: Record<string, boolean>; take: number };
    assert.equal(args.where.userId, "owner-1");
    assert.deepEqual(args.where.marketplaceAccountId, { in: ["acc-1", "acc-2"] });
    // Previously (counts only): cancelledOrders, date, marketplaceAccountId, orders, returnedOrders, totalUnits, updatedAt.
    assert.deepEqual(Object.keys(args.select).sort(), [
      "cancelledOrders", "date", "marketplaceAccountId", "orders",
      "returnedOrders", "returnedRevenue", "revenue", "totalUnits", "updatedAt",
    ]);
    for (const forbidden of ["adSpend", "grossProfit", "profitMargin", "avgTicket", "visits"]) {
      assert.equal(forbidden in args.select, false, forbidden);
    }
    assert.equal(args.take, 1_800);
  });

  it("looks up item identification by tenant and exact account/external id pairs, skipping empty input", async () => {
    const { repository, calls } = database([]);
    assert.deepEqual(await repository.findItemIdentities("owner-1", []), []);
    assert.equal(calls.length, 0);
    await repository.findItemIdentities("owner-1", [{ marketplaceAccountId: "acc-1", externalId: "A" }]);
    const args = calls[0].args as { where: { userId: string; OR: unknown[] }; select: Record<string, boolean> };
    assert.equal(args.where.userId, "owner-1");
    assert.deepEqual(args.where.OR, [{ marketplaceAccountId: "acc-1", externalId: "A" }]);
    assert.deepEqual(Object.keys(args.select).sort(), ["externalId", "marketplaceAccountId", "sku", "title"]);
  });
});

interface RevenueRow extends SnapshotRow {}

function revenueDatabase(rows: RevenueRow[]) {
  const calls: Array<{ method: string; args: any }> = [];
  const prisma = {
    itemPerformanceSnapshot: {
      groupBy: async (args: any) => {
        calls.push({ method: "groupBy", args });
        const filtered = rows.filter(
          (row) =>
            row.userId === args.where.userId &&
            args.where.marketplaceAccountId.in.includes(row.marketplaceAccountId) &&
            row.date >= args.where.date.gte &&
            row.date <= args.where.date.lte,
        );
        const groups = new Map<string, RevenueRow[]>();
        for (const row of filtered) {
          const key = `${row.marketplaceAccountId}|${row.externalId}|${row.marketplace}`;
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()]
          .map((members) => ({
            marketplaceAccountId: members[0].marketplaceAccountId,
            externalId: members[0].externalId,
            marketplace: members[0].marketplace,
            _sum: {
              revenue: members.reduce((total, item) => total + item.revenue, 0),
              soldQty: members.reduce((total, item) => total + item.soldQty, 0),
            },
          }))
          .filter((group) => group._sum.revenue > args.having.revenue._sum.gt)
          .sort((left, right) => right._sum.revenue - left._sum.revenue || left.externalId.localeCompare(right.externalId))
          .slice(0, args.take);
      },
    },
  };
  return { calls, repository: new McpSalesSnapshotRepository(prisma as never) };
}

const STAMP = new Date("2026-11-02T00:00:00.000Z");
const revenueRow = (externalId: string, revenue: number, overrides: Partial<RevenueRow> = {}): RevenueRow => ({
  ...snap("acc-1", externalId, "2026-11-03", 1, revenue),
  ...overrides,
});

describe("McpSalesSnapshotRepository revenue ranking", () => {
  it("ranks revenue globally in the database: sums per product and orders before the limit", async () => {
    const rows = Array.from({ length: 50 }, (_, index) => revenueRow(`P${index}`, 10 + index));
    rows.push(revenueRow("SPLIT", 400), { ...revenueRow("SPLIT", 300), date: D("2026-11-04") });
    const { repository, calls } = revenueDatabase(rows);
    const top = await repository.topItemsByRevenue(scope, 2);
    assert.deepEqual(top.map((item) => [item.externalId, item.revenue]), [["SPLIT", 700], ["P49", 59]]);
    const args = calls[0].args;
    assert.equal(args.take, 2);
    assert.deepEqual(args.orderBy[0], { _sum: { revenue: "desc" } });
    assert.deepEqual(args.having, { revenue: { _sum: { gt: 0 } } });
    assert.equal(args.where.userId, "owner-1");
    assert.deepEqual(args.where.marketplaceAccountId, { in: ["acc-1", "acc-2"] });
  });

  it("scopes the ranking by tenant, account and period", async () => {
    const { repository } = revenueDatabase([
      revenueRow("MINE", 10),
      { ...revenueRow("OTHER-TENANT", 999), userId: "owner-2" },
      revenueRow("OTHER-ACCOUNT", 999, { marketplaceAccountId: "acc-9" }),
      revenueRow("OUT-OF-PERIOD", 999, { date: D("2026-10-01") }),
    ]);
    assert.deepEqual((await repository.topItemsByRevenue(scope, 10)).map((item) => item.externalId), ["MINE"]);
  });
});

interface CostRow {
  userId: string;
  marketplaceAccountId: string;
  externalId: string;
  marketplace: string;
  date: Date;
  revenue: number;
  soldQty: number;
  marketplaceFees: number | null;
  shippingCost: number | null;
  accountTax: number | null;
  estimatedCmv: number | null;
  contributionProfit: number | null;
  cmvBasis: string | null;
  cmvComputedAt: Date | null;
  updatedAt: Date;
}
function costMatches(row: CostRow, where: any): boolean {
  if (where.userId !== undefined && row.userId !== where.userId) return false;
  if (where.marketplaceAccountId?.in && !where.marketplaceAccountId.in.includes(row.marketplaceAccountId)) return false;
  if (where.date && (row.date < where.date.gte || row.date > where.date.lte)) return false;
  if (where.NOT && row.revenue === where.NOT.revenue && row.soldQty === where.NOT.soldQty) return false;
  if (where.cmvBasis?.not === null && row.cmvBasis === null) return false;
  return true;
}
const sumOf = (rows: CostRow[], field: keyof CostRow) => rows.reduce((total, row) => total + ((row[field] as number | null) ?? 0), 0);
const countOf = (rows: CostRow[], field: keyof CostRow) => rows.filter((row) => row[field] !== null).length;

function costDatabase(rows: CostRow[]) {
  const calls: Array<{ method: string; args: any }> = [];
  const prisma = {
    itemSalesCostSnapshot: {
      aggregate: async (args: any) => {
        calls.push({ method: "aggregate", args });
        const found = rows.filter((row) => costMatches(row, args.where));
        const dates = found.map((row) => row.date.getTime());
        const computed = found.flatMap((row) => (row.cmvComputedAt ? [row.cmvComputedAt.getTime()] : []));
        return {
          _count: {
            _all: found.length, marketplaceFees: countOf(found, "marketplaceFees"), shippingCost: countOf(found, "shippingCost"),
            accountTax: countOf(found, "accountTax"), estimatedCmv: countOf(found, "estimatedCmv"), contributionProfit: countOf(found, "contributionProfit"),
            cmvBasis: countOf(found, "cmvBasis"), cmvComputedAt: countOf(found, "cmvComputedAt"),
          },
          _sum: {
            revenue: sumOf(found, "revenue"), marketplaceFees: sumOf(found, "marketplaceFees"), shippingCost: sumOf(found, "shippingCost"),
            accountTax: sumOf(found, "accountTax"), estimatedCmv: sumOf(found, "estimatedCmv"), contributionProfit: sumOf(found, "contributionProfit"),
          },
          _min: { cmvComputedAt: computed.length ? new Date(Math.min(...computed)) : null },
          _max: {
            cmvComputedAt: computed.length ? new Date(Math.max(...computed)) : null,
            date: dates.length ? new Date(Math.max(...dates)) : null,
            updatedAt: found.length ? new Date(Math.max(...found.map((row) => row.updatedAt.getTime()))) : null,
          },
        };
      },
      groupBy: async (args: any) => {
        calls.push({ method: "groupBy", args });
        const found = rows.filter((row) => costMatches(row, args.where));
        if (args.by.length === 1) {
          return [...new Set(found.map((row) => row[args.by[0] as keyof CostRow] as string | null))].map((value) => ({ [args.by[0]]: value }));
        }
        const groups = new Map<string, CostRow[]>();
        for (const row of found) {
          const key = `${row.marketplaceAccountId}|${row.externalId}|${row.marketplace}`;
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()]
          .map((members) => ({
            marketplaceAccountId: members[0].marketplaceAccountId, externalId: members[0].externalId, marketplace: members[0].marketplace,
            _sum: { contributionProfit: sumOf(members, "contributionProfit"), revenue: sumOf(members, "revenue"), soldQty: sumOf(members, "soldQty") },
          }))
          .sort((left, right) => right._sum.contributionProfit - left._sum.contributionProfit || left.externalId.localeCompare(right.externalId))
          .slice(0, args.take);
      },
    },
  };
  return { calls, repository: new McpSalesSnapshotRepository(prisma as never) };
}

const COMPUTED = new Date("2026-11-04T09:00:00.000Z");
const costRow = (externalId: string, revenue: number, profit: number | null, overrides: Partial<CostRow> = {}): CostRow => ({
  userId: "owner-1", marketplaceAccountId: "acc-1", externalId, marketplace: "MERCADO_LIVRE", date: D("2026-11-03"),
  revenue, soldQty: 1, marketplaceFees: 1, shippingCost: 1, accountTax: 1, estimatedCmv: profit === null ? null : 1,
  contributionProfit: profit, cmvBasis: profit === null ? null : "CURRENT_REGISTERED_UNIT_COST", cmvComputedAt: profit === null ? null : COMPUTED,
  updatedAt: new Date("2026-11-04T10:00:00.000Z"), ...overrides,
});

describe("McpSalesSnapshotRepository cost estimates", () => {
  it("judges the whole scope: rows, non-null counts per component, basis and the computation window", async () => {
    const { repository, calls } = costDatabase([
      costRow("A", 100, 50),
      costRow("B", 20, null, { shippingCost: null }),
      costRow("C", 10, 5),
      costRow("D", 0, null, { soldQty: 0, estimatedCmv: null, marketplaceFees: null }),
      { ...costRow("E", 9, 9), userId: "owner-2" },
      costRow("F", 9, 9, { marketplaceAccountId: "acc-9" }),
    ]);
    const universe = await repository.costUniverse(scope);
    assert.equal(universe.rows, 3, "the nothing-sold row, other tenants and other accounts are not in the universe");
    assert.deepEqual(universe.known, { fees: 3, shipping: 2, accountTax: 3, estimatedCmv: 2, contributionProfit: 2 });
    assert.deepEqual(universe.cmvBases, ["CURRENT_REGISTERED_UNIT_COST"]);
    assert.equal(universe.cmvComputedAtFrom?.toISOString(), COMPUTED.toISOString());
    assert.equal(universe.accountsWithData, 1);
    assert.equal(universe.sums.revenue, 130);
    assert.ok(calls.every((call) => call.args.where.userId === "owner-1"));
    assert.deepEqual(calls[0].args.where.NOT, { revenue: 0, soldQty: 0 });
  });

  it("regression: the global profit top is by summed contribution profit, not by a window of the highest revenue", async () => {
    const rows = Array.from({ length: 120 }, (_, index) => costRow(`REV${index}`, 1_000 - index, 1 + (index % 3)));
    rows.push(costRow("LEAN", 40, 38), costRow("LEAN", 10, 9, { date: D("2026-11-04") }));
    const { repository, calls } = costDatabase(rows);
    const top = await repository.topItemsByProfit(scope, 2);
    assert.equal(top[0].externalId, "LEAN");
    assert.deepEqual([top[0].contributionProfit, top[0].revenue, top[0].soldQty], [47, 50, 2], "variation-days of one product are summed before ordering");
    const revenueWindow = [...rows].sort((a, b) => b.revenue - a.revenue).slice(0, 100).map((row) => row.externalId);
    assert.ok(!revenueWindow.includes("LEAN"), "a 100-by-revenue window could never contain it");
    const args = calls[0].args;
    assert.equal(args.take, 2);
    assert.deepEqual(args.orderBy[0], { _sum: { contributionProfit: "desc" } });
    assert.equal("having" in args, false, "negative profits stay rankable");
  });

  it("regression: an unknown-profit row outside the top K blocks the profit ranking end to end", async () => {
    const rows = [costRow("TOP", 500, 400), costRow("MID", 300, 100), costRow("TAIL", 5, null)];
    const { repository } = costDatabase(rows);
    const build = (db: ReturnType<typeof costDatabase>) =>
      new McpSalesReadService(
        {
          costUniverse: db.repository.costUniverse.bind(db.repository),
          topItemsByProfit: db.repository.topItemsByProfit.bind(db.repository),
          findItemIdentities: async () => [],
        } as never,
        { getDailyAccountRollupsByUserId: async () => { throw new Error("a ranking never queries Ads"); } } as never,
      );
    const context = { ownerId: "owner-1", timezone: "America/Sao_Paulo", isOwner: true, permissions: null } as never;
    const args = { sortBy: "profit" as const, dateFrom: "2026-11-01", dateTo: "2026-11-07", limit: 2 };
    const blocked = await build({ repository, calls: [] }).topProducts(context, args, ["acc-1", "acc-2"]);
    assert.equal(blocked.data.items, null);
    assert.deepEqual(blocked.data.unavailable, { sortBy: "profit", reason: "PROFIT_COMPONENTS_INCOMPLETE", detail: { rowsWithUnknownProfit: 1, rows: 3 } });
    const known = costDatabase([costRow("TOP", 500, 400), costRow("MID", 300, 100)]);
    const ok = await build(known).topProducts(context, args, ["acc-1", "acc-2"]);
    assert.deepEqual((ok.data.items as Array<{ externalId: string }>).map((item) => item.externalId), ["TOP", "MID"]);
    assert.equal(ok.currency, "BRL");
  });
});

describe("McpSalesSnapshotRepository.costEstimateWindow", () => {
  it("describes the estimates of the effective scope: counts, bases and the real apuration interval, legacy rows included as unknown", async () => {
    const early = new Date("2026-11-02T09:00:00.000Z");
    const late = new Date("2026-11-05T09:00:00.000Z");
    const { repository, calls } = costDatabase([
      costRow("A", 100, 50, { cmvComputedAt: early }),
      costRow("B", 100, 50, { cmvComputedAt: late }),
      costRow("LEGACY", 100, null, { estimatedCmv: null, cmvBasis: null, cmvComputedAt: null }),
      costRow("ZERO", 50, 9, { estimatedCmv: 0 }),
      costRow("NOTHING-SOLD", 0, null, { soldQty: 0, estimatedCmv: null, cmvBasis: null, cmvComputedAt: null }),
      { ...costRow("OTHER-TENANT", 99, 9), userId: "owner-2" },
      costRow("OTHER-ACCOUNT", 99, 9, { marketplaceAccountId: "acc-9" }),
    ]);
    const window = await repository.costEstimateWindow(scope);
    assert.deepEqual(
      { rows: window.rows, withEstimate: window.withEstimate, withBasis: window.withBasis, withComputedAt: window.withComputedAt, bases: window.bases },
      { rows: 4, withEstimate: 3, withBasis: 3, withComputedAt: 3, bases: ["CURRENT_REGISTERED_UNIT_COST"] },
    );
    assert.equal(window.computedAtFrom?.toISOString(), early.toISOString());
    assert.equal(window.computedAtTo?.toISOString(), late.toISOString());
    assert.equal(calls.length, 2, "an aggregate and the distinct bases, in batch");
    assert.ok(calls.every((call) => call.args.where.userId === "owner-1"));
    assert.deepEqual(calls[0].args.where.NOT, { revenue: 0, soldQty: 0 });
  });

  it("is empty and unknown when the scope has no cost snapshot", async () => {
    const window = await costDatabase([]).repository.costEstimateWindow(scope);
    assert.deepEqual([window.rows, window.bases, window.computedAtFrom, window.computedAtTo], [0, [], null, null]);
  });
});

describe("McpSalesSnapshotRepository.costUniverse on an empty scope", () => {
  it("turns the database's null aggregates into an empty universe without inventing sums, dates or accounts", async () => {
    // A SQL SUM over no rows is NULL, and so are MIN/MAX.
    const prisma = {
      itemSalesCostSnapshot: {
        aggregate: async () => ({
          _count: { _all: 0, marketplaceFees: 0, shippingCost: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 },
          _sum: { revenue: null, marketplaceFees: null, shippingCost: null, accountTax: null, estimatedCmv: null, contributionProfit: null },
          _min: { cmvComputedAt: null },
          _max: { cmvComputedAt: null, date: null, updatedAt: null },
        }),
        groupBy: async () => [],
      },
    };
    const universe = await new McpSalesSnapshotRepository(prisma as never).costUniverse(scope);
    assert.equal(universe.rows, 0);
    assert.deepEqual(universe.sums, { revenue: 0, fees: 0, shipping: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 });
    assert.deepEqual(universe.known, { fees: 0, shipping: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 });
    assert.deepEqual([universe.cmvBases, universe.cmvComputedAtFrom, universe.cmvComputedAtTo, universe.dataThrough, universe.updatedAt, universe.accountsWithData], [[], null, null, null, null, 0]);
  });
});
