import type { Item, Marketplace } from "@prisma/client";

export type ItemWithSkuPreview = Item & {
  variations?: Array<{ sku: string | null }>;
};

export type OrderItemFinancialLookup = Pick<
  Item,
  | "id"
  | "externalId"
  | "marketplaceAccountId"
  | "cost"
  | "thumbnail"
  | "permalink"
> & { variations: Array<{ externalVariationId: string; cost: number | null }> };
export type ScopedItemCostLookup = Pick<
  Item,
  "externalId" | "marketplaceAccountId" | "cost"
>;

export interface CreateOrUpdateItemVariationData {
  externalVariationId: string;
  sku?: string | null;
  sellerCustomField?: string | null;
  attributeCombinations: Array<{
    id?: string | null;
    name?: string | null;
    valueId?: string | null;
    valueName?: string | null;
  }>;
  availableQty: number;
  soldQty: number;
  price?: number | null;
  cost?: number | null;
  pictureIds?: string[];
  inventoryId?: string | null;
  userProductId?: string | null;
}

export interface CreateOrUpdateItemData {
  externalId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  userId: string;
  title: string;
  price: number;
  currencyId?: string;
  status: string;
  thumbnail?: string | null;
  categoryId?: string | null;
  permalink?: string | null;
  availableQty?: number;
  soldQty?: number;
  visits?: number;
  healthScore?: number | null;
  sku?: string | null; // SELLER_SKU do item pai vindo do marketplace
  variations?: CreateOrUpdateItemVariationData[];
}

export type ItemListingStatusFilter = "active" | "paused" | "all";

export interface ItemFilters {
  companyId?: string;
  search?: string;
  /** @deprecated Use search — mantido para retrocompat. */
  name?: string;
  /** @deprecated Use search — mantido para retrocompat. */
  sku?: string;
  minCost?: number;
  maxCost?: number;
  noCost?: boolean;
  /** Situação do anúncio na vitrine (`active` / `paused`); omitir ou `all` = sem filtro por status. */
  listingStatus?: ItemListingStatusFilter;
  marketplace?: string;
  marketplaceAccountId?: string;
  accountIds?: string[];
  page?: number;
  limit?: number;
}

export interface ItemVisitScanPage {
  itemIds: string[];
  nextCursor: string | null;
}

export interface ItemDiagnosticCatalogRow {
  marketplaceAccountId: string;
  externalId: string;
  title: string;
  thumbnail: string | null;
  categoryId: string | null;
  status: string;
  availableQty: number;
  price: number;
  permalink: string | null;
}

export interface ItemStats {
  withoutSku: number;
  withoutCost: number;
}

export interface PaginatedItems {
  items: ItemListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: ItemStats;
}

export interface PromotionCandidateItemFilters {
  search?: string;
  onlyWithCost?: boolean;
  page: number;
  limit: number;
}

