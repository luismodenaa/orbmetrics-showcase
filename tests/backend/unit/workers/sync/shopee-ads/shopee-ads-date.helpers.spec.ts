import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resolveShopeeAdsRange,
  resolveShopeeAdsTodayKey,
  splitShopeeAdsBackfillRange,
  validateShopeeAdsBackfillRange,
  validateShopeeAdsBackfillRequestRange,
  parseShopeeAdsDayKey,
} from "@orbmetrics/workers/sync/shopee-ads/shopee-ads-date.helpers";

describe("Shopee Ads civil-day ranges", () => {
  const nowUtc = new Date("2026-08-26T02:30:00.000Z");

  it("resolves Sao Paulo days independently from the UTC host day", () => {
    assert.equal(resolveShopeeAdsTodayKey(nowUtc), "2026-08-25");
    assert.deepEqual(resolveShopeeAdsRange(2, 1, nowUtc), {
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
    });
    assert.deepEqual(resolveShopeeAdsRange(8, 1, nowUtc), {
      dateFromKey: "2026-08-17",
      dateToKey: "2026-08-24",
    });
  });

  it("accepts onboarding D-7 through D-1 and rejects open or oversized chunks", () => {
    assert.doesNotThrow(() =>
      validateShopeeAdsBackfillRange(
        { dateFromKey: "2026-08-18", dateToKey: "2026-08-24" },
        nowUtc,
      ),
    );
    assert.throws(() =>
      validateShopeeAdsBackfillRange(
        { dateFromKey: "2026-07-01", dateToKey: "2026-08-24" },
        nowUtc,
      ),
    );
    assert.throws(() =>
      validateShopeeAdsBackfillRange(
        { dateFromKey: "2026-08-24", dateToKey: "2026-08-25" },
        nowUtc,
      ),
    );
  });

  it("splits an administrative range into stable chunks of at most 30 days", () => {
    const chunks = splitShopeeAdsBackfillRange({
      dateFromKey: "2026-02-25",
      dateToKey: "2026-08-24",
    });
    assert.equal(chunks.length, 7);
    assert.deepEqual(chunks[0], {
      dateFromKey: "2026-02-25",
      dateToKey: "2026-03-26",
    });
    assert.deepEqual(chunks[chunks.length - 1], {
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
    });
    assert.doesNotThrow(() =>
      validateShopeeAdsBackfillRequestRange(
        { dateFromKey: "2026-02-25", dateToKey: "2026-08-24" },
        nowUtc,
      ),
    );
    assert.throws(() =>
      validateShopeeAdsBackfillRequestRange(
        { dateFromKey: "2026-02-24", dateToKey: "2026-08-24" },
        nowUtc,
      ),
    );
  });

  it("rejects malformed, impossible, and reversed civil-day ranges", () => {
    assert.throws(() => parseShopeeAdsDayKey("2026/08/24"));
    assert.throws(() => parseShopeeAdsDayKey("2026-02-30"));
    assert.throws(() =>
      validateShopeeAdsBackfillRange(
        { dateFromKey: "2026-08-24", dateToKey: "2026-08-23" },
        nowUtc,
      ),
    );
    assert.throws(() =>
      validateShopeeAdsBackfillRequestRange(
        { dateFromKey: "2026-08-24", dateToKey: "2026-08-23" },
        nowUtc,
      ),
    );
  });

  it("clamps the six-month boundary to the last day of shorter months", () => {
    const monthEndNow = new Date("2026-09-01T02:30:00.000Z");
    assert.doesNotThrow(() =>
      validateShopeeAdsBackfillRequestRange(
        { dateFromKey: "2026-02-28", dateToKey: "2026-08-30" },
        monthEndNow,
      ),
    );
    assert.throws(() =>
      validateShopeeAdsBackfillRequestRange(
        { dateFromKey: "2026-02-27", dateToKey: "2026-08-30" },
        monthEndNow,
      ),
    );
  });
});
