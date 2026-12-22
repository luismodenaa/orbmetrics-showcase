import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { projectAdsOverviewForPlan } from "@orbmetrics/api/ads/ads-overview-access";
import { AdsController } from "@orbmetrics/api/ads/ads.controller";
import { AdsService } from "@orbmetrics/api/ads/ads.service";
import type { AdsOverviewResponse } from "@orbmetrics/core/ads-analytics/interfaces/i-ads.service";

const overview = {
  marketplace: null,
  marketplaceAccountId: "account-1",
  metricAvailability: {},
  attributionModels: ["DIRECT_INDIRECT_ADDITIVE"],
  meta: {
    dataThrough: "2026-08-22",
    freshness: "current",
    coverage: {
      expectedAccounts: 1,
      successfulAccounts: 1,
      failedAccounts: 0,
      unsupportedAccounts: 0,
    },
    metricAvailability: {},
    attributionModels: ["DIRECT_INDIRECT_ADDITIVE"],
  },
  kpis: {
    adSpend: 100,
    totalAmount: 450,
    grossRevenue: 900,
    roas: 4.5,
    acos: 22.2,
    tacos: 11.1,
    clicks: 200,
    prints: 5000,
    ctr: 4,
    cpc: 0.5,
    organicUnitsAmount: 450,
    unitsAds: 20,
    unitsOrganic: 30,
    unitsTotal: 50,
    conversionRate: 10,
    cacAds: 5,
    cacTotal: 2,
    sov: 30,
  },
  tacosGoal: { marketplaceAccountId: "account-1", target: 10, status: "near_limit" },
  chartData: [
    { date: "2026-08-22", adSpend: 100, totalAmount: 450, organicUnitsAmount: 450 },
  ],
  alerts: [{ type: "warning", message: "ACOS alto", count: 1 }],
  salesBreakdown: { adsAmount: 450, organicWithAds: 300, organicWithoutAds: 150 },
} satisfies AdsOverviewResponse;

describe("contrato de overview de Ads por plano", () => {
  it("projeta para Start apenas investimento, receita atribuída e evolução", () => {
    assert.deepEqual(projectAdsOverviewForPlan(overview, "START"), {
      accessLevel: "BASIC",
      meta: overview.meta,
      marketplace: null,
      marketplaceAccountId: "account-1",
      metricAvailability: {},
      attributionModels: ["DIRECT_INDIRECT_ADDITIVE"],
      kpis: { adSpend: 100, totalAmount: 450 },
      chartData: [{ date: "2026-08-22", adSpend: 100, totalAmount: 450 }],
    });
  });

  it("preserva o contrato completo para Pro e Scale", () => {
    for (const plan of ["PRO", "SCALE"] as const) {
      assert.deepEqual(projectAdsOverviewForPlan(overview, plan), {
        ...overview,
        accessLevel: "FULL",
      });
    }
  });

  it("usa o accessPlan consultado pelo guard e libera admin como Scale", () => {
    const calls: unknown[][] = [];
    const controller = new AdsController({
      getOverview: (...args: unknown[]) => {
        calls.push(args);
        return args;
      },
    } as never);

    controller.overview({
      user: { id: "member-1", ownerId: "owner-1", timezone: "America/Sao_Paulo" },
      billingAccess: { accessPlan: "START" },
    } as never);
    controller.overview({ user: { id: "admin-1" } } as never);

    assert.equal(calls[0]?.[0], "owner-1");
    assert.equal(calls[0]?.[2], "START");
    assert.equal(calls[1]?.[0], "admin-1");
    assert.equal(calls[1]?.[2], "SCALE");
  });

  it("projeta o resultado antes e depois do cache sem vazar o contrato completo", async () => {
    let cached: AdsOverviewResponse | undefined;
    let executions = 0;
    const cacheWrites: unknown[][] = [];
    const service = new AdsService(
      {
        execute: async () => {
          executions += 1;
          return overview;
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {
        get: async () => cached,
        set: async (...args: unknown[]) => {
          cacheWrites.push(args);
          cached = overview;
        },
      } as never,
      { resolve: async () => ["account-1"] } as never,
      {} as never,
    );

    const first = await service.getOverview("owner-1", { period: "30d" }, "START");
    const second = await service.getOverview("owner-1", { period: "30d" }, "PRO");

    assert.equal(first.accessLevel, "BASIC");
    assert.equal(second.accessLevel, "FULL");
    assert.equal(executions, 1);
    assert.equal(cacheWrites.length, 1);
  });
});
