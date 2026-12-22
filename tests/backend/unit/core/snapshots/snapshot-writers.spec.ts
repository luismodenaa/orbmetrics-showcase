import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SnapshotRepository } from "@orbmetrics/core/snapshots/snapshot.repository";

interface Call {
  model: string;
  method: string;
  args: any;
  inTransaction: number;
}

/** Records the order of writes and which ones happen inside a transaction. */
function repository() {
  const calls: Call[] = [];
  let transactions = 0;
  let open = 0;
  const model = (name: string) =>
    new Proxy(
      {},
      { get: (_t, method: string) => async (args: unknown) => void calls.push({ model: name, method, args, inTransaction: open }) },
    );
  const prisma: Record<string, unknown> = {
    dailyRevenueSnapshot: model("dailyRevenueSnapshot"),
    itemPerformanceSnapshot: model("itemPerformanceSnapshot"),
    itemSalesCostSnapshot: model("itemSalesCostSnapshot"),
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      transactions += 1;
      open = transactions;
      try {
        return await work(prisma);
      } finally {
        open = 0;
      }
    },
  };
  return { calls, repository: new SnapshotRepository(prisma as never, {} as never) };
}

const date = new Date("2026-01-02T00:00:00.000Z");
const stamp = new Date("2026-01-03T10:00:00.000Z");
const daily = {
  marketplaceAccountId: "a1",
  userId: "u1",
  marketplace: "MERCADO_LIVRE" as never,
  date,
  revenue: 10,
  orders: 1,
  totalUnits: 1,
  avgTicket: 10,
  cancelledOrders: 0,
  returnedOrders: 0,
  returnedRevenue: 0,
};
const item = {
  marketplaceAccountId: "a1",
  userId: "u1",
  externalId: "MLB1",
  marketplace: "MERCADO_LIVRE" as never,
  date,
  revenue: 10,
  soldQty: 1,
  ordersCount: 1,
  visits: 0,
};

describe("snapshot writers", () => {
  it("cost snapshot rows are replaced wholesale, so a writer unaware of the estimate columns cannot leave a stale one", async () => {
    const { calls, repository: repo } = repository();
    await repo.replaceItemSalesCosts("a1", [
      {
        marketplaceAccountId: "a1", userId: "u1", externalId: "MLB1", marketplace: "MERCADO_LIVRE" as never,
        variationKey: "__NO_VARIATION__", date, revenue: 10, soldQty: 1,
        estimatedCmv: 4, cmvBasis: "CURRENT_REGISTERED_UNIT_COST", cmvComputedAt: stamp, contributionProfit: 5,
      },
    ]);
    const tx = calls.filter((call) => call.model === "itemSalesCostSnapshot");
    assert.deepEqual(tx.map((call) => call.method), ["deleteMany", "createMany"]);
    assert.equal(tx[0].inTransaction, tx[1].inTransaction);
    assert.ok(tx[0].inTransaction > 0);
    assert.deepEqual(tx[1].args.data[0].estimatedCmv, 4);
    assert.equal(tx[1].args.data[0].cmvBasis, "CURRENT_REGISTERED_UNIT_COST");
  });

  it("item rebuild zeroes the previous sales and rewrites the new ones in the SAME transaction", async () => {
    const { calls, repository: repo } = repository();
    await repo.replaceItemPerformanceSales("a1", [item, { ...item, externalId: "MLB2" }]);
    const reset = calls[0];
    assert.equal(reset.method, "updateMany");
    assert.deepEqual(reset.args.data, { revenue: 0, soldQty: 0 });
    assert.ok(reset.inTransaction > 0);
    const upserts = calls.filter((call) => call.method === "upsert");
    assert.equal(upserts.length, 2);
    assert.ok(upserts.every((call) => call.inTransaction === reset.inTransaction), "reset and rewrite share one transaction");
  });

  it("an item rebuild without any sale still zeroes every previous sale", async () => {
    const { calls, repository: repo } = repository();
    await repo.replaceItemPerformanceSales("a1", []);
    assert.deepEqual(calls[0].args.data, { revenue: 0, soldQty: 0 });
  });
});
