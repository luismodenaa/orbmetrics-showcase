import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { AdsCampaignDetailQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaign-detail.query";
import { AdsCampaignsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaigns.query";
import { AdsItemsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-items.query";
import {
  buildAdsDecision,
  normalizeStatus,
} from "@orbmetrics/core/ads-analytics/queries/ads-decision.helpers";

const day1 = new Date("2026-08-23T00:00:00.000Z");
const day2 = new Date("2026-08-24T00:00:00.000Z");
const filters = {
  marketplace: Marketplace.SHOPEE,
  marketplaceAccountId: "account-1",
  accountIds: ["account-1"],
  dateFrom: "2026-08-23",
  dateTo: "2026-08-24",
  timezone: "America/Sao_Paulo",
};

function campaignRow(date: Date, overrides: Record<string, unknown> = {}) {
  return {
    id: `campaign-${date.toISOString()}`,
    userId: "user-1",
    marketplace: Marketplace.SHOPEE,
    marketplaceAccountId: "account-1",
    campaignId: "campaign-1",
    campaignName: date === day2 ? "Campanha atual" : "Campanha antiga",
    campaignType: date === day2 ? "ITEM_GMV_MAX" : null,
    status: date === day2 ? "active" : "paused",
    date,
    adSpend: 20,
    clicks: 10,
    prints: 100,
    ctr: 0.1,
    cpc: 2,
    acos: 20,
    acosTarget: date === day2 ? 25 : null,
    roas: 5,
    directAmount: 70,
    indirectAmount: 30,
    totalAmount: 100,
    unitsQuantity: 2,
    strategy: date === day2 ? "gmv_max" : null,
    budget: date === day2 ? 100 : null,
    roasTarget: date === day2 ? 4 : null,
    organicUnitsQuantity: 1,
    organicUnitsAmount: 30,
    organicItemsQuantity: 1,
    advertisingItemsQuantity: 2,
    cvr: 0.2,
    sov: 0,
    attributionModel: "DIRECT_BROAD_INCLUSIVE",
    metricAvailability: {
      spend: true,
      clicks: true,
      impressions: true,
      broadGmv: true,
      directGmv: true,
      broadOrders: true,
      broadItemsSold: true,
      organicRevenue: "unavailable",
      organicUnits: "unavailable",
      sov: "unavailable",
      financials: "available",
    },
    ...overrides,
  };
}

function itemRow(date: Date, overrides: Record<string, unknown> = {}) {
  return {
    id: `item-${date.toISOString()}`,
    userId: "user-1",
    marketplace: Marketplace.SHOPEE,
    marketplaceAccountId: "account-1",
    campaignId: "campaign-1",
    campaignType: date === day2 ? "ITEM_GMV_MAX" : null,
    itemId: "item-1",
    date,
    adSpend: 10,
    totalAmount: 50,
    clicks: 5,
    unitsQuantity: 1,
    organicUnitsQuantity: 0,
    organicUnitsAmount: 0,
    attributionModel: "DIRECT_BROAD_INCLUSIVE",
    metricAvailability: {
      spend: true,
      clicks: true,
      broadGmv: true,
      financials: "available",
    },
    ...overrides,
  };
}

function harness(overrides: {
  campaignRows?: unknown[];
  itemRows?: unknown[];
  identityRows?: unknown[];
  completeFinancials?: boolean;
  shippingCost?: number | null;
} = {}) {
  const campaignRows = overrides.campaignRows ?? [campaignRow(day1), campaignRow(day2)];
  const itemRows = overrides.itemRows ?? [itemRow(day1), itemRow(day2)];
  const identityRows = overrides.identityRows ?? [campaignRow(day2)];
  const adsSnapshots = {
    getCampaignsByUserId: async () => campaignRows,
    getItemsByUserId: async () => itemRows,
    getLatestCampaignsByUserId: async () => identityRows,
  };
  const goals = {
    findAccountGoalsByAccountIds: async () => [],
    findCampaignGoalsByAccountIds: async () => [],
  };
  const items = {
    findByExternalIdsForScope: async () => [
      {
        externalId: "item-1",
        marketplaceAccountId: "account-1",
        title: "Produto Shopee",
        thumbnail: "https://example.test/item.jpg",
      },
    ],
  };
  const dailyCosts = new Map([
    [
      `item-1:SHOPEE:account-1:${day1.toISOString()}`,
      { weightedUnitCost: 10, hasAllCostData: true },
    ],
  ]);
  const completeDailyCosts = new Map(
    [day1, day2].map((date) => [
      `item-1:MERCADO_LIVRE:account-1:${date.toISOString()}`,
      { weightedUnitCost: 10, hasAllCostData: true },
    ]),
  );
  const snapshots = {
    getDailyItemCostAggregates: async (
      _userId: string,
      input: { marketplace?: Marketplace },
    ) =>
      input.marketplace === Marketplace.MERCADO_LIVRE
        ? completeDailyCosts
        : dailyCosts,
    getItemCostAggregates: async () =>
      new Map([
        [
          "item-1:SHOPEE:account-1",
          { weightedUnitCost: 10, hasAllCostData: true },
        ],
      ]),
    getItemSalesFinancialAggregates: async (
      _userId: string,
      input: { marketplace?: Marketplace },
    ) =>
      overrides.completeFinancials === false
        ? new Map()
        : new Map([
            [
              `item-1:${input.marketplace ?? Marketplace.SHOPEE}:account-1`,
              {
                revenue: 100,
                marketplaceFees: 10,
                shippingCost:
                  overrides.shippingCost === undefined
                    ? 4
                    : overrides.shippingCost,
                accountTax: 5,
              },
            ],
          ]),
  };
  return {
    campaigns: new AdsCampaignsQuery(adsSnapshots as never, goals as never, snapshots as never),
    items: new AdsItemsQuery(
      adsSnapshots as never,
      items as never,
      goals as never,
      snapshots as never,
    ),
    detail: new AdsCampaignDetailQuery(
      adsSnapshots as never,
      items as never,
      goals as never,
      snapshots as never,
    ),
  };
}

describe("projeções multicanal de Ads", () => {
  it("normaliza aliases persistidos de status sem alterar estados canônicos", () => {
    assert.deepEqual(
      [
        "active",
        "ongoing",
        "learning",
        "scheduled",
        "paused",
        "ended",
        "deleted",
        "closed",
        "unavailable",
        "archived",
        null,
      ].map(normalizeStatus),
      [
        "active",
        "active",
        "active",
        "paused",
        "paused",
        "archived",
        "archived",
        "archived",
        "archived",
        "archived",
        "paused",
      ],
    );
  });

  it("mantém em atenção quando metas divergem ou há lucro apesar do desvio", () => {
    const decision = buildAdsDecision({
      marketplace: Marketplace.SHOPEE,
      status: "active",
      adSpend: 180.27,
      totalAmount: 1641.5,
      organicUnitsAmount: 0,
      clicks: 100,
      unitsQuantity: 15,
      saleDays: 9,
      effectiveTargets: {
        acosTarget: 23,
        roasTarget: 12,
        acosSource: "account",
        roasSource: "account",
      },
      activeSpendMedian: 180.27,
      requiredSaleDays: 7,
      entityKind: "item",
    });

    assert.equal(decision.goalStatus, "outside");
    assert.equal(decision.health, "warning");
    assert.equal(
      buildAdsDecision({
        marketplace: Marketplace.SHOPEE,
        status: "active",
        adSpend: 180.27,
        totalAmount: 1641.5,
        organicUnitsAmount: 0,
        clicks: 100,
        unitsQuantity: 15,
        saleDays: 9,
        effectiveTargets: {
          ...decision.effectiveTargets,
          acosTarget: null,
        },
        activeSpendMedian: 180.27,
        requiredSaleDays: 7,
        entityKind: "item",
        netProfit: 112.38,
        netMargin: 6.8,
      }).health,
      "warning",
    );
    assert.equal(
      buildAdsDecision({
        marketplace: Marketplace.SHOPEE,
        status: "active",
        adSpend: 180.27,
        totalAmount: 1641.5,
        organicUnitsAmount: 0,
        clicks: 100,
        unitsQuantity: 15,
        saleDays: 9,
        effectiveTargets: decision.effectiveTargets,
        activeSpendMedian: 180.27,
        requiredSaleDays: 7,
        entityKind: "item",
        netProfit: -10,
        netMargin: -0.6,
      }).health,
      "critical",
    );
    assert.equal(
      buildAdsDecision({
        marketplace: Marketplace.MERCADO_LIVRE,
        status: "active",
        adSpend: 180.27,
        totalAmount: 1641.5,
        organicUnitsAmount: 0,
        clicks: 100,
        unitsQuantity: 15,
        saleDays: 9,
        effectiveTargets: decision.effectiveTargets,
        activeSpendMedian: 180.27,
        requiredSaleDays: 7,
        entityKind: "item",
        netProfit: 112.38,
        netMargin: 6.8,
      }).health,
      "critical",
    );
  });

  it("projeta campanha e anúncio Shopee com identidade, capability e financeiro de snapshot", async () => {
    const queries = harness();
    const campaigns = await queries.campaigns.execute("user-1", filters);
    const items = await queries.items.execute("user-1", filters);
    const detail = await queries.detail.execute("user-1", "campaign-1", filters);

    assert.equal(campaigns.campaigns[0]?.marketplace, Marketplace.SHOPEE);
    assert.equal(campaigns.campaigns[0]?.campaignType, "ITEM_GMV_MAX");
    assert.equal(campaigns.campaigns[0]?.structureType, "INDIVIDUAL");
    assert.equal(campaigns.campaigns[0]?.linkedItemsQuantity, 1);
    assert.equal(campaigns.campaigns[0]?.netProfit, 101);
    assert.deepEqual(campaigns.campaigns[0]?.attributionModels, [
      "DIRECT_BROAD_INCLUSIVE",
    ]);
    assert.equal(campaigns.meta.coverage.successfulAccounts, 1);

    assert.equal(items.items[0]?.title, "Produto Shopee");
    assert.equal(items.items[0]?.campaignType, "ITEM_GMV_MAX");
    assert.equal(items.items[0]?.cost, 10);
    assert.equal(items.items[0]?.adSpend, 40);
    assert.equal(items.items[0]?.totalAmount, 200);
    assert.equal(items.items[0]?.unitsQuantity, 4);
    assert.equal(items.items[0]?.metricAvailability.financials, "derived");
    assert.equal(items.summary.netProfit, 101);
    assert.equal(items.summary.netMargin, 50.5);

    assert.equal(detail.hasDataInPeriod, true);
    assert.equal(detail.campaign.marketplace, Marketplace.SHOPEE);
    assert.equal(detail.campaign.campaignType, "ITEM_GMV_MAX");
    assert.equal(detail.campaign.structureType, "INDIVIDUAL");
    assert.equal(detail.campaign.linkedItemsQuantity, 1);
    assert.equal(detail.items[0]?.netProfit, 101);
    assert.equal(detail.kpis.ctr, 0.1);
    assert.equal(detail.kpis.cpc, 2);
  });

  it("exibe lucro e margem Shopee nas três projeções mesmo sem frete", async () => {
    const queries = harness({ shippingCost: null });

    const campaigns = await queries.campaigns.execute("user-1", filters);
    const items = await queries.items.execute("user-1", filters);
    const detail = await queries.detail.execute("user-1", "campaign-1", filters);

    assert.equal(campaigns.campaigns[0]?.netProfit, 105);
    assert.equal(campaigns.campaigns[0]?.netMargin, 52.5);
    assert.equal(items.items[0]?.shipping, null);
    assert.equal(items.items[0]?.netProfit, 105);
    assert.equal(items.items[0]?.netMargin, 52.5);
    assert.equal(items.summary.netProfit, 105);
    assert.equal(items.summary.netMargin, 52.5);
    assert.equal(detail.items[0]?.shipping, null);
    assert.equal(detail.items[0]?.netProfit, 105);
    assert.equal(detail.items[0]?.netMargin, 52.5);
  });

  it("normaliza status legados da Shopee e classifica campanhas por produtos distintos", async () => {
    const queries = harness({
      campaignRows: [
        campaignRow(day1, { status: "closed" }),
        campaignRow(day2, { status: "ongoing" }),
      ],
      itemRows: [
        itemRow(day1),
        itemRow(day2),
        itemRow(day2, { itemId: "item-2" }),
      ],
    });

    const campaigns = await queries.campaigns.execute("user-1", filters);
    const items = await queries.items.execute("user-1", filters);
    const detail = await queries.detail.execute("user-1", "campaign-1", filters);

    assert.equal(campaigns.summary.activeCampaigns, 1);
    assert.equal(campaigns.summary.radar.pausedCount, 0);
    assert.equal(campaigns.campaigns[0]?.status, "active");
    assert.equal(campaigns.campaigns[0]?.structureType, "GROUP");
    assert.equal(campaigns.campaigns[0]?.linkedItemsQuantity, 2);
    assert.equal(campaigns.campaigns[0]?.advertisingItemsQuantity, 4);
    assert.equal(items.items.find((item) => item.itemId === "item-1")?.adSpend, 20);
    assert.equal(detail.campaign.status, "active");
    assert.equal(detail.campaign.structureType, "GROUP");
    assert.equal(detail.campaign.linkedItemsQuantity, 2);
  });

  it("mantém status, contagem e contrato de estrutura do Mercado Livre", async () => {
    const mlRows = [
      campaignRow(day1, { marketplace: Marketplace.MERCADO_LIVRE, status: "paused" }),
      campaignRow(day2, { marketplace: Marketplace.MERCADO_LIVRE, status: "active" }),
    ];
    const queries = harness({
      campaignRows: mlRows,
      itemRows: [
        itemRow(day1, { marketplace: Marketplace.MERCADO_LIVRE }),
        itemRow(day2, { marketplace: Marketplace.MERCADO_LIVRE }),
      ],
      identityRows: [mlRows[1]],
    });
    const mlFilters = { ...filters, marketplace: Marketplace.MERCADO_LIVRE };

    const campaigns = await queries.campaigns.execute("user-1", mlFilters);
    const items = await queries.items.execute("user-1", mlFilters);
    const detail = await queries.detail.execute("user-1", "campaign-1", mlFilters);

    assert.equal(campaigns.campaigns[0]?.status, "active");
    assert.equal(campaigns.campaigns[0]?.advertisingItemsQuantity, 4);
    assert.equal(campaigns.campaigns[0]?.structureType, null);
    assert.equal(campaigns.campaigns[0]?.linkedItemsQuantity, null);
    assert.equal(items.items[0]?.adSpend, 20);
    assert.equal(items.items[0]?.totalAmount, 100);
    assert.equal(items.items[0]?.cost, 10);
    assert.equal(items.items[0]?.netProfit, 41);
    assert.equal(items.items[0]?.metricAvailability.financials, "available");
    assert.equal(detail.campaign.structureType, null);
    assert.equal(detail.campaign.linkedItemsQuantity, null);
  });

  it("considera campanhas encerradas da Shopee fora de operação", async () => {
    const queries = harness({
      campaignRows: [campaignRow(day2, { status: "ended" })],
      itemRows: [],
    });

    const campaigns = await queries.campaigns.execute("user-1", filters);

    assert.equal(campaigns.summary.activeCampaigns, 0);
    assert.equal(campaigns.summary.radar.pausedCount, 1);
    assert.equal(campaigns.campaigns[0]?.status, "archived");
    assert.equal(campaigns.campaigns[0]?.decisionBucket, "paused");
    assert.equal(campaigns.campaigns[0]?.structureType, "UNKNOWN");
    assert.equal(campaigns.campaigns[0]?.linkedItemsQuantity, 0);
  });

  it("mantém financeiro indisponível como null e cobre projeções vazias", async () => {
    const incomplete = harness({ completeFinancials: false });
    const campaigns = await incomplete.campaigns.execute("user-1", filters);
    const items = await incomplete.items.execute("user-1", filters);
    const detail = await incomplete.detail.execute("user-1", "campaign-1", filters);
    assert.equal(campaigns.campaigns[0]?.netProfit, null);
    assert.equal(items.summary.netProfit, null);
    assert.equal(items.summary.netMargin, null);
    assert.equal(detail.items[0]?.netProfit, null);
    assert.equal(detail.items[0]?.netMargin, null);

    const empty = harness({ campaignRows: [], itemRows: [], identityRows: [campaignRow(day2)] });
    const emptyCampaigns = await empty.campaigns.execute("user-1", filters);
    const emptyItems = await empty.items.execute("user-1", filters);
    const emptyDetail = await empty.detail.execute("user-1", "campaign-1", filters);
    assert.equal(emptyCampaigns.total, 0);
    assert.equal(emptyItems.total, 0);
    assert.equal(emptyItems.summary.netProfit, 0);
    assert.equal(emptyDetail.hasDataInPeriod, false);
    assert.equal(emptyDetail.items.length, 0);
  });

  it("recusa campanha ausente, ambígua e conta solicitada divergente", async () => {
    await assert.rejects(
      harness({ identityRows: [] }).detail.execute("user-1", "campaign-1", filters),
      (error: unknown) =>
        error instanceof Error && error.name === "NotFoundException",
    );
    const ambiguous = harness({
      identityRows: [
        campaignRow(day2),
        campaignRow(day2, { marketplaceAccountId: "account-2" }),
      ],
    });
    await assert.rejects(
      ambiguous.detail.execute("user-1", "campaign-1", {
        ...filters,
        marketplaceAccountId: undefined,
      }),
      (error: unknown) =>
        error instanceof Error && error.name === "BadRequestException",
    );
    await assert.rejects(
      ambiguous.detail.execute("user-1", "campaign-1", {
        ...filters,
        marketplaceAccountId: "account-missing",
      }),
      (error: unknown) =>
        error instanceof Error && error.name === "NotFoundException",
    );
  });
});
