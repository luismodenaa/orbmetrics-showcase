import { Marketplace } from "@prisma/client";

export { Marketplace };

// ─── Normalized Data Types ─────────────────────────────────────────────────────

export interface NormalizedOrder {
  externalId: string;
  marketplace: Marketplace;
  buyerId?: number | string;
  buyerNickname?: string;
  status: string;
  totalAmount: number;
  taxesAmount?: number;
  shippingCost?: number; // custo liquido de frete suportado pelo vendedor
  shippingId?: string; // shipping.id da API — usado para buscar senders[0].cost em /shipments/{id}/costs
  destinationStateCode?: string | null; // UF normalizada do destino; nunca inclui endereço ou CEP
  currencyId: string;
  orderItems: OrderItem[];
  financialDetails?: unknown;
  financialSyncedAt?: Date | null;
  marketplaceFeeAmount?: number;
  sellerDiscountAmount?: number;
  marketplaceDiscountAmount?: number;
  escrowAmount?: number | null;
  dateCreated: Date;
  dateClosed?: Date | null; // data de confirmação do pagamento (date_closed da API ML)
  dateLastUpdated: Date;
}

export interface NormalizedShipmentCostResult {
  cost: number;
  destinationStateCode: string | null;
}

export interface OrderBatchFailure {
  externalId: string;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
}

export interface OrdersBatchResult {
  rows: NormalizedOrder[];
  failures: OrderBatchFailure[];
}

export interface NormalizedPostPurchaseClaim {
  externalClaimId: string;
  resource?: string | null;
  status?: string | null;
  stage?: string | null;
  type?: string | null;
  reasonId?: string | null;
  relatedEntities?: unknown;
  raw: unknown;
  dateCreated?: Date | null;
  lastUpdated?: Date | null;
}

export interface PostPurchaseClaimsSearchParams {
  sellerId: string;
  status?: "opened" | "closed";
  dateField?: "date_created" | "last_updated";
  dateFrom: Date;
  dateTo: Date;
  limit?: number;
  offset?: number;
}

export interface PostPurchaseClaimsSearchPage {
  claims: NormalizedPostPurchaseClaim[];
  total: number;
  limit: number;
  offset: number;
}

export interface NormalizedReturnOrder {
  orderExternalId: string;
  itemId?: string | null;
  variationId?: string | null;
  contextType?: string | null;
  totalQuantity?: number | null;
  returnQuantity?: number | null;
}

export interface NormalizedMarketplaceReturn {
  externalReturnId: string;
  externalClaimId: string;
  resourceType?: string | null;
  resourceId?: string | null;
  subtype?: string | null;
  status?: string | null;
  statusMoney?: string | null;
  refundAt?: string | null;
  orders: NormalizedReturnOrder[];
  raw: unknown;
  dateCreated?: Date | null;
  dateClosed?: Date | null;
  lastUpdated?: Date | null;
}

export interface AdvertiserInfo {
  advertiserId: string;
  siteId: string; // ex: "MLB" (BR), "MLA" (AR) — vem do endpoint /advertising/advertisers
}

export interface OrderItem {
  itemId: string;
  title: string;
  quantity: number;
  unitPrice: number;
  /** Original per-unit price before discount, when provided or derivable. */
  fullUnitPrice?: number;
  variationId?: string | null;
  sellerSku?: string | null;
  currencyId?: string;
  listingTypeId?: string | null;
  listingTypeLabel?: string | null;
  saleFee?: number;
  // Total discount for this item line.
  // When ML provides gross_price, it is a line total: gross_price - unit_price * quantity.
  // 0 for orders synced before this field was added
  discountAmount?: number;
  thumbnail?: string | null;
  raw?: unknown;
}

export interface MarketplaceOrderDiscounts {
  orderId: string;
  raw: unknown;
}

export interface NormalizedItem {
  externalId: string;
  marketplace: Marketplace;
  title: string;
  price: number;
  currencyId: string;
  status: string;
  thumbnail?: string;
  categoryId?: string;
  permalink?: string;
  availableQty: number;
  soldQty: number;
  visits: number;
  healthScore?: number;
  sku?: string | null; // SELLER_SKU do item pai no marketplace
  variations?: NormalizedItemVariation[];
  listingPackage?: NormalizedPackageDimensions | null;
}

export interface NormalizedItemVariationAttribute {
  id?: string | null;
  name?: string | null;
  valueId?: string | null;
  valueName?: string | null;
}

