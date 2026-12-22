export type MarketplaceAdsCampaignType =
  | "PRODUCT_MANUAL"
  | "PRODUCT_AUTO"
  | "ITEM_GMV_MAX"
  | "SHOP_GMV_MAX"
  | "UNKNOWN";

export type MarketplaceAdsAttribution = "DIRECT_BROAD_INCLUSIVE";
export type MarketplaceAdsPermissionStatus =
  "pending" | "verified" | "partial" | "denied";

export interface MarketplaceAdsCoverage extends Record<string, boolean> {
  accountDaily: boolean;
  accountHourly: boolean;
  campaigns: boolean;
  campaignHourly: boolean;
  gmsCampaign: boolean;
  gmsItem: boolean;
  auxiliary: boolean;
}

export type MarketplaceAdsCoverageCapability = keyof MarketplaceAdsCoverage;

export function marketplaceAdsCoverageAllows(
  permissionStatus: string,
  coverage: unknown,
  capability: MarketplaceAdsCoverageCapability,
): boolean {
  if (permissionStatus === "verified") return true;
  if (permissionStatus !== "partial" || !isMarketplaceAdsCoverage(coverage)) {
    return false;
  }
  return coverage[capability];
}

export function isMarketplaceAdsCoverage(
  value: unknown,
): value is MarketplaceAdsCoverage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return [
    "accountDaily",
    "accountHourly",
    "campaigns",
    "campaignHourly",
    "gmsCampaign",
    "gmsItem",
    "auxiliary",
  ].every((key) => typeof candidate[key] === "boolean");
}

export interface MarketplaceAdsOAuthExchangeContext {
  marketplaceAccountId: string;
  shopId: string;
}

export interface MarketplaceAdsConnectionStatus {
  marketplaceAccountId: string;
  externalShopId: string;
  isActive: boolean;
  tokenStatus: string;
  permissionStatus: MarketplaceAdsPermissionStatus;
  tokenExpiresAt: Date;
}

export interface MarketplaceAdsDateRange {
  /** Inclusive civil day in yyyy-MM-dd format. */
  dateFrom: string;
  /** Inclusive civil day in yyyy-MM-dd format. */
  dateTo: string;
}

export interface MarketplaceAdsMetricValues {
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  /** Provider metric named cpc/cost_per_conversion by Shopee. */
  costPerConversion: number | null;
  directGmv: number | null;
  /** Broad attribution includes direct attribution. */
  broadGmv: number | null;
  directOrders: number | null;
  /** Broad attribution includes direct attribution. */
  broadOrders: number | null;
  directItemsSold: number | null;
  /** Broad attribution includes direct attribution. */
  broadItemsSold: number | null;
  availability: MarketplaceAdsMetricAvailability;
  attribution?: MarketplaceAdsAttribution;
}

export interface MarketplaceAdsMetricAvailability extends Record<
  string,
  boolean
> {
  spend: boolean;
  impressions: boolean;
  clicks: boolean;
  ctr: boolean;
  directGmv: boolean;
  broadGmv: boolean;
  directOrders: boolean;
  broadOrders: boolean;
  directItemsSold: boolean;
  broadItemsSold: boolean;
  costPerConversion: boolean;
}

export interface MarketplaceAdsDailyPerformance extends MarketplaceAdsMetricValues {
  dayKey: string;
}

export interface MarketplaceAdsHourlyPerformance extends MarketplaceAdsDailyPerformance {
  /** Incremental value for this hour bucket, never a cumulative total. */
  hour: number;
}

export interface MarketplaceAdsCampaignIdentity {
  campaignId: string;
  campaignType: MarketplaceAdsCampaignType;
  status: string | null;
  name: string | null;
}

export interface MarketplaceAdsCampaignSetting extends MarketplaceAdsCampaignIdentity {
  name: string;
  status: string;
  strategy: string | null;
  budget: number | null;
  itemIds: string[];
  roasTarget: number | null;
}

export interface MarketplaceAdsCampaignDailyPerformance
  extends MarketplaceAdsDailyPerformance, MarketplaceAdsCampaignIdentity {}

export interface MarketplaceAdsCampaignHourlyPerformance
  extends MarketplaceAdsHourlyPerformance, MarketplaceAdsCampaignIdentity {}

export interface MarketplaceAdsGmsCampaignPerformance
  extends MarketplaceAdsMetricValues, MarketplaceAdsCampaignIdentity {
  dayKey: string | null;
}

export interface MarketplaceAdsGmsItemPerformance
  extends MarketplaceAdsMetricValues, MarketplaceAdsCampaignIdentity {
  dayKey: string;
  itemId: string;
}

export interface MarketplaceAdsCampaignIdPage {
  campaignIds: string[];
  hasNextPage: boolean;
  nextOffset: number | null;
}

