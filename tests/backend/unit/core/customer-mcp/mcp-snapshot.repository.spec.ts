import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { McpSnapshotRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-snapshot.repository";
import { SnapshotRepository } from "@orbmetrics/core/snapshots/snapshot.repository";

const D = (day: string) => new Date(`${day}T00:00:00.000Z`);
const filters = { dateFrom: D("2026-11-01"), dateTo: D("2026-11-07"), accountIds: ["acc-1"] };

interface CostRow {
  marketplaceAccountId: string;
  externalId: string;
  marketplace: string;
  variationKey: string;
  date: Date;
  revenue: number;
  soldQty: number;
  estimatedCmv: number | null;
}
const row = (externalId: string, day: string, soldQty: number, estimatedCmv: number | null, revenue = soldQty * 10): CostRow => ({
  marketplaceAccountId: "acc-1", externalId, marketplace: "MERCADO_LIVRE", variationKey: "__NO_VARIATION__", date: D(day), revenue, soldQty, estimatedCmv,
});

function prismaDouble(rows: CostRow[], itemCost: number | null = 999) {
  const calls: Array<{ model: string; args: any }> = [];
  const prisma = {
    itemSalesCostSnapshot: {
      findMany: async (args: any) => {
        calls.push({ model: "itemSalesCostSnapshot", args });
        return rows.filter((item) => item.soldQty > args.where.soldQty.gt);
      },
    },
    item: {
      findMany: async (args: any) => {
        calls.push({ model: "item", args });
        return rows.map((item) => ({ marketplaceAccountId: item.marketplaceAccountId, externalId: item.externalId, marketplace: item.marketplace, cost: itemCost, variations: [] }));
      },
    },
  };
  return { calls, prisma };
}

describe("McpSnapshotRepository (cost provider for the Ads Query Objects)", () => {
  it("is the SnapshotRepository the queries inject, but reads the persisted CMV estimate", async () => {
    const { prisma, calls } = prismaDouble([row("A", "2026-11-02", 2, 14), row("A", "2026-11-03", 3, 21)]);
    const repository = new McpSnapshotRepository(prisma as never, {} as never);
    assert.ok(repository instanceof SnapshotRepository);
    const aggregates = await repository.getItemCostAggregates("owner-1", filters);
    const aggregate = aggregates.get("A:MERCADO_LIVRE:acc-1")!;
    assert.deepEqual([aggregate.cmv, aggregate.soldQty, aggregate.revenue, aggregate.hasAllCostData], [35, 5, 50, true]);
    assert.equal(aggregate.weightedUnitCost, 7);
    assert.equal(aggregate.date, null);
    assert.equal(calls.some((call) => call.model === "item"), false, "the current Item cost is never read");
    assert.equal(calls[0].args.where.userId, "owner-1");
    assert.deepEqual(calls[0].args.where.marketplaceAccountId, { in: ["acc-1"] });
  });

  it("the dashboard base class still resolves CMV from the current Item cost (legacy behavior preserved)", async () => {
    const { prisma, calls } = prismaDouble([row("A", "2026-11-02", 2, 14)], 999);
    const legacy = new SnapshotRepository(prisma as never, {} as never);
    const aggregate = (await legacy.getItemCostAggregates("owner-1", filters)).get("A:MERCADO_LIVRE:acc-1")!;
    assert.equal(aggregate.cmv, 1998, "2 units x the current Item cost of 999, not the persisted 14");
    assert.equal(calls.some((call) => call.model === "item"), true);
    const mcp = new McpSnapshotRepository(prismaDouble([row("A", "2026-11-02", 2, 14)], 999).prisma as never, {} as never);
    assert.equal((await mcp.getItemCostAggregates("owner-1", filters)).get("A:MERCADO_LIVRE:acc-1")!.cmv, 14);
  });

  it("a missing estimate is missing cost, never zero: the aggregate loses its complete-cost flag and unit cost", async () => {
    const { prisma } = prismaDouble([row("A", "2026-11-02", 2, 14), row("A", "2026-11-03", 3, null), row("B", "2026-11-02", 1, null)]);
    const aggregates = await new McpSnapshotRepository(prisma as never, {} as never).getItemCostAggregates("owner-1", filters);
    const a = aggregates.get("A:MERCADO_LIVRE:acc-1")!;
    assert.deepEqual([a.cmv, a.missingSoldQty, a.missingRevenue, a.hasAllCostData, a.weightedUnitCost], [14, 3, 30, false, null]);
    const b = aggregates.get("B:MERCADO_LIVRE:acc-1")!;
    assert.deepEqual([b.cmv, b.missingSoldQty, b.hasAllCostData], [0, 1, false]);
  });

  it("an explicit zero estimate is a proven zero cost and keeps the cost complete", async () => {
    const { prisma } = prismaDouble([row("FREE", "2026-11-02", 4, 0)]);
    const free = (await new McpSnapshotRepository(prisma as never, {} as never).getItemCostAggregates("owner-1", filters)).get("FREE:MERCADO_LIVRE:acc-1")!;
    assert.deepEqual([free.cmv, free.hasAllCostData, free.weightedUnitCost], [0, true, 0]);
  });

  it("daily aggregates are keyed per day, ignore rows where nothing was sold and carry the day", async () => {
    const { prisma, calls } = prismaDouble([row("A", "2026-11-02", 2, 14), row("A", "2026-11-03", 3, 21), row("A", "2026-11-04", 0, 0)]);
    const daily = await new McpSnapshotRepository(prisma as never, {} as never).getDailyItemCostAggregates("owner-1", filters);
    assert.deepEqual([...daily.keys()].sort(), [
      "A:MERCADO_LIVRE:acc-1:2026-11-02T00:00:00.000Z",
      "A:MERCADO_LIVRE:acc-1:2026-11-03T00:00:00.000Z",
    ]);
    assert.equal(daily.get("A:MERCADO_LIVRE:acc-1:2026-11-03T00:00:00.000Z")!.cmv, 21);
    assert.equal(daily.get("A:MERCADO_LIVRE:acc-1:2026-11-03T00:00:00.000Z")!.date?.toISOString(), "2026-11-03T00:00:00.000Z");
    assert.deepEqual(calls[0].args.where.soldQty, { gt: 0 });
    assert.deepEqual(await new McpSnapshotRepository(prismaDouble([]).prisma as never, {} as never).getItemCostAggregates("owner-1", filters), new Map());
  });

  it("keeps the Ads Query Objects on the persisted-cost paths: no other snapshot cost read exists", () => {
    const root = join(__dirname, "../../../../../core/src/ads-analytics/queries");
    for (const file of ["ads-campaigns.query.ts", "ads-campaign-detail.query.ts", "ads-items.query.ts"]) {
      const source = readFileSync(join(root, file), "utf8");
      const used = new Set([...source.matchAll(/snapshotRepository\.(\w+)/g)].map((match) => match[1]));
      for (const method of used) {
        assert.ok(["getDailyItemCostAggregates", "getItemCostAggregates"].includes(method), `${file} reads ${method}`);
      }
    }
    const module = readFileSync(join(__dirname, "../../../../../core/src/customer-mcp/customer-mcp-tools.module.ts"), "utf8");
    assert.match(module, /provide: SnapshotRepository, useExisting: McpSnapshotRepository/);
  });
});