export interface PaginatedPromotionCandidateItems {
  items: Item[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ItemPromotionPriceMutationEligibility {
  externalId: string;
  price: number;
  priceAutomationEnabled: boolean | null;
  priceAutomationSyncedAt: Date | null;
  variationCount: number;
}

export interface UpdateCostData {
  cost?: number | null;
}

export interface ItemListRow extends Item {
  hasVariations: boolean;
  variationCount: number;
  variationSkusPreview: string[];
}

export interface ItemVariationAttributeCombination {
  id?: string | null;
  name?: string | null;
  valueId?: string | null;
  valueName?: string | null;
}

export interface ItemSkuEditorVariation {
  externalVariationId: string;
  sku: string | null;
  sellerCustomField: string | null;
  attributeCombinations: ItemVariationAttributeCombination[];
  availableQty: number;
  soldQty: number;
  price: number | null;
  cost: number | null;
}

export interface ItemSkuEditor {
  item: ItemListRow;
  variations: ItemSkuEditorVariation[];
}

export interface UpdateItemSkuVariationData {
  externalVariationId: string;
  sku?: string | null;
}

export interface UpdateItemSkuData {
  sku?: string | null;
  variations?: UpdateItemSkuVariationData[];
}

export interface IItemRepository {
  upsert(data: CreateOrUpdateItemData): Promise<Item>;
  findExistingExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Set<string>>;
  findByUserId(
    userId: string,
    status?: string,
    marketplace?: Marketplace,
  ): Promise<Item[]>;
  findById(id: string): Promise<Item | null>;
  getTopByRevenue(
    userId: string,
    limit?: number,
    marketplace?: Marketplace,
  ): Promise<Item[]>;
  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Item[]>;
  findPromotionCandidateItems(
    marketplaceAccountId: string,
    filters: PromotionCandidateItemFilters,
  ): Promise<PaginatedPromotionCandidateItems>;
  findExternalIdsByCatalogSearch(
    userId: string,
    search: string,
    scope: {
      accountIds?: string[];
      marketplaceAccountId?: string;
      marketplace?: Marketplace;
      externalIds?: string[];
    },
  ): Promise<string[]>;
  findExternalIdsPageByMarketplaceAccountId(
    marketplaceAccountId: string,
    page: { skip: number; take: number },
  ): Promise<string[]>;
  findItemVisitRefreshCandidates(
    marketplaceAccountId: string,
    limit: number,
  ): Promise<string[]>;
  findActiveVisitScanPage(
    marketplaceAccountId: string,
    afterExternalId: string | null,
    limit: number,
  ): Promise<ItemVisitScanPage>;
  getOrCreateItemVisitCollectionState(
    marketplaceAccountId: string,
    coverageStartDate: Date,
  ): Promise<{ coverageStartDate: Date; cursor: string | null }>;
  findItemVisitCollectionStarts(
    accountIds: string[],
  ): Promise<Array<{ marketplaceAccountId: string; coverageStartDate: Date }>>;
  updateItemVisitCollectionCursor(
    marketplaceAccountId: string,
    cursor: string | null,
  ): Promise<void>;
  findActiveDiagnosticCatalog(
    userId: string,
    accountIds: string[],
  ): Promise<ItemDiagnosticCatalogRow[]>;
  upsertMany(data: CreateOrUpdateItemData[]): Promise<void>;
  deleteByMarketplaceAccountId(marketplaceAccountId: string): Promise<void>;
  findManyWithFilters(userId: string, filters: ItemFilters): Promise<PaginatedItems>;
  countActiveForAnalytics(
    userId: string,
    filters: {
      marketplace?: Marketplace;
      accountIds?: string[];
      sku?: string;
    },
  ): Promise<number>;
  findAllWithFiltersForExport(
    userId: string,
    filters: ItemFilters,
  ): Promise<Array<Item & { variations: Array<{ externalVariationId: string; sku: string | null; cost: number | null }> }>>;
  updateCostData(id: string, userId: string, data: UpdateCostData): Promise<ItemListRow>;
  findSkuEditorById(id: string, userId: string): Promise<ItemSkuEditor | null>;
  findListRowById(id: string, userId: string): Promise<ItemListRow | null>;
  updateItemSku(id: string, userId: string, sku: string | null): Promise<ItemListRow>;
  updateVariationSkus(
    itemId: string,
    userId: string,
    variations: UpdateItemSkuVariationData[],
  ): Promise<ItemListRow>;
  updateVariationCosts(
    itemId: string,
    userId: string,
    variations: Array<{ externalVariationId: string; cost?: number | null }>,
  ): Promise<ItemListRow>;
  /** Atualiza apenas `cost` por linha (ex.: importação de planilha). SKU não é alterado aqui. */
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
  findByExternalIds(externalIds: string[]): Promise<Item[]>;
  findByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    filters?: {
      marketplace?: Marketplace;
      accountIds?: string[];
    },
  ): Promise<ItemWithSkuPreview[]>;
  findOrderFinancialsByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    accountIds: string[],
  ): Promise<OrderItemFinancialLookup[]>;
  findCostsByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    filters: { marketplace?: Marketplace; accountIds?: string[] },
  ): Promise<ScopedItemCostLookup[]>;
  findByExternalIdsForAccount(
    externalIds: string[],
    marketplaceAccountId: string,
  ): Promise<Item[]>;
  findPromotionPriceMutationEligibilityForAccount(
    externalIds: string[],
    marketplaceAccountId: string,
  ): Promise<ItemPromotionPriceMutationEligibility[]>;
  updatePriceByExternalIdForAccount(
    marketplaceAccountId: string,
    externalId: string,
    price: number,
  ): Promise<void>;
  updatePriceAutomationStateForAccount(
    marketplaceAccountId: string,
    automatedExternalIds: string[],
    syncedAt?: Date,
  ): Promise<{
    totalItems: number;
    automatedItems: number;
    manualItems: number;
    syncedAt: Date;
  }>;
}
