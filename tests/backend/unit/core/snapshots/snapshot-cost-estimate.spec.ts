import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { SnapshotService } from "@orbmetrics/core/snapshots/snapshot.service";
import type { UpsertItemSalesCostData } from "@orbmetrics/core/snapshots/interfaces/i-snapshot.repository";
import type { ItemRegisteredCost } from "@orbmetrics/core/snapshots/item-unit-cost";

const SYNCED = new Date("2026-01-02T13:00:00.000Z");

const order = (externalId: string, overrides: Record<string, unknown> = {}) => ({
  id: externalId,
  externalId,
  status: "paid",
  dateCreated: new Date("2026-01-02T12:00:00.000Z"),
  dateClosed: new Date("2026-01-02T12:05:00.000Z"),
  totalAmount: 100,
  shippingCost: 5,
  shippingCostSyncedAt: SYNCED,
  marketplaceFeeAmount: null,
  financialSyncedAt: null,
  orderItems: [{ itemId: "MLB-1", unitPrice: 50, quantity: 2, saleFee: 4 }],
  ...overrides,
});

function harness(orders: unknown[], costs: Map<string, ItemRegisteredCost>, tax = 3) {
  const cost: UpsertItemSalesCostData[][] = [];
  const service = new SnapshotService(
    {
      upsertDailyRevenue: async () => undefined,
      replaceItemPerformanceSales: async () => undefined,
      findItemRegisteredCosts: async () => costs,
      replaceItemSalesCosts: async (_account: string, data: UpsertItemSalesCostData[]) => void cost.push(data),
      replaceDailySalesByState: async () => undefined,
    } as never,
    {} as never,
    { findByMarketplaceAccountId: async () => orders } as never,
    { findById: async () => ({ id: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE }) } as never,
    { findById: async () => ({ id: "user-1", timezone: "America/Sao_Paulo" }) } as never,
    { findActiveReturnsForAccount: async () => [] } as never,
    { markStaleForMonths: async () => undefined } as never,
    {
      incr: async () => 1, get: async () => null, setPersistent: async () => undefined, setIfAbsentRaw: async () => true,
      expireIfMatchesRaw: async () => true, deleteIfMatchesRaw: async () => true,
    } as never,
    { createTaxAmountResolver: async () => () => tax } as never,
  );
  return { service, cost };
}

const registered = (cost: number | null, variations: ItemRegisteredCost["variations"] = []) =>
  new Map<string, ItemRegisteredCost>([["MLB-1", { cost, variations }]]);

describe("ItemSalesCostSnapshot cost estimates", () => {
  it("persists the CMV estimate with its basis and computation instant, and the canonical contribution profit", async () => {
    const h = harness([order("a")], registered(20));
    const before = Date.now();
    await h.service.buildSnapshotsForAccount("account-1");
    const [row] = h.cost[0];
    assert.equal(row.revenue, 100);
    assert.equal(row.estimatedCmv, 40, "2 units x registered cost 20");
    assert.equal(row.cmvBasis, "CURRENT_REGISTERED_UNIT_COST");
    assert.ok(row.cmvComputedAt instanceof Date && row.cmvComputedAt.getTime() >= before);
    assert.deepEqual([row.marketplaceFees, row.shippingCost, row.accountTax], [8, 5, 3]);
    assert.equal(row.contributionProfit, 100 - 8 - 5 - 40 - 3);
  });

  it("resolves variation costs like the dashboard: the parent cost never stands in for a variation", async () => {
    const lines = [
      { itemId: "MLB-1", variationId: "v1", unitPrice: 10, quantity: 1, saleFee: 1 },
      { itemId: "MLB-1", variationId: "v9", unitPrice: 10, quantity: 1, saleFee: 1 },
      { itemId: "MLB-1", unitPrice: 10, quantity: 1, saleFee: 1 },
    ];
    const h = harness([order("a", { orderItems: lines })], registered(99, [{ externalVariationId: "v1", cost: 4 }]));
    await h.service.buildSnapshotsForAccount("account-1");
    const byVariation = new Map(h.cost[0].map((row) => [row.variationKey, row]));
    assert.equal(byVariation.get("v1")!.estimatedCmv, 4);
    assert.equal(byVariation.get("v9")!.estimatedCmv, null);
    assert.equal(byVariation.get("v9")!.cmvBasis, null);
    assert.equal(byVariation.get("v9")!.cmvComputedAt, null);
    assert.equal(byVariation.get("v9")!.contributionProfit, null, "unknown cost means unknown profit, not revenue minus the rest");
    assert.equal(byVariation.get("__NO_VARIATION__")!.estimatedCmv, null);
  });

  it("an item without registered cost, or not found, has no estimate", async () => {
    for (const costs of [registered(null), new Map<string, ItemRegisteredCost>()]) {
      const h = harness([order("a")], costs);
      await h.service.buildSnapshotsForAccount("account-1");
      const [row] = h.cost[0];
      assert.equal(row.estimatedCmv, null);
      assert.equal(row.contributionProfit, null);
      assert.equal(row.revenue, 100, "the other components stay available");
      assert.equal(row.marketplaceFees, 8);
    }
  });

  it("any null component (shipping not synchronized) keeps profit unknown even when the CMV is known", async () => {
    const h = harness([order("a", { shippingCostSyncedAt: null })], registered(20));
    await h.service.buildSnapshotsForAccount("account-1");
    const [row] = h.cost[0];
    assert.equal(row.shippingCost, null);
    assert.equal(row.estimatedCmv, 40);
    assert.equal(row.contributionProfit, null);
  });

  it("a proven zero is a value: zero units cost zero, zero tax stays zero", async () => {
    const h = harness([order("a", { orderItems: [{ itemId: "MLB-1", unitPrice: 10, quantity: 0, saleFee: 0 }] })], registered(20), 0);
    await h.service.buildSnapshotsForAccount("account-1");
    const [row] = h.cost[0];
    assert.equal(row.estimatedCmv, 0);
    assert.equal(row.accountTax, 0);
    assert.equal(row.contributionProfit, 0);
  });

  it("reprocessing after a cost change re-estimates with the new cost and a fresh instant (no stale estimate)", async () => {
    const costs = registered(20);
    const h = harness([order("a")], costs);
    await h.service.buildSnapshotsForAccount("account-1");
    costs.set("MLB-1", { cost: 30, variations: [] });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await h.service.buildSnapshotsForAccount("account-1");
    const [first, second] = h.cost.map((batch) => batch[0]);
    assert.deepEqual([first.estimatedCmv, second.estimatedCmv], [40, 60]);
    assert.ok(second.cmvComputedAt!.getTime() > first.cmvComputedAt!.getTime());
    assert.equal(second.contributionProfit, 100 - 8 - 5 - 60 - 3);
  });
});
