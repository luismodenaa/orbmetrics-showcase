export type PromotionType =
  | "DEAL"
  | "SELLER_CAMPAIGN"
  | "MARKETPLACE_CAMPAIGN"
  | "LIGHTNING"
  | "DOD"
  | "VOLUME"
  | "PRICE_DISCOUNT"
  | "SELLER_COUPON_CAMPAIGN"
  | "SMART"
  | "PRICE_MATCHING"
  | "UNHEALTHY_STOCK"
  | "PRE_NEGOTIATED";

export type PromotionStatus = "pending" | "started" | "finished" | "candidate";

export interface Promotion {
  id: string;
  marketplaceAccountId: string;
  marketplace: string;
  type: PromotionType;
  status: PromotionStatus;
  start_date: string | null;
  finish_date: string | null;
  deadline_date?: string | null;
  name: string;
  sub_type?: string | null;
  has_participation?: boolean;
  benefits?: {
    type: string;
    meli_percent?: number;
    seller_percent?: number;
  } | null;
}

export interface PromotionSellerCampaignParticipation {
  promotionId: string;
  name: string;
  status: string;
  itemStatus: string;
  originalPrice: number;
  dealPrice: number;
  discountPercent: number;
  meliPercent: number | null;
  sellerPercent: number | null;
  startDate: string | null;
  finishDate: string | null;
}

export interface PromotionItemEnriched {
  mlItemId: string;
  offerId?: string | null;
  refId?: string | null;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  status: string;
  originalPrice: number;
  currentPrice?: number | null;
  priceAutomationEnabled?: boolean | null;
  priceAutomationSyncedAt?: string | null;
  hasVariations?: boolean;
  dealPrice: number;
  effectiveDealPrice: number | null;
  discountPercent: number;
  effectiveDiscountPercent: number | null;
  priceMode:
    | "seller_defined"
    | "marketplace_suggested"
    | "marketplace_defined";
  fixedPercentage?: number | null;
  fixedAmount?: number | null;
  meliPercent: number | null;
  sellerPercent: number | null;
  meliSubsidyAmount: number | null;
  sellerDiscountAmount: number | null;
  realRevenue: number | null;
  estimatedProceedsAmount: number | null;
  minDiscountedPrice: number | null;
  maxDiscountedPrice: number | null;
  suggestedDiscountedPrice: number | null;
  cost: number | null;
  grossProfit: number | null;
  marginPercent: number | null;
  accountTaxRatePercent: number;
  accountTaxAmount: number | null;
  estimatedMarketplaceFeeRatePercent: number | null;
  estimatedMarketplaceFeeAmount: number | null;
  estimatedShippingCost: number | null;
  financialEstimateSource: "last_single_unit_sale" | "none";
  estimateSourceOrderId: string | null;
  estimateSourceOrderDate: string | null;
  sellerCampaignParticipations: PromotionSellerCampaignParticipation[];
  topDealPrice?: number | null;
  stock?: { min?: number; max?: number; remaining_stock?: number } | null;
}

export interface PromotionCatalogItem {
  mlItemId: string;
  title: string;
  thumbnail: string | null;
  status: string;
  originalPrice: number;
  priceAutomationEnabled?: boolean | null;
  priceAutomationSyncedAt?: string | null;
  hasVariations?: boolean;
  availableQty: number;
  soldQty: number;
  cost: number | null;
  sku: string | null;
  estimatedMarketplaceFeeRatePercent: number | null;
  estimatedMarketplaceFeeAmount: number | null;
  estimatedShippingCost: number | null;
  financialEstimateSource: "last_single_unit_sale" | "none";
  estimateSourceOrderId: string | null;
  estimateSourceOrderDate: string | null;
}

