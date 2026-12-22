import { Marketplace } from "@prisma/client";
import type { DailyAdCampaignSnapshotRow, DailyAdItemSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import { campaignItemKey } from "./ads-campaign-structure.helpers";

/**
 * Uma campanha Shopee com exatamente um produto tem as mesmas métricas do
 * anúncio vinculado. Essa projeção cobre campanhas sem granularidade real por
 * item, preservando campanhas em grupo e qualquer outro marketplace.
 */
export function projectShopeeSingleItemCampaignRows(
  itemRows: DailyAdItemSnapshotRow[],
  campaignRows: DailyAdCampaignSnapshotRow[],
): DailyAdItemSnapshotRow[] {
  const linkedItemsByCampaign = new Map<string, Set<string>>();
  for (const row of itemRows) {
    const key = campaignItemKey(row.marketplaceAccountId, row.campaignId);
    const itemIds = linkedItemsByCampaign.get(key) ?? new Set<string>();
    itemIds.add(row.itemId);
    linkedItemsByCampaign.set(key, itemIds);
  }

  const singleItemByCampaign = new Map<string, string>();
  for (const [key, itemIds] of linkedItemsByCampaign) {
    if (itemIds.size === 1) {
      singleItemByCampaign.set(key, itemIds.values().next().value!);
    }
  }

  const projectedCampaignKeys = new Set(
    campaignRows
      .filter(
        (row) =>
          row.marketplace === Marketplace.SHOPEE &&
          singleItemByCampaign.has(
            campaignItemKey(row.marketplaceAccountId, row.campaignId),
          ),
      )
      .map((row) => campaignItemKey(row.marketplaceAccountId, row.campaignId)),
  );
  if (projectedCampaignKeys.size === 0) return itemRows;

  const preservedRows = itemRows.filter(
    (row) =>
      !projectedCampaignKeys.has(
        campaignItemKey(row.marketplaceAccountId, row.campaignId),
      ),
  );
  const projectedRows = campaignRows.flatMap((row) => {
    const key = campaignItemKey(row.marketplaceAccountId, row.campaignId);
    const itemId = singleItemByCampaign.get(key);
    if (row.marketplace !== Marketplace.SHOPEE || !itemId) return [];
    return [campaignRowAsSingleItem(row, itemId)];
  });

  return [...preservedRows, ...projectedRows];
}

function campaignRowAsSingleItem(
  row: DailyAdCampaignSnapshotRow,
  itemId: string,
): DailyAdItemSnapshotRow {
  return {
    id: `shopee-single-item:${row.id}:${itemId}`,
    userId: row.userId,
    marketplaceAccountId: row.marketplaceAccountId,
    marketplace: row.marketplace,
    itemId,
    campaignId: row.campaignId,
    campaignType: row.campaignType,
    date: row.date,
    adSpend: row.adSpend,
    clicks: row.clicks,
    prints: row.prints,
    ctr: row.ctr,
    cpc: row.cpc,
    acos: row.acos,
    roas: row.roas,
    directAmount: row.directAmount,
    indirectAmount: row.indirectAmount,
    totalAmount: row.totalAmount,
    unitsQuantity: row.unitsQuantity,
    organicUnitsQuantity: row.organicUnitsQuantity,
    organicUnitsAmount: row.organicUnitsAmount,
    organicItemsQuantity: row.organicItemsQuantity,
    advertisingItemsQuantity: row.advertisingItemsQuantity,
    attributionModel: row.attributionModel,
    sourceMetricFamily: `${row.sourceMetricFamily ?? "shopee.campaign"}.single-item`,
    metricAvailability: row.metricAvailability,
    attributedOrders: row.attributedOrders,
    attributedItemsSold: row.attributedItemsSold,
  };
}