export interface NormalizedItemVariation {
  externalVariationId: string;
  sku?: string | null;
  sellerCustomField?: string | null;
  attributeCombinations: NormalizedItemVariationAttribute[];
  availableQty: number;
  soldQty: number;
  price?: number | null;
  pictureIds?: string[];
  inventoryId?: string | null;
  userProductId?: string | null;
}

export interface MarketplaceItemSkuUpdateVariation {
  externalVariationId: string;
  sku?: string | null;
  updateSku?: boolean;
}

export interface MarketplaceItemSkuUpdate {
  sku?: string | null;
  variations?: MarketplaceItemSkuUpdateVariation[];
}

export interface MarketplaceListingPriceState {
  price: number;
  hasPriceAutomation: boolean;
  hasVariations: boolean;
}

export interface MarketplaceListingPriceUpdateResult {
  price: number;
}

export interface ItemVisitTimeWindowPoint {
  date: Date;
  visits: number;
}

export interface ItemVisitTimeWindow {
  externalId: string;
  results: ItemVisitTimeWindowPoint[];
}

export interface AccountVisitTimeWindow {
  results: ItemVisitTimeWindowPoint[];
}

export interface NormalizedSeller {
  externalId: string;
  marketplace: Marketplace;
  nickname: string;
  email?: string;
  reputation?: SellerReputation;
}

export interface SellerReputation {
  level: string;
  powerSellerStatus?: string | null;
  positiveRatings?: number;
  negativeRatings?: number;
  neutralRatings?: number;
  totalTransactions?: number;
  completedTransactions?: number;
  canceledTransactions?: number;
  claimsRate?: number;
  delayedHandlingTimeRate?: number;
  cancellationsRate?: number;
  salesCompleted60d?: number;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // segundos
  externalUserId: string; // ID do seller no marketplace
}

export interface OAuthExchangeContext {
  code: string;
  codeVerifier: string;
  shopId?: string | null;
  mainAccountId?: string | null;
  query?: Record<string, string | string[] | undefined>;
}

export interface SyncParams {
  sellerId: string;
  dateFrom?: Date;
  dateTo?: Date;
  orderDateFilter?: "date_closed" | "date_last_updated";
  /** marketplaceAccountId — chave estável para o rate limiter (não usa accessToken) */
  marketplaceAccountId?: string;
}

export interface MarketplaceCapabilities {
  orders: boolean;
  items: boolean;
  orderFinancials: boolean;
  shipmentsHistory: boolean;
  shippingCostMonitoring: boolean;
  webhooks: boolean;
  visits: boolean;
  promotions: boolean;
  ads: boolean;
  postPurchase: boolean;
}

export interface NormalizedPackageDimensions {
  heightMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  weightGrams: number | null;
}

export interface NormalizedShipmentItem {
  externalItemId: string;
  variationId: string | null;
  quantity: number;
  orderExternalId: string;
  dimensions: NormalizedPackageDimensions | null;
}

export interface NormalizedShipmentDiscount {
  type: string | null;
  rate: number | null;
  promotedAmountCents: number | null;
}

/**
 * Projeção estritamente técnica do shipment. Endereço, telefone, destinatário
 * e payload cru não fazem parte do contrato normalizado.
 */
export interface NormalizedShipmentEvidence {
  shipmentExternalId: string;
  status: string | null;
  substatus: string | null;
  providerCreatedAt: Date | null;
  providerLastUpdatedAt: Date | null;
  logisticMode: string | null;
  logisticType: string | null;
  logisticDirection: string | null;
  dimensions: NormalizedPackageDimensions | null;
  items: NormalizedShipmentItem[];
  grossCostCents: number | null;
  receiverCostCents: number | null;
  sellerCostCents: number | null;
  sellerCostAuthoritative: boolean;
  sellerDiscounts: NormalizedShipmentDiscount[];
}

/**
 * Contexto local confiável de um shipment já associado a orders persistidas.
 * Permite à integração evitar o endpoint de itens sem transportar PII.
 */
export interface KnownShipmentEvidenceContext {
  items: NormalizedShipmentItem[];
}

export type MarketplaceItemSearchStatus =
  | "active"
  | "paused"
  | "closed"
  | "normal"
  | "unlist"
  | "banned"
  | "reviewing"
  | undefined;

export interface MarketplaceItemsPage {
  itemIds: string[];
  total: number;
  limit: number;
}

export interface MarketplaceBatchFailure {
  externalId: string;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
}

