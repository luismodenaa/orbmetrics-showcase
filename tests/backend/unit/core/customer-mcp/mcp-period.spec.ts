import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { isCivilDateKey, resolveAdsPeriod, resolveSalesPeriod } from "@orbmetrics/core/customer-mcp/helpers/mcp-period";
import { McpToolError } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";

// 2026-11-08T02:30Z is still 2026-11-07 (23:30) in America/Sao_Paulo.
const AT = Date.parse("2026-11-08T02:30:00.000Z");

function invalid(run: () => unknown) {
  assert.throws(run, (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS");
}

describe("MCP periods", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("resolves sales presets as civil day keys of the user's timezone, not of the host", () => {
    const sao = resolveSalesPeriod({ period: "1d" }, "America/Sao_Paulo");
    assert.equal(sao.effective.dateTo, "2026-11-07");
    assert.equal(sao.effective.kind, "civil-day-keys");
    const tokyo = resolveSalesPeriod({ period: "1d" }, "Asia/Tokyo");
    assert.equal(tokyo.effective.dateTo, "2026-11-08");
    assert.deepEqual(sao.requested, { period: "1d", dateFrom: null, dateTo: null });
  });

  it("defaults sales to 7 days and keeps custom ranges as given", () => {
    const week = resolveSalesPeriod({}, "America/Sao_Paulo");
    assert.equal(week.effective.dateFrom, "2026-11-01");
    const custom = resolveSalesPeriod({ dateFrom: "2026-10-01", dateTo: "2026-10-31" }, "America/Sao_Paulo");
    assert.deepEqual(custom.effective, { dateFrom: "2026-10-01", dateTo: "2026-10-31", kind: "civil-day-keys" });
    assert.deepEqual(custom.requested, { period: null, dateFrom: "2026-10-01", dateTo: "2026-10-31" });
  });

  it("resolves Ads 1d and yesterday to yesterday in the user's timezone (D-1)", () => {
    for (const period of ["1d", "yesterday"] as const) {
      const ads = resolveAdsPeriod({ period }, "America/Sao_Paulo");
      assert.equal(ads.effective.dateFrom, "2026-11-06");
      assert.equal(ads.effective.dateTo, "2026-11-06");
    }
    assert.equal(resolveAdsPeriod({ period: "1d" }, "Asia/Tokyo").effective.dateTo, "2026-11-07");
    assert.equal(resolveAdsPeriod({}, "America/Sao_Paulo").effective.dateFrom, "2026-10-08");
  });

  it("rejects Ads ranges that include today or the future", () => {
    invalid(() => resolveAdsPeriod({ dateFrom: "2026-11-01", dateTo: "2026-11-07" }, "America/Sao_Paulo"));
    invalid(() => resolveAdsPeriod({ dateFrom: "2026-11-01", dateTo: "2026-12-01" }, "America/Sao_Paulo"));
    assert.equal(resolveAdsPeriod({ dateFrom: "2026-11-01", dateTo: "2026-11-06" }, "America/Sao_Paulo").effective.dateTo, "2026-11-06");
  });

  it("validates malformed, reversed, partial, conflicting and oversized ranges", () => {
    for (const resolve of [resolveSalesPeriod, resolveAdsPeriod]) {
      invalid(() => resolve({ dateFrom: "2026-10-31", dateTo: "2026-10-01" }, "UTC"));
      invalid(() => resolve({ dateFrom: "2026-10-01" }, "UTC"));
      invalid(() => resolve({ dateTo: "2026-10-01" }, "UTC"));
      invalid(() => resolve({ dateFrom: "2026/10/01", dateTo: "2026/10/02" }, "UTC"));
      invalid(() => resolve({ dateFrom: "2026-02-30", dateTo: "2026-03-01" }, "UTC"));
      invalid(() => resolve({ period: "7d", dateFrom: "2026-10-01", dateTo: "2026-10-02" }, "UTC"));
      invalid(() => resolve({ dateFrom: "2026-05-01", dateTo: "2026-09-01" }, "UTC"));
    }
    assert.ok(resolveSalesPeriod({ dateFrom: "2026-08-10", dateTo: "2026-11-07" }, "UTC"));
  });
});

describe("real civil dates (no silent normalization)", () => {
  it("isCivilDateKey accepts only days that survive an ISO round trip", () => {
    for (const real of ["2026-01-31", "2026-02-28", "2028-02-29", "2000-02-29", "2026-12-31", "2026-04-30"]) {
      assert.equal(isCivilDateKey(real), true, real);
    }
    for (const fake of ["2026-02-30", "2026-02-29", "2100-02-29", "2026-04-31", "2026-06-31", "2026-13-01", "2026-00-10", "2026-01-00", "2026-01-32", "2026-1-01", "20260101", "", "2026-01-01T00:00:00Z"]) {
      assert.equal(isCivilDateKey(fake), false, fake);
    }
  });

  it("regression: 2026-02-30 used to become 2026-03-02; sales and Ads periods now reject it, in either bound", () => {
    for (const range of [{ dateFrom: "2026-02-30", dateTo: "2026-03-05" }, { dateFrom: "2026-02-01", dateTo: "2026-02-30" }, { dateFrom: "2026-02-29", dateTo: "2026-03-05" }]) {
      invalid(() => resolveSalesPeriod(range, "America/Sao_Paulo"));
      invalid(() => resolveAdsPeriod(range, "America/Sao_Paulo"));
    }
  });

  it("leap day: 29/02 is accepted in a leap year and the same period is rejected in a common year", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2028-03-10T15:00:00.000Z") });
    try {
      assert.equal(resolveSalesPeriod({ dateFrom: "2028-02-28", dateTo: "2028-03-01" }, "America/Sao_Paulo").effective.dateTo, "2028-03-01");
      assert.equal(resolveSalesPeriod({ dateFrom: "2028-02-29", dateTo: "2028-02-29" }, "America/Sao_Paulo").effective.dateFrom, "2028-02-29");
      invalid(() => resolveSalesPeriod({ dateFrom: "2026-02-29", dateTo: "2026-02-29" }, "America/Sao_Paulo"));
    } finally {
      mock.timers.reset();
    }
  });

  it("ordering and the inclusive 90-day limit hold for real dates; an invalid date never reaches the canonical resolver", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-10T15:00:00.000Z") });
    try {
      invalid(() => resolveSalesPeriod({ dateFrom: "2026-03-02", dateTo: "2026-03-01" }, "America/Sao_Paulo"));
      assert.equal(resolveSalesPeriod({ dateFrom: "2026-01-01", dateTo: "2026-03-31" }, "America/Sao_Paulo").effective.dateTo, "2026-03-31", "exactly 90 days inclusive");
      invalid(() => resolveSalesPeriod({ dateFrom: "2026-01-01", dateTo: "2026-04-01" }, "America/Sao_Paulo"));
      invalid(() => resolveSalesPeriod({ dateFrom: "2026-02-30" }, "America/Sao_Paulo"));
    } finally {
      mock.timers.reset();
    }
  });
});
