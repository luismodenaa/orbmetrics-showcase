import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_VARIATION_SNAPSHOT_KEY } from "@orbmetrics/core/snapshots/interfaces/i-snapshot.repository";
import { resolveRegisteredUnitCost } from "@orbmetrics/core/snapshots/item-unit-cost";
import {
  contributionProfit,
  contributionProfitOrNull,
  marginPercent,
  profitAfterAds,
} from "@orbmetrics/core/dashboard-analytics/profit.formulas";

describe("registered unit cost resolution", () => {
  const withVariations = { cost: 99, variations: [{ externalVariationId: "v1", cost: 7 }, { externalVariationId: "v2", cost: null }] };
  it("uses the item cost only for items without variations", () => {
    assert.equal(resolveRegisteredUnitCost({ cost: 12.5, variations: [] }, NO_VARIATION_SNAPSHOT_KEY), 12.5);
    assert.equal(resolveRegisteredUnitCost({ cost: null, variations: [] }, NO_VARIATION_SNAPSHOT_KEY), null);
  });
  it("needs the matching variation cost when variations exist; the parent cost never stands in", () => {
    assert.equal(resolveRegisteredUnitCost(withVariations, "v1"), 7);
    assert.equal(resolveRegisteredUnitCost(withVariations, "v2"), null);
    assert.equal(resolveRegisteredUnitCost(withVariations, "unknown"), null);
    assert.equal(resolveRegisteredUnitCost(withVariations, NO_VARIATION_SNAPSHOT_KEY), null);
  });
  it("an unknown item has no cost, never zero", () => {
    assert.equal(resolveRegisteredUnitCost(undefined, "v1"), null);
    assert.equal(resolveRegisteredUnitCost(undefined, NO_VARIATION_SNAPSHOT_KEY), null);
  });
});

describe("canonical profit formulas", () => {
  it("keeps the dashboard arithmetic and operand order", () => {
    assert.equal(contributionProfit(100, 10, 5, 30, 2), 53);
    assert.equal(profitAfterAds(100, 10, 5, 30, 8, 2), 45);
    assert.equal(profitAfterAds(100, 10, 5, 30, 8, 2), contributionProfit(100, 10, 5, 30, 2) - 8);
    assert.equal(marginPercent(53, 100), 53);
    assert.equal(marginPercent(53, 0), 0, "dashboard convention: no revenue means 0%");
    const awkward = [0.1, 0.2, 0.3, 0.7, 0.9] as const;
    assert.equal(contributionProfit(...awkward), 0.1 - 0.2 - 0.3 - 0.7 - 0.9, "left-to-right subtraction, floating-point identical");
  });
  it("any unknown component makes the profit unknown, never a number computed from zero", () => {
    assert.equal(contributionProfitOrNull(100, 10, 5, 30, 2), 53);
    for (const [fees, shipping, cmv, tax] of [[null, 5, 30, 2], [10, null, 30, 2], [10, 5, null, 2], [10, 5, 30, null]] as const) {
      assert.equal(contributionProfitOrNull(100, fees, shipping, cmv, tax), null);
    }
    assert.equal(contributionProfitOrNull(100, 0, 0, 0, 0), 100, "a proven zero is a value");
  });
});