export interface MarketplaceItemsBatchResult {
  rows: NormalizedItem[];
  failures: MarketplaceBatchFailure[];
}

export interface OrderFilters {
  marketplace?: Marketplace;
  dateFrom?: Date;
  dateTo?: Date;
  status?: string;
}

// ─── Ads / Product Ads Types ──────────────────────────────────────────────────

export interface NormalizedAdsMetrics {
  date: Date;
  cost: number; // adSpend real cobrado
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
}

export interface NormalizedAdsItemMetrics extends NormalizedAdsMetrics {
  externalId: string; // item_id do ML
  campaignId: string;
  unitsQuantity: number;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
}

export interface AdsItemMetricFailure {
  externalId: string;
  campaignId?: string | null;
  statusCode?: number | null;
  error: string;
  context: string;
  retryable: boolean;
}

export interface AdsItemMetricsResult {
  rows: NormalizedAdsItemMetrics[];
  failures: AdsItemMetricFailure[];
}

export interface AdsAuditMetricsSummary {
  rowCount: number;
  cost: number;
  clicks: number;
  prints: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
}

export interface AdsCampaignMetricsPage {
  rows: NormalizedAdsCampaignMetrics[];
  total: number;
  limit: number;
  offset: number;
  nextOffset: number | null;
}

export interface AdsItemMetricsPage {
  rows: NormalizedAdsItemMetrics[];
  total: number;
  limit: number;
  offset: number;
  nextOffset: number | null;
}

export interface ItemBatchFailure {
  externalId: string;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
}

export interface ItemBatchResult {
  rows: NormalizedItem[];
  failures: ItemBatchFailure[];
}

export interface NormalizedAdsCampaignMetrics {
  campaignId: string;
  campaignName: string;
  status: string;
  acosTarget: number | null;
  date: Date; // parsed from YYYY-MM-DD string → parseISO()
  cost: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr: number;
  sov: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  strategy: string | null;
  budget: number | null;
  roasTarget: number | null;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
}

export interface AdsMetricsSummary {
  totalCost: number;
  totalClicks: number;
  totalPrints: number;
  avgAcos: number;
  avgRoas: number;
  avgCvr: number;
  totalDirectAmount: number;
  totalIndirectAmount: number;
  totalAmount: number;
}

// ─── Promotions Types ────────────────────────────────────────────────────────

export interface MarketplacePromotionBenefits {
  type: string;
  meli_percent?: number;
  seller_percent?: number;
  name?: string;
  buy_quantity?: number;
  pay_quantity?: number;
  item_discount_percent?: number;
}

export interface MarketplacePromotion {
  id: string;
  type: string;
  status: string;
  start_date: string;
  finish_date: string;
  deadline_date?: string;
  name: string;
  sub_type?: string;
  benefits?: MarketplacePromotionBenefits;
}

export interface MarketplacePromotionCandidate {
  id: string;
  item_id: string;
  promotion_id: string;
  type: string;
  status: { id: string };
}

export interface MarketplacePromotionOffer {
  id: string;
  item_id: string;
  promotion_id: string;
  type: string;
  status: { id: string };
}

export interface MarketplacePromotionItem {
  id: string;
  status: string;
  price?: number;
  original_price?: number;
  offer_id?: string;
  ref_id?: string;
  start_date?: string;
  end_date?: string;
  sub_type?: string;
  fixed_percentage?: number;
  fixed_amount?: number;
  meli_percentage?: number;
  seller_percentage?: number;
  min_discounted_price?: number;
  max_discounted_price?: number;
  suggested_discounted_price?: number | null;
  top_deal_price?: number;
  discount_percentage?: number;
  stock?: { min?: number; max?: number; remaining_stock?: number };
}

export interface MarketplacePromotionItemsQuery {
  searchAfter?: string;
  statusItem?: "active" | "paused";
}

export interface MarketplacePromotionListResponse {
  results: MarketplacePromotion[];
  paging: { offset: number; limit: number; total: number };
}

export interface MarketplacePromotionItemsPage {
  results: MarketplacePromotionItem[];
  paging: {
    offset: number;
    limit: number;
    total?: number;
    searchAfter?: string;
  };
}

export interface MarketplacePromotionItemMutationPayload {
  promotion_id: string;
  promotion_type: string;
  deal_price?: number;
  top_deal_price?: number;
  stock?: number;
  offer_id?: string;
  remove_loyalty?: boolean;
}

export interface MarketplacePromotionItemRemovalInput {
  promotionId: string;
  promotionType: string;
  offerId?: string;
}
