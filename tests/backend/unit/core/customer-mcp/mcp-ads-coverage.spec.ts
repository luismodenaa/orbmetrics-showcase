import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adsDayCoverage } from "@orbmetrics/core/customer-mcp/helpers/mcp-ads-coverage";

const row = (account: string, day: string, adSpend: number) => ({ marketplaceAccountId: account, date: new Date(`${day}T00:00:00.000Z`), adSpend });
const DAYS = ["2026-11-05", "2026-11-06", "2026-11-07"];

describe("adsDayCoverage", () => {
  it("distinguishes an explicit zero from an absent day", () => {
    const zero = adsDayCoverage([row("a", "2026-11-05", 0), row("a", "2026-11-06", 0), row("a", "2026-11-07", 0)], ["a"], DAYS);
    assert.deepEqual([zero.complete, zero.adSpend, zero.accountDaysPresent], [true, 0, 3]);
    const gap = adsDayCoverage([row("a", "2026-11-05", 10), row("a", "2026-11-07", 20)], ["a"], DAYS);
    assert.deepEqual([gap.complete, gap.accountDaysPresent, gap.accountDaysExpected, gap.dataThrough], [false, 2, 3, "2026-11-07"]);
  });

  it("requires every queried account and ignores rows outside the accounts and the period", () => {
    const rows = [row("a", "2026-11-05", 1), row("a", "2026-11-06", 1), row("a", "2026-11-07", 1), row("b", "2026-11-05", 5), row("z", "2026-11-05", 99), row("a", "2026-11-04", 99)];
    const both = adsDayCoverage(rows, ["a", "b"], DAYS);
    assert.deepEqual([both.complete, both.accountDaysPresent, both.accountDaysExpected], [false, 4, 6]);
    assert.equal(both.adSpend, 8, "only the queried accounts and days are summed");
    assert.equal(adsDayCoverage(rows, ["a"], DAYS).complete, true);
  });

  it("an empty scope or an empty period is never complete", () => {
    assert.equal(adsDayCoverage([], [], DAYS).complete, false);
    assert.equal(adsDayCoverage([row("a", "2026-11-05", 0)], ["a"], []).complete, false);
    assert.equal(adsDayCoverage([], ["a"], DAYS).dataThrough, null);
  });

  it("sums every persisted rollup of an account-day while counting the day once", () => {
    const dup = adsDayCoverage([row("a", "2026-11-05", 3), row("a", "2026-11-05", 4)], ["a"], ["2026-11-05"]);
    assert.deepEqual([dup.accountDaysPresent, dup.adSpend, dup.complete], [1, 7, true]);
  });
});