export interface PromotionCatalogPaging {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  offset: number;
  limit: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PromotionCatalogItemsResponse {
  items: PromotionCatalogItem[];
  paging: PromotionCatalogPaging;
}

export interface PromotionComposerConfig {
  bulkDiscountPercent?: number | null;
  targetMarginPercent?: number | null;
  marketplaceFeeRatePercent?: number | null;
  accountTaxRatePercent?: number | null;
}

export interface PromotionWithItems {
  promotion: Promotion;
  items: PromotionItemEnriched[];
  totalItems: number;
  avgDiscountPercent: number;
  projectedProfit: number | null;
  composerConfig?: PromotionComposerConfig | null;
}

export interface PromotionPerformanceSummary {
  revenue: number;
  grossProfit: number;
  unitsCount: number;
  ordersCount: number;
  itemsCount: number;
  discountTotal: number;
  discountSeller: number;
  discountMeli: number;
  discountEfficiency: number | null;
  meliSharePercent: number;
}

export interface PromotionPerformancePoint {
  date: string;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  unitsCount: number;
  ordersCount: number;
}

export interface PromotionTopProduct {
  marketplaceAccountId?: string;
  mlItemId: string;
  title: string | null;
  unitsCount: number;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  profitMargin: number;
}

export interface PromotionLowMarginProduct extends PromotionTopProduct {}

export interface PromotionPerformanceResponse {
  summary: PromotionPerformanceSummary;
  points: PromotionPerformancePoint[];
  topProducts: PromotionTopProduct[];
}

export type PromotionPerformanceOverviewPeriodKey =
  | "1d"
  | "yesterday"
  | "7d"
  | "14d"
  | "30d"
  | "custom";

export interface PromotionPerformanceOverviewPeriod {
  key: PromotionPerformanceOverviewPeriodKey | string;
  label: string;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface PromotionPerformanceOverviewSummary
  extends PromotionPerformanceSummary {
  profitMargin: number;
  campaignsWithSales: number;
  campaignsWithoutSales: number;
}

export interface PromotionPerformanceOverviewByOrigin {
  origin: "seller" | "platform";
  label: string;
  campaignsCount: number;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  profitMargin: number;
  unitsCount: number;
  ordersCount: number;
}

export interface PromotionPerformanceOverviewCampaign {
  id: string;
  marketplaceAccountId: string;
  marketplace: string;
  name: string;
  type: PromotionType | string;
  status: PromotionStatus | string;
  startDate: string | null;
  finishDate: string | null;
  revenue: number;
  grossProfit: number;
  profitMargin: number;
  unitsCount: number;
  ordersCount: number;
  discountTotal: number;
  discountSeller: number;
  discountMeli: number;
  discountEfficiency: number | null;
}

export interface PromotionAttributionQuality {
  attributedItemsCount: number;
  ambiguousItemsCount: number;
  unattributedItemsCount: number;
  ignoredItemsCount: number;
  totalItemsCount: number;
  attributionRate: number;
}

export interface PromotionPerformanceOverviewResponse {
  period: PromotionPerformanceOverviewPeriod;
  summary: PromotionPerformanceOverviewSummary;
  byOrigin: PromotionPerformanceOverviewByOrigin[];
  points: PromotionPerformancePoint[];
  campaigns: PromotionPerformanceOverviewCampaign[];
  profitRanking: PromotionPerformanceOverviewCampaign[];
  topProducts: PromotionTopProduct[];
  lowMarginProducts: PromotionLowMarginProduct[];
  attributionQuality: PromotionAttributionQuality;
}

export interface PromotionsListResponse {
  results: Promotion[];
  paging: { offset: number; limit: number; total: number };
}

export type PromotionMutationOperation = "CREATE" | "DUPLICATE" | "PARTICIPATE";

export type PromotionMutationStatus =
  | "QUEUED"
  | "CREATING_CAMPAIGN"
  | "APPLYING_ITEMS"
  | "SYNCING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export type PromotionMutationItemStatus = "PENDING" | "SUCCESS" | "FAILED";

export type PromotionMutationItemOutcome =
  | PromotionMutationItemStatus
  | "NOT_PROCESSED";

export type PromotionMutationFailureStage =
  | "queue"
  | "account_validation"
  | "campaign_creation"
  | "item_application"
  | "final_sync";

export type PromotionMutationRecommendedAction =
  | "adjust_price"
  | "disable_price_automation"
  | "review_variations"
  | "review_listing"
  | "reconnect_account"
  | "open_campaign"
  | "rename_campaign"
  | "adjust_campaign_dates"
  | "review_failed_items"
  | "retry_operation"
  | "contact_support";

export interface PromotionMutationFailure {
  code: string;
  category:
    | "validation"
    | "listing_state"
    | "campaign_state"
    | "account"
    | "not_found"
    | "transient"
    | "provider"
    | "unknown";
  message: string;
  retryable: boolean;
  recommendedAction: PromotionMutationRecommendedAction;
}

export interface PromotionMutationSummary {
  requestId: string;
  operation: PromotionMutationOperation;
  status: PromotionMutationStatus;
  campaignName: string;
  sourcePromotionId: string | null;
  campaignMlId: string | null;
  campaignType: string | null;
  account: {
    id: string;
    marketplace: string;
    label: string;
  };
  progress: {
    total: number;
    processed: number;
    succeeded: number;
    failed: number;
    pending: number;
    notProcessed: number;
  };
  failure: PromotionMutationFailure | null;
  failureStage: PromotionMutationFailureStage | null;
  createdAt: string;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  requestedByCurrentUser: boolean;
}

export interface PromotionMutationListResponse {
  active: PromotionMutationSummary[];
  recent: PromotionMutationSummary[];
  serverTime: string;
}

export interface PromotionMutationItem {
  mlItemId: string;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  status: PromotionMutationItemStatus;
  outcome: PromotionMutationItemOutcome;
  attempts: number;
  dealPrice: number | null;
  topDealPrice: number | null;
  stock: number | null;
  failure: PromotionMutationFailure | null;
}

export interface PromotionMutationDetailResponse {
  request: PromotionMutationSummary;
  items: PromotionMutationItem[];
  paging: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface EnqueuedPromotionMutation {
  requestId: string;
  jobId: string;
  status: "queued";
  operation: PromotionMutationOperation;
  queuedItems: number;
}

export const PROMOTION_TYPE_LABELS: Record<PromotionType | string, string> = {
  DEAL: "Eventos comerciais",
  SELLER_CAMPAIGN: "Campanha do Vendedor",
  MARKETPLACE_CAMPAIGN: "Menos tarifas de venda",
  LIGHTNING: "Oferta Relâmpago",
  DOD: "Oferta do Dia",
  VOLUME: "Desconto por Volume",
  PRICE_DISCOUNT: "Desconto Individual",
  SELLER_COUPON_CAMPAIGN: "Cupons",
  SMART: "Sugeridas",
  PRICE_MATCHING: "Preços Competitivos",
  UNHEALTHY_STOCK: "Liquidação de Estoque",
  PRE_NEGOTIATED: "Pré-acordado",
};

export const PROMOTION_TYPE_COLORS: Record<
  PromotionType | string,
  { bg: string; text: string }
> = {
  DEAL: { bg: "bg-amber-500/10", text: "text-amber-600 dark:text-amber-400" },
  SELLER_CAMPAIGN: { bg: "bg-primary/10", text: "text-primary" },
  MARKETPLACE_CAMPAIGN: { bg: "bg-violet-500/10", text: "text-violet-600 dark:text-violet-400" },
  LIGHTNING: { bg: "bg-orange-500/10", text: "text-orange-600 dark:text-orange-400" },
  DOD: { bg: "bg-rose-500/10", text: "text-rose-600 dark:text-rose-400" },
  VOLUME: { bg: "bg-teal-500/10", text: "text-teal-600 dark:text-teal-400" },
  PRICE_DISCOUNT: { bg: "bg-sky-500/10", text: "text-sky-600 dark:text-sky-400" },
  SELLER_COUPON_CAMPAIGN: { bg: "bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-400" },
  SMART: { bg: "bg-purple-500/10", text: "text-purple-600 dark:text-purple-400" },
  PRICE_MATCHING: { bg: "bg-cyan-500/10", text: "text-cyan-600 dark:text-cyan-400" },
  UNHEALTHY_STOCK: { bg: "bg-muted", text: "text-muted-foreground" },
  PRE_NEGOTIATED: { bg: "bg-muted", text: "text-muted-foreground" },
};
