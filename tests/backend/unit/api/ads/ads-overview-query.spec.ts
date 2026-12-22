import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { AdsOverviewQuery } from "@orbmetrics/core/ads-analytics/queries/ads-overview.query";

describe("AdsOverviewQuery", () => {
  it("não colide campanhas com o mesmo id em contas diferentes", async () => {
    const campaignBase = {
      id: "snapshot",
      userId: "owner-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      campaignId: "shared-campaign",
      campaignName: "Campanha",
      status: "active",
      date: new Date("2026-08-24T00:00:00.000Z"),
      adSpend: 20,
      clicks: 10,
      prints: 100,
      ctr: 0.1,
      cpc: 2,
      acos: 20,
      acosTarget: 10,
      roas: 5,
      directAmount: 100,
      indirectAmount: 0,
      totalAmount: 100,
      unitsQuantity: 2,
      strategy: null,
      budget: null,
      roasTarget: null,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: 1,
      cvr: 0.2,
      sov: 0,
    };
    const query = new AdsOverviewQuery(
      {
        getDailyAccountRollupsByUserId: async () => [],
        getCampaignsByUserId: async () => [
          { ...campaignBase, marketplaceAccountId: "account-1" },
          { ...campaignBase, id: "snapshot-2", marketplaceAccountId: "account-2" },
        ],
      } as never,
      { getRevenue: async () => [] } as never,
      { findAccountGoalsByAccountIds: async () => [] } as never,
    );

    const result = await query.execute("owner-1", {
      accountIds: ["account-1", "account-2"],
      period: "1d",
      timezone: "America/Sao_Paulo",
    });

    assert.deepEqual(result.alerts, [
      {
        type: "critical",
        message: "2 campanhas com ACOS crítico",
        count: 2,
      },
    ]);
  });

  it("não usa métricas indisponíveis da Shopee como zero nas médias multicanal", async () => {
    const base = {
      id: "daily",
      userId: "owner-1",
      date: new Date("2026-08-24T00:00:00.000Z"),
      adSpend: 100,
      clicks: 10,
      prints: 100,
      ctr: 10,
      cpc: 10,
      acos: 20,
      roas: 5,
      cvr: 10,
      directAmount: 100,
      indirectAmount: 0,
      totalAmount: 100,
      attributedOrders: 1,
      attributedItemsSold: 1,
    };
    const query = new AdsOverviewQuery(
      {
        getDailyAccountRollupsByUserId: async () => [
          {
            ...base,
            marketplaceAccountId: "ml-account",
            marketplace: Marketplace.MERCADO_LIVRE,
            organicUnitsAmount: 30,
            sov: 50,
            metricAvailability: null,
          },
          {
            ...base,
            id: "shopee-daily",
            marketplaceAccountId: "shopee-account",
            marketplace: Marketplace.SHOPEE,
            organicUnitsAmount: 0,
            sov: 0,
            attributionModel: "DIRECT_BROAD_INCLUSIVE",
            metricAvailability: {
              organicRevenue: "unavailable",
              organicUnits: "unavailable",
              sov: "unavailable",
            },
          },
        ],
        getCampaignsByUserId: async () => [],
      } as never,
      { getRevenue: async () => [] } as never,
      { findAccountGoalsByAccountIds: async () => [] } as never,
    );

    const result = await query.execute("owner-1", {
      accountIds: ["ml-account", "shopee-account"],
      period: "1d",
      timezone: "America/Sao_Paulo",
    });

    assert.equal(result.kpis.sov, 50);
    assert.equal(result.kpis.organicUnitsAmount, 30);
    assert.equal(result.kpis.unitsOrganic, null);
    assert.equal(result.salesBreakdown.organicWithAds, 30);
    assert.equal(result.salesBreakdown.organicWithoutAds, null);
    assert.equal(result.metricAvailability.sov, "partial");
    assert.equal(result.marketplace, null);
  });

  it("agrega availability por dia, SOV sem gasto e mantém metadados de conta única", async () => {
    const day = new Date("2026-08-24T00:00:00.000Z");
    const rollup = {
      id: "daily-1",
      userId: "owner-1",
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      date: day,
      adSpend: 0,
      clicks: 0,
      prints: 0,
      ctr: 0,
      cpc: 0,
      acos: 0,
      roas: 0,
      cvr: 0,
      directAmount: 0,
      indirectAmount: 0,
      totalAmount: 0,
      organicUnitsAmount: 25,
      sov: 30,
    };
    const campaign = {
      id: "campaign-1",
      userId: "owner-1",
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      campaignId: "campaign-1",
      campaignName: "Campanha",
      status: "active",
      date: day,
      adSpend: 110,
      clicks: 1,
      prints: 10,
      ctr: 0.1,
      cpc: 110,
      acos: 110,
      acosTarget: null,
      roas: 0.91,
      directAmount: 100,
      indirectAmount: 0,
      totalAmount: 100,
      unitsQuantity: 1,
      strategy: null,
      budget: null,
      roasTarget: null,
      organicUnitsQuantity: 2,
      organicUnitsAmount: 25,
      organicItemsQuantity: 1,
      advertisingItemsQuantity: 1,
      cvr: 1,
      sov: 30,
    };
    const query = new AdsOverviewQuery(
      {
        getDailyAccountRollupsByUserId: async () => [
          rollup,
          {
            ...rollup,
            id: "daily-2",
            organicUnitsAmount: null,
            metricAvailability: { organicRevenue: "available" },
          },
        ],
        getCampaignsByUserId: async () => [
          campaign,
          {
            ...campaign,
            id: "campaign-2",
            acosTarget: 100,
            adSpend: 0,
            totalAmount: 0,
          },
        ],
      } as never,
      {
        getRevenue: async () => [{ revenue: 200 }],
      } as never,
      {
        findAccountGoalsByAccountIds: async () => [{ tacosTarget: 10 }],
      } as never,
    );

    const result = await query.execute("owner-1", {
      accountIds: ["account-1"],
      marketplace: Marketplace.MERCADO_LIVRE,
      period: "1d",
      timezone: "America/Sao_Paulo",
    });

    assert.equal(result.marketplace, Marketplace.MERCADO_LIVRE);
    assert.equal(result.marketplaceAccountId, "account-1");
    assert.equal(result.kpis.sov, 0);
    assert.equal(result.kpis.organicUnitsAmount, 25);
    assert.equal(result.chartData[0]?.organicUnitsAmount, 25);
    assert.equal(result.salesBreakdown.organicWithoutAds, 175);
    assert.equal(result.alerts[0]?.type, "warning");
  });

  it("mantém orgânico e SOV nulos quando nenhuma linha prova disponibilidade", async () => {
    const day = new Date("2026-08-24T00:00:00.000Z");
    const query = new AdsOverviewQuery(
      {
        getDailyAccountRollupsByUserId: async () => [
          {
            marketplaceAccountId: "account-1",
            marketplace: Marketplace.SHOPEE,
            date: day,
            adSpend: 10,
            totalAmount: 20,
            clicks: 2,
            prints: 10,
            organicUnitsAmount: 0,
            sov: 0,
            metricAvailability: {
              organicRevenue: "unavailable",
              sov: "unavailable",
            },
          },
        ],
        getCampaignsByUserId: async () => [],
      } as never,
      { getRevenue: async () => [{ revenue: 30 }] } as never,
      { findAccountGoalsByAccountIds: async () => [] } as never,
    );
    const result = await query.execute("owner-1", {
      accountIds: ["account-1"],
      period: "1d",
      timezone: "America/Sao_Paulo",
    });
    assert.equal(result.kpis.sov, null);
    assert.equal(result.kpis.organicUnitsAmount, null);
    assert.equal(result.chartData[0]?.organicUnitsAmount, null);
    assert.equal(result.salesBreakdown.organicWithoutAds, null);
    assert.equal(result.marketplace, Marketplace.SHOPEE);
  });
});
