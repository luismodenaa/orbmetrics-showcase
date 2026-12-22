import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
  digestTimeSlotMatches,
  localCalendarDateKey,
  localDayUtcBounds,
  yesterdayLocalDateKey,
} from "@orbmetrics/core/sales-digest/sales-digest.utils";

test("digest day keys follow the user timezone on both sides of local midnight", () => {
  const instant = new Date("2026-08-01T02:30:00.000Z");

  assert.equal(
    localCalendarDateKey(instant, "America/Sao_Paulo"),
    "2026-07-31",
  );
  assert.equal(
    yesterdayLocalDateKey(instant, "America/Sao_Paulo"),
    "2026-07-30",
  );
  assert.equal(digestTimeSlotMatches(instant, "America/Sao_Paulo", "23:30"), true);
});

test("local day bounds preserve the short daylight-saving day", () => {
  const bounds = localDayUtcBounds("2026-03-08", "America/New_York");

  assert.equal(bounds.from.toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(bounds.to.toISOString(), "2026-03-09T03:59:59.999Z");
});
