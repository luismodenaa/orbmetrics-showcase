import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { resolveAdsFiltersDateRange } from "@orbmetrics/core/ads-analytics/ads-date-range.helpers";
import {
  adsSnapshotDateFromKey,
  resolveAdsClosedDayKey,
} from "@orbmetrics/workers/sync/ads-date.helpers";

describe("REC-004 | datas operacionais de Ads", () => {
  it("resolve D-1 pelo dia local mesmo antes da virada UTC-3", () => {
    const nowUtc = new Date("2026-07-18T02:30:00.000Z");

    assert.equal(
      resolveAdsClosedDayKey(1, nowUtc, "America/Sao_Paulo"),
      "2026-07-16",
    );
    assert.equal(
      resolveAdsClosedDayKey(2, nowUtc, "America/Sao_Paulo"),
      "2026-07-15",
    );
  });

  it("avança D-1 e D-2 somente depois da meia-noite local", () => {
    const nowUtc = new Date("2026-07-18T03:00:00.000Z");

    assert.equal(resolveAdsClosedDayKey(1, nowUtc), "2026-07-17");
    assert.equal(resolveAdsClosedDayKey(2, nowUtc), "2026-07-16");
  });

  it("preset 1d da API representa ontem, nunca hoje", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-07-18T12:00:00.000Z"),
    });

    try {
      const range = resolveAdsFiltersDateRange({
        period: "1d",
        timezone: "America/Sao_Paulo",
      });

      assert.equal(range.dateFrom.toISOString(), "2026-07-17T00:00:00.000Z");
      assert.equal(range.dateTo.toISOString(), "2026-07-17T23:59:59.999Z");
    } finally {
      mock.timers.reset();
    }
  });

  it("preset 7d termina ontem e contém sete chaves fechadas", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-07-18T12:00:00.000Z"),
    });

    try {
      const range = resolveAdsFiltersDateRange({
        period: "7d",
        timezone: "America/Sao_Paulo",
      });

      assert.equal(range.dateFrom.toISOString(), "2026-07-11T00:00:00.000Z");
      assert.equal(range.dateTo.toISOString(), "2026-07-17T23:59:59.999Z");
    } finally {
      mock.timers.reset();
    }
  });

  it("rejeita range customizado que inclui hoje", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-07-18T12:00:00.000Z"),
    });

    try {
      assert.throws(
        () =>
          resolveAdsFiltersDateRange({
            dateFrom: "2026-07-17",
            dateTo: "2026-07-18",
            timezone: "America/Sao_Paulo",
          }),
        /dados consolidados até ontem/i,
      );
    } finally {
      mock.timers.reset();
    }
  });

  it("preserva ranges menores e aplica o limite de 90 dias em qualquer host", () => {
    const originalHostTimezone = process.env.TZ;
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-07-18T12:00:00.000Z"),
    });

    try {
      for (const hostTimezone of ["UTC", "America/Sao_Paulo"]) {
        process.env.TZ = hostTimezone;

        const previousScenario = resolveAdsFiltersDateRange({
          dateFrom: "2026-04-20",
          dateTo: "2026-07-17",
          timezone: "America/Sao_Paulo",
        });
        assert.equal(
          previousScenario.dateFrom.toISOString(),
          "2026-04-20T00:00:00.000Z",
        );

        const inclusiveLimit = resolveAdsFiltersDateRange({
          dateFrom: "2026-04-19",
          dateTo: "2026-07-17",
          timezone: "America/Sao_Paulo",
        });
        assert.equal(
          inclusiveLimit.dateFrom.toISOString(),
          "2026-04-19T00:00:00.000Z",
        );

        assert.throws(
          () =>
            resolveAdsFiltersDateRange({
              dateFrom: "2026-04-18",
              dateTo: "2026-07-17",
              timezone: "America/Sao_Paulo",
            }),
          /período máximo.*90 dias/i,
        );
      }
    } finally {
      if (originalHostTimezone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalHostTimezone;
      }
      mock.timers.reset();
    }
  });

  it("converte date key em UTC-midnight e rejeita formato ambíguo", () => {
    assert.equal(
      adsSnapshotDateFromKey("2026-07-17").toISOString(),
      "2026-07-17T00:00:00.000Z",
    );
    assert.throws(
      () => adsSnapshotDateFromKey("17/07/2026"),
      /Invalid ads snapshot date key/,
    );
  });
});
