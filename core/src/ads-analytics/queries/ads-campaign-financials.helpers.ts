import type { DailyAdItemSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import type { ItemCostAggregate } from "../../snapshots/interfaces/i-snapshot.repository";
import { Marketplace } from "@prisma/client";
import {
  calculateAdsItemFinancials,
  resolveAdsAttributedProductCost,
  type AdsOrderFinancials,
} from "./ads-item-financials.helpers";

export interface AdsCampaignFinancials {
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  missingFinancials: boolean;
  hasAnyFinancials: boolean;
}

interface ItemAggregate {
  itemId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  campaignId: string;
  adSpend: number;
  totalAmount: number;
  unitsQuantity: number;
  productCost: number;
  hasAllCostData: boolean;
}

interface CampaignAccumulator {
  totalAmount: number;
  netProfit: number;
  missingCost: boolean;
  missingFinancials: boolean;
  hasAnyFinancials: boolean;
}

export function buildAdsCampaignFinancialsByKey(input: {
  itemRows: DailyAdItemSnapshotRow[];
  dailyCosts: Map<string, ItemCostAggregate>;
  periodCosts: Map<string, ItemCostAggregate>;
  orderFinancialsByItem: Map<string, AdsOrderFinancials>;
}): Map<string, AdsCampaignFinancials> {
  const itemAggregates = aggregateItems(
    input.itemRows,
    input.dailyCosts,
    input.periodCosts,
  );
  const campaignAccumulators = new Map<string, CampaignAccumulator>();

  for (const item of itemAggregates.values()) {
    const financials = calculateAdsItemFinancials({
      marketplace: item.marketplace,
      adRevenue: item.totalAmount,
      organicRevenue: 0,
      adSpend: item.adSpend,
      unitsAds: item.unitsQuantity,
      unitsOrganic: 0,
      unitCost: null,
      resolvedProductCost: item.productCost,
      hasAllCostData: item.hasAllCostData,
      orderFinancials: input.orderFinancialsByItem.get(
        orderFinancialKey(
          item.itemId,
          item.marketplace,
          item.marketplaceAccountId,
        ),
      ),
    });
    const key = campaignKey(item.marketplaceAccountId, item.campaignId);
    const current = campaignAccumulators.get(key) ?? {
      totalAmount: 0,
      netProfit: 0,
      missingCost: false,
      missingFinancials: false,
      hasAnyFinancials: false,
    };
    current.totalAmount += financials.totalRevenue;
    current.netProfit += financials.netProfit ?? 0;
    current.missingCost = current.missingCost || financials.missingCost;
    current.missingFinancials =
      current.missingFinancials || financials.missingFinancials;
    current.hasAnyFinancials =
      current.hasAnyFinancials ||
      financials.fees !== null ||
      financials.shipping !== null ||
      financials.accountTax !== null;
    campaignAccumulators.set(key, current);
  }

  return new Map(
    Array.from(campaignAccumulators.entries()).map(([key, value]) => {
      const netProfit =
        value.missingCost || value.missingFinancials
          ? null
          : roundMoney(value.netProfit);
      return [
        key,
        {
          netProfit,
          netMargin:
            netProfit !== null && value.totalAmount > 0
              ? roundPercent((netProfit / value.totalAmount) * 100)
              : null,
          missingCost: value.missingCost,
          missingFinancials: value.missingFinancials,
          hasAnyFinancials: value.hasAnyFinancials,
        },
      ];
    }),
  );
}

function aggregateItems(
  rows: DailyAdItemSnapshotRow[],
  dailyCosts: Map<string, ItemCostAggregate>,
  periodCosts: Map<string, ItemCostAggregate>,
): Map<string, ItemAggregate> {
  const aggregates = new Map<string, ItemAggregate>();

  for (const row of rows) {
    const key = [
      row.marketplaceAccountId,
      row.marketplace,
      row.campaignId,
      row.itemId,
    ].join(":");
    const dailyCost = dailyCosts.get(
      `${row.itemId}:${row.marketplace}:${row.marketplaceAccountId}:${row.date.toISOString()}`,
    );
    const resolvedCost = resolveAdsAttributedProductCost({
      units: row.unitsQuantity,
      dailyCost,
      periodCost:
        row.marketplace === Marketplace.SHOPEE
          ? periodCosts.get(
              `${row.itemId}:${row.marketplace}:${row.marketplaceAccountId}`,
            )
          : undefined,
    });
    const current = aggregates.get(key);
    if (current) {
      current.adSpend += row.adSpend;
      current.totalAmount += row.totalAmount;
      current.unitsQuantity += row.unitsQuantity;
      current.productCost += resolvedCost.productCost;
      current.hasAllCostData =
        current.hasAllCostData && resolvedCost.hasAllCostData;
      continue;
    }

    aggregates.set(key, {
      itemId: row.itemId,
      marketplaceAccountId: row.marketplaceAccountId,
      marketplace: row.marketplace,
      campaignId: row.campaignId,
      adSpend: row.adSpend,
      totalAmount: row.totalAmount,
      unitsQuantity: row.unitsQuantity,
      productCost: resolvedCost.productCost,
      hasAllCostData: resolvedCost.hasAllCostData,
    });
  }

  return aggregates;
}

export function campaignKey(
  marketplaceAccountId: string,
  campaignId: string,
): string {
  return `${marketplaceAccountId}:${campaignId}`;
}

function orderFinancialKey(
  itemId: string,
  marketplace: string,
  marketplaceAccountId: string,
): string {
  return `${itemId}:${marketplace}:${marketplaceAccountId}`;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}