export interface MarketplaceAdsGmsItemPerformancePage {
  rows: MarketplaceAdsGmsItemPerformance[];
  total: number | null;
  hasNextPage: boolean;
  nextOffset: number | null;
}

export interface MarketplaceAdsGmsDeletedItemsPage {
  campaignId: string | null;
  itemIds: string[];
  total: number | null;
  hasNextPage: boolean;
  nextOffset: number | null;
}

export interface MarketplaceAdsBalance {
  totalBalance: number | null;
  dataTimestamp: number | null;
}

export interface MarketplaceAdsShopToggleInfo {
  autoTopUp: boolean | null;
  campaignSurge: boolean | null;
  dataTimestamp: number | null;
}

export interface MarketplaceAdsFacilShopRate {
  rate: number | null;
  updatedAtTimestamp: number | null;
}

export interface MarketplaceAdsGmsEligibility {
  eligible: boolean;
  reason: string | null;
}

export interface MarketplaceAdsKeywordRecommendation {
  keyword: string;
  qualityScore: number | null;
  searchVolume: number | null;
  suggestedBid: number | null;
}

export interface MarketplaceAdsRecommendedKeywords {
  itemId: string;
  inputKeyword: string | null;
  keywords: MarketplaceAdsKeywordRecommendation[];
}

export interface MarketplaceAdsRecommendedItem {
  itemId: string;
  statuses: string[];
  tags: string[];
  ongoingAdTypes: string[];
}

export interface MarketplaceAdsBudgetSuggestion {
  recommendedBudget: number | null;
  minimumBudget: number | null;
  maximumBudget: number | null;
}

export interface MarketplaceAdsRoiTargetPoint {
  value: number | null;
  percentile: number | null;
}

export interface MarketplaceAdsRecommendedRoiTarget {
  lowerBound: MarketplaceAdsRoiTargetPoint | null;
  exact: MarketplaceAdsRoiTargetPoint | null;
  upperBound: MarketplaceAdsRoiTargetPoint | null;
}

export interface IMarketplaceAdsIntegration {
  isConfigured(): boolean;
  getAuthorizationUrl(state: string): string;
  exchangeCodeForTokens(
    code: string,
    context: MarketplaceAdsOAuthExchangeContext,
  ): Promise<MarketplaceAdsConnectionStatus>;
  getValidToken(marketplaceAccountId: string): Promise<string>;
  refreshAccessToken(marketplaceAccountId: string): Promise<string>;

  getAccountDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsDailyPerformance[]>;
  getAccountHourlyPerformance(
    marketplaceAccountId: string,
    params: { performanceDate: string },
  ): Promise<MarketplaceAdsHourlyPerformance[]>;
  listCampaignIds(
    marketplaceAccountId: string,
    params: {
      adType?: "all" | "auto" | "manual";
      offset?: number;
      limit?: number;
    },
  ): Promise<MarketplaceAdsCampaignIdPage>;
  getCampaignSettings(
    marketplaceAccountId: string,
    params: { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignSetting[]>;
  getCampaignDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignDailyPerformance[]>;
  getCampaignHourlyPerformance(
    marketplaceAccountId: string,
    params: { campaignIds: string[]; performanceDate: string },
  ): Promise<MarketplaceAdsCampaignHourlyPerformance[]>;
  getGmsCampaignPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsGmsCampaignPerformance[]>;
  getGmsItemPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { offset?: number; limit?: number },
  ): Promise<MarketplaceAdsGmsItemPerformancePage>;
  listGmsDeletedItems(
    marketplaceAccountId: string,
    params?: { offset?: number; limit?: number },
  ): Promise<MarketplaceAdsGmsDeletedItemsPage>;
  getBalance(marketplaceAccountId: string): Promise<MarketplaceAdsBalance>;
  getShopToggleInfo(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsShopToggleInfo>;
  getAdsFacilShopRate(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsFacilShopRate>;
  checkGmsEligibility(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsGmsEligibility>;
  getRecommendedKeywords(
    marketplaceAccountId: string,
    params: { itemId: string; inputKeyword?: string },
  ): Promise<MarketplaceAdsRecommendedKeywords>;
  getRecommendedItems(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsRecommendedItem[]>;
  getBudgetSuggestion(
    marketplaceAccountId: string,
    params: {
      biddingMethod: string;
      campaignPlacement: string;
      productSelection: string;
      referenceId: string;
      itemId?: string;
      discoveryAdsLocationNames?: string[];
      enhancedCpc?: boolean;
      roasTarget?: number;
    },
  ): Promise<MarketplaceAdsBudgetSuggestion>;
  getRecommendedRoiTarget(
    marketplaceAccountId: string,
    params: { itemId: string; referenceId: string },
  ): Promise<MarketplaceAdsRecommendedRoiTarget>;
}
