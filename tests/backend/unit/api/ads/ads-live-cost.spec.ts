import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { AdsService } from "@orbmetrics/api/ads/ads.service";
import type { AdsLiveCostPoint } from "@orbmetrics/core/ads-analytics/interfaces/i-ads.service";

function createService(
  accountIds: string[],
  cache: Map<string, AdsLiveCostPoint | AdsLiveCostPoint[] | string>,
): AdsService {
  return new AdsService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { get: async (key: string) => cache.get(key) ?? null } as never,
    { resolve: async () => accountIds } as never,
    {} as never,
  );
}

function point(input: Partial<AdsLiveCostPoint> = {}): AdsLiveCostPoint {
  return {
    marketplaceAccountId: "account-1",
    marketplace: Marketplace.SHOPEE,
    amount: 120,
    currency: "BRL",
    capturedAt: new Date().toISOString(),
    sourceDate: "2026-08-25",
    coverage: "complete",
    ...input,
  };
}

describe("AdsService live cost intradiário", () => {
  it("expõe indisponibilidade e cobertura esperada quando o cache está vazio", async () => {
    const result = await createService(["account-1", "account-2"], new Map())
      .getLiveCost("owner-1", {});

    assert.equal(result.mode, "intraday_cumulative");
    assert.equal(result.hasData, false);
    assert.equal(result.amount, null);
    assert.equal(result.freshness, "unavailable");
    assert.deepEqual(result.coverage, {
      expectedAccounts: 2,
      successfulAccounts: 0,
      failedAccounts: 2,
      unsupportedAccounts: 0,
    });
  });

  it("não consulta cache quando o escopo não possui contas", async () => {
    const result = await createService([], new Map()).getLiveCost("owner-1", {});
    assert.equal(result.hasData, false);
    assert.equal(result.coverage.expectedAccounts, 0);
    assert.equal(result.coverage.failedAccounts, 0);
  });

  it("soma somente contas da mesma moeda e do mesmo dia civil", async () => {
    const current1 = point();
    const current2 = point({ marketplaceAccountId: "account-2", amount: 80 });
    const cache = new Map<string, AdsLiveCostPoint | AdsLiveCostPoint[]>([
      ["ads-live-cost:current:account-1", current1],
      ["ads-live-cost:current:account-2", current2],
      [
        "ads-live-cost:history:account-1",
        [
          point({ amount: 40, capturedAt: "2026-08-25T10:05:00.000Z" }),
          point({
            amount: 999,
            capturedAt: "2026-08-24T23:05:00.000Z",
            sourceDate: "2026-08-24",
          }),
        ],
      ],
      [
        "ads-live-cost:history:account-2",
        [point({ marketplaceAccountId: "account-2", amount: 20, capturedAt: "2026-08-25T10:20:00.000Z" })],
      ],
    ]);

    const result = await createService(["account-1", "account-2"], cache)
      .getLiveCost("owner-1", {});

    assert.equal(result.amount, 200);
    assert.equal(result.currency, "BRL");
    assert.equal(result.freshness, "current");
    assert.equal(result.history.length, 1);
    assert.equal(result.history[0]?.amount, 60);
    assert.equal(result.history[0]?.sourceDate, "2026-08-25");
    assert.deepEqual(result.series[0]?.breakdown, [
      {
        marketplaceAccountId: "account-1",
        marketplace: Marketplace.SHOPEE,
        amount: 40,
        currency: "BRL",
      },
      {
        marketplaceAccountId: "account-2",
        marketplace: Marketplace.SHOPEE,
        amount: 20,
        currency: "BRL",
      },
    ]);
  });

  it("não soma moedas incompatíveis e sinaliza cobertura parcial", async () => {
    const cache = new Map<string, AdsLiveCostPoint | AdsLiveCostPoint[]>([
      ["ads-live-cost:current:account-1", point()],
      [
        "ads-live-cost:current:account-2",
        point({ marketplaceAccountId: "account-2", currency: "USD", amount: 30 }),
      ],
    ]);

    const result = await createService(["account-1", "account-2"], cache)
      .getLiveCost("owner-1", {});

    assert.equal(result.amount, null);
    assert.equal(result.currency, null);
    assert.equal(result.freshness, "current");
    assert.deepEqual(result.currencyBreakdown, [
      { currency: "BRL", amount: 120, accountCount: 1 },
      { currency: "USD", amount: 30, accountCount: 1 },
    ]);
  });

  it("não duplica retries da mesma conta no mesmo bucket horário", async () => {
    const cache = new Map<string, AdsLiveCostPoint | AdsLiveCostPoint[]>([
      [
        "ads-live-cost:current:account-1",
        point({ amount: 30, capturedAt: "2026-08-25T10:30:00.000Z" }),
      ],
      [
        "ads-live-cost:history:account-1",
        [
          point({ amount: 20, capturedAt: "2026-08-25T10:05:00.000Z" }),
          point({ amount: 30, capturedAt: "2026-08-25T10:30:00.000Z" }),
        ],
      ],
    ]);

    const result = await createService(["account-1"], cache).getLiveCost(
      "owner-1",
      {},
    );

    assert.equal(result.history.length, 1);
    assert.equal(result.history[0]?.amount, 30);
  });

  it("resolve cache particionado pela data e classifica stale e coverage parcial", async () => {
    const dated = point({
      amount: 55,
      capturedAt: "2020-01-01T10:30:00.000Z",
      sourceDate: "2020-01-01",
      coverage: "partial",
    });
    const cache = new Map<string, AdsLiveCostPoint | AdsLiveCostPoint[] | string>([
      ["ads-live-cost:source-date:account-1", "2020-01-01"],
      ["ads-live-cost:current:account-1:2020-01-01", dated],
      [
        "ads-live-cost:history:account-1:2020-01-01",
        [
          point({
            amount: 50,
            capturedAt: "invalid-date",
            sourceDate: "2020-01-01",
          }),
          dated,
        ],
      ],
    ]);

    const result = await createService(["account-1"], cache).getLiveCost(
      "owner-1",
      {},
    );
    assert.equal(result.amount, 55);
    assert.equal(result.isStale, true);
    assert.equal(result.freshness, "stale");
    assert.equal(result.history.length, 1);
    assert.equal(result.series.length, 1);
  });

  it("separa conta sem cobertura comprovada como unsupported", async () => {
    const cache = new Map<string, AdsLiveCostPoint | AdsLiveCostPoint[] | string>([
      [
        "ads-live-cost:current:account-1",
        point({ coverage: "unknown", amount: 10 }),
      ],
      [
        "ads-live-cost:current:account-2",
        point({ marketplaceAccountId: "account-2", coverage: undefined }),
      ],
    ]);
    const result = await createService(["account-1", "account-2", "account-3"], cache)
      .getLiveCost("owner-1", {});
    assert.deepEqual(result.coverage, {
      expectedAccounts: 3,
      successfulAccounts: 1,
      failedAccounts: 1,
      unsupportedAccounts: 1,
    });
    assert.equal(result.freshness, "current");
  });
});
