import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import {
  calculateAdsItemFinancials,
  loadSnapshotFinancialsByItem,
  resolveAdsAttributedProductCost,
} from "@orbmetrics/core/ads-analytics/queries/ads-item-financials.helpers";
import {
  buildAdsCampaignFinancialsByKey,
  campaignKey,
} from "@orbmetrics/core/ads-analytics/queries/ads-campaign-financials.helpers";

describe("financeiro canônico de Ads", () => {
  it("lê somente snapshots financeiros por item", async () => {
    let filters: unknown;
    const result = await loadSnapshotFinancialsByItem({
      userId: "user-1",
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
      dateTo: new Date("2026-08-24T00:00:00.000Z"),
      accountIds: ["account-1"],
      snapshotRepository: {
        getItemSalesFinancialAggregates: async (_userId: string, value: unknown) => {
          filters = value;
          return new Map([
            [
              "item-1:SHOPEE:account-1",
              {
                revenue: 200,
                marketplaceFees: 20,
                shippingCost: 8,
                accountTax: 10,
              },
            ],
          ]);
        },
      } as never,
    });

    assert.deepEqual(filters, {
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
      dateTo: new Date("2026-08-24T00:00:00.000Z"),
      marketplace: undefined,
      accountIds: ["account-1"],
    });
    assert.deepEqual(result.get("item-1:SHOPEE:account-1"), {
      revenue: 200,
      fees: 20,
      shipping: 8,
      accountTax: 10,
    });
  });

  it("não converte financeiro ausente nem custo ausente em lucro zero", () => {
    const missingFinancials = calculateAdsItemFinancials({
      adRevenue: 100,
      organicRevenue: 0,
      adSpend: 10,
      unitsAds: 1,
      unitsOrganic: 0,
      unitCost: 20,
      orderFinancials: {
        revenue: 100,
        fees: null,
        shipping: 4,
        accountTax: 5,
      },
    });
    assert.equal(missingFinancials.netProfit, null);
    assert.equal(missingFinancials.fees, null);
    assert.equal(missingFinancials.missingFinancials, true);

    const missingCost = calculateAdsItemFinancials({
      adRevenue: 100,
      organicRevenue: 0,
      adSpend: 10,
      unitsAds: 1,
      unitsOrganic: 0,
      unitCost: null,
      hasAllCostData: false,
      orderFinancials: {
        revenue: 100,
        fees: 10,
        shipping: 4,
        accountTax: 5,
      },
    });
    assert.equal(missingCost.netProfit, null);
    assert.equal(missingCost.missingCost, true);
  });

  it("calcula lucro proporcional quando snapshots estão completos", () => {
    const result = calculateAdsItemFinancials({
      adRevenue: 100,
      organicRevenue: 50,
      adSpend: 10,
      unitsAds: 2,
      unitsOrganic: 1,
      unitCost: 20,
      orderFinancials: {
        revenue: 200,
        fees: 20,
        shipping: 8,
        accountTax: 10,
      },
    });

    assert.deepEqual(result, {
      totalRevenue: 100,
      productCost: 40,
      adSpend: 10,
      fees: 10,
      shipping: 4,
      accountTax: 5,
      netProfit: 31,
      netMargin: 31,
      missingCost: false,
      missingFinancials: false,
    });
  });

  it("estima lucro Shopee com frete zero quando somente o frete está ausente", () => {
    const shopee = calculateAdsItemFinancials({
      marketplace: Marketplace.SHOPEE,
      adRevenue: 100,
      organicRevenue: 0,
      adSpend: 10,
      unitsAds: 1,
      unitsOrganic: 0,
      unitCost: 20,
      orderFinancials: {
        revenue: 100,
        fees: 10,
        shipping: null,
        accountTax: 5,
      },
    });

    assert.deepEqual(shopee, {
      totalRevenue: 100,
      productCost: 20,
      adSpend: 10,
      fees: 10,
      shipping: null,
      accountTax: 5,
      netProfit: 55,
      netMargin: 55,
      missingCost: false,
      missingFinancials: false,
    });

    const mercadoLivre = calculateAdsItemFinancials({
      marketplace: Marketplace.MERCADO_LIVRE,
      adRevenue: 100,
      organicRevenue: 0,
      adSpend: 10,
      unitsAds: 1,
      unitsOrganic: 0,
      unitCost: 20,
      orderFinancials: {
        revenue: 100,
        fees: 10,
        shipping: null,
        accountTax: 5,
      },
    });

    assert.equal(mercadoLivre.shipping, null);
    assert.equal(mercadoLivre.netProfit, null);
    assert.equal(mercadoLivre.netMargin, null);
    assert.equal(mercadoLivre.missingFinancials, true);
  });

  it("usa custo ponderado do período quando a atribuição não coincide com o dia da venda", () => {
    assert.deepEqual(
      resolveAdsAttributedProductCost({
        units: 2,
        periodCost: {
          weightedUnitCost: 45,
          hasAllCostData: true,
        } as never,
      }),
      { productCost: 90, hasAllCostData: true },
    );
    assert.deepEqual(resolveAdsAttributedProductCost({ units: 0 }), {
      productCost: 0,
      hasAllCostData: true,
    });
    assert.deepEqual(resolveAdsAttributedProductCost({ units: 1 }), {
      productCost: 0,
      hasAllCostData: false,
    });
  });

  it("agrega financeiro por identidade composta e invalida a campanha incompleta", () => {
    const date = new Date("2026-08-24T00:00:00.000Z");
    const base = {
      id: "snapshot-1",
      userId: "user-1",
      marketplace: "SHOPEE",
      marketplaceAccountId: "account-1",
      campaignId: "shared-campaign",
      itemId: "item-1",
      date,
      adSpend: 10,
      totalAmount: 100,
      unitsQuantity: 2,
    };
    const rows = [
      base,
      { ...base, id: "snapshot-2", date: new Date("2026-08-23T00:00:00.000Z") },
      {
        ...base,
        id: "snapshot-3",
        marketplaceAccountId: "account-2",
        itemId: "item-2",
        unitsQuantity: 1,
      },
      {
        ...base,
        id: "snapshot-4",
        marketplaceAccountId: "account-3",
        itemId: "item-3",
        unitsQuantity: 0,
        totalAmount: 0,
      },
    ] as never;
    const dailyCosts = new Map([
      [
        `item-1:SHOPEE:account-1:${date.toISOString()}`,
        { weightedUnitCost: 20, hasAllCostData: true },
      ],
      [
        `item-1:SHOPEE:account-1:${new Date("2026-08-23T00:00:00.000Z").toISOString()}`,
        { weightedUnitCost: 10, hasAllCostData: true },
      ],
    ]) as never;
    const financials = new Map([
      [
        "item-1:SHOPEE:account-1",
        { revenue: 200, fees: 20, shipping: 10, accountTax: 10 },
      ],
      [
        "item-2:SHOPEE:account-2",
        { revenue: 100, fees: 10, shipping: 5, accountTax: 5 },
      ],
    ]);

    const result = buildAdsCampaignFinancialsByKey({
      itemRows: rows,
      dailyCosts,
      periodCosts: new Map(),
      orderFinancialsByItem: financials,
    });

    assert.deepEqual(result.get(campaignKey("account-1", "shared-campaign")), {
      netProfit: 80,
      netMargin: 40,
      missingCost: false,
      missingFinancials: false,
      hasAnyFinancials: true,
    });
    assert.deepEqual(result.get(campaignKey("account-2", "shared-campaign")), {
      netProfit: null,
      netMargin: null,
      missingCost: true,
      missingFinancials: false,
      hasAnyFinancials: true,
    });
    assert.deepEqual(result.get(campaignKey("account-3", "shared-campaign")), {
      netProfit: null,
      netMargin: null,
      missingCost: false,
      missingFinancials: true,
      hasAnyFinancials: false,
    });
  });

  it("mantém margem nula para campanha completa sem receita", () => {
    const date = new Date("2026-08-24T00:00:00.000Z");
    const result = buildAdsCampaignFinancialsByKey({
      itemRows: [
        {
          id: "snapshot-zero",
          userId: "user-1",
          marketplace: "SHOPEE",
          marketplaceAccountId: "account-zero",
          campaignId: "campaign-zero",
          itemId: "item-zero",
          date,
          adSpend: 0,
          totalAmount: 0,
          unitsQuantity: 0,
        },
      ] as never,
      dailyCosts: new Map(),
      periodCosts: new Map(),
      orderFinancialsByItem: new Map([
        [
          "item-zero:SHOPEE:account-zero",
          { revenue: 0, fees: 0, shipping: 0, accountTax: 0 },
        ],
      ]),
    });

    assert.deepEqual(result.get("account-zero:campaign-zero"), {
      netProfit: 0,
      netMargin: null,
      missingCost: false,
      missingFinancials: false,
      hasAnyFinancials: true,
    });
  });
});
