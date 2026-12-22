import type { Item, Marketplace } from "@prisma/client";
import type {
  ItemFilters,
  ItemListRow,
  ItemSkuEditor,
  PaginatedItems,
  UpdateCostData,
  UpdateItemSkuData,
} from "./i-item.repository";

export interface IItemService {
  getActiveItems(userId: string, marketplace?: Marketplace): Promise<Item[]>;
  getTopItems(
    userId: string,
    limit?: number,
    marketplace?: Marketplace,
  ): Promise<Item[]>;
  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Item[]>;
  listWithFilters(userId: string, filters: ItemFilters): Promise<PaginatedItems>;
  updateCostData(id: string, userId: string, data: UpdateCostData): Promise<ItemListRow>;
  getSkuEditor(id: string, userId: string): Promise<ItemSkuEditor>;
  updateSkuData(
    id: string,
    userId: string,
    data: UpdateItemSkuData,
  ): Promise<ItemListRow>;
  updateVariationCosts(
    id: string,
    userId: string,
    variations: Array<{ externalVariationId: string; cost?: number | null }>,
  ): Promise<ItemListRow>;
  bulkUpdateCostData(
    userId: string,
    items: Array<{
      externalId: string;
      marketplace: string;
      marketplaceAccountId: string;
      externalVariationId?: string;
      cost?: number | null;
    }>,
  ): Promise<void>;
  bulkUpdateBySku(
    userId: string,
    items: Array<{ sku: string; marketplaceAccountId: string; cost?: number | null }>,
  ): Promise<void>;
  exportXlsx(userId: string, filters: ItemFilters): Promise<Buffer>;
}
