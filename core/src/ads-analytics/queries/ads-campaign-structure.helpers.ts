import { Marketplace } from "@prisma/client";
import type { DailyAdItemSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import type { AdsCampaignStructureType } from "../interfaces/i-ads.service";

export interface AdsCampaignStructure {
  structureType: AdsCampaignStructureType | null;
  linkedItemsQuantity: number | null;
}

export function buildLinkedItemIdsByCampaign(
  rows: DailyAdItemSnapshotRow[],
): Map<string, Set<string>> {
  const linkedItems = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = campaignItemKey(row.marketplaceAccountId, row.campaignId);
    const itemIds = linkedItems.get(key) ?? new Set<string>();
    itemIds.add(row.itemId);
    linkedItems.set(key, itemIds);
  }
  return linkedItems;
}

export function resolveAdsCampaignStructure(
  marketplace: Marketplace,
  linkedItemIds: Set<string> | undefined,
): AdsCampaignStructure {
  if (marketplace !== Marketplace.SHOPEE) {
    return { structureType: null, linkedItemsQuantity: null };
  }
  const linkedItemsQuantity = linkedItemIds?.size ?? 0;
  return {
    structureType:
      linkedItemsQuantity === 0
        ? "UNKNOWN"
        : linkedItemsQuantity === 1
          ? "INDIVIDUAL"
          : "GROUP",
    linkedItemsQuantity,
  };
}

export function campaignItemKey(
  marketplaceAccountId: string,
  campaignId: string,
): string {
  return `${marketplaceAccountId}:${campaignId}`;
}
