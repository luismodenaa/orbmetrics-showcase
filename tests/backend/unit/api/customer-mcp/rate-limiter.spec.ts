import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FixedWindowRateLimiter } from "@orbmetrics/customer-mcp/transport/rate-limiter";

describe("FixedWindowRateLimiter", () => {
  it("counts per key inside a window and resets after it", () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(2, () => now);
    assert.deepEqual([limiter.allow("a"), limiter.allow("a"), limiter.allow("a")], [true, true, false]);
    assert.equal(limiter.allow("b"), true);
    now = 60_000;
    assert.equal(limiter.allow("a"), true);
  });

  it("never clears live counters when saturated: new keys fail closed and existing quotas survive", () => {
    const now = 1_000;
    const limiter = new FixedWindowRateLimiter(3, () => now, 3);
    for (const key of ["a", "b", "c"]) {
      assert.equal(limiter.allow(key), true);
    }
    assert.equal(limiter.allow("a"), true);
    assert.equal(limiter.allow("a"), true);
    assert.equal(limiter.allow("a"), false, "a is over its limit");
    assert.equal(limiter.allow("d"), false, "new key refused while every window is live");
    assert.equal(limiter.isLimited("d"), true);
    assert.equal(limiter.allow("a"), false, "a was not reset by the saturation (previously a global clear)");
    assert.equal(limiter.size, 3);
  });

  it("prunes only expired windows to make room", () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(5, () => now, 2);
    limiter.allow("old");
    now = 30_000;
    limiter.allow("live");
    now = 60_000;
    assert.equal(limiter.allow("fresh"), true);
    assert.equal(limiter.size, 2);
    assert.equal(limiter.isLimited("live"), false);
    for (let hit = 0; hit < 4; hit += 1) {
      limiter.allow("live");
    }
    assert.equal(limiter.isLimited("live"), true, "the live window kept its counter");
  });

  it("isLimited is read-only", () => {
    const limiter = new FixedWindowRateLimiter(1, () => 0);
    assert.equal(limiter.isLimited("a"), false);
    assert.equal(limiter.size, 0);
    limiter.allow("a");
    assert.equal(limiter.isLimited("a"), true);
  });
});
