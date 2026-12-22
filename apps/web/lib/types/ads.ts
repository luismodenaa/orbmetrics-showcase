export type CampaignHealth = "excellent" | "good" | "warning" | "critical" | null;
export type AdsGoalSource = "campaign" | "account" | "marketplace" | "none";
export type AdsGoalStatus = "inside" | "near_limit" | "outside" | "no_goal";
export type AdsDecisionBucket =
  | "ready_to_scale"
  | "outside_goal"
  | "subinvested"
  | "monitor"
  | "paused"
  | "no_goal";
export type AdsDataQuality = "enough_data" | "low_volume" | "no_sales" | "no_goal";
export type AdsCampaignType =
  | "PRODUCT_MANUAL"
  | "PRODUCT_AUTO"
  | "ITEM_GMV_MAX"
  | "SHOP_GMV_MAX"
  | "UNKNOWN";
export type AdsCampaignStructureType = "INDIVIDUAL" | "GROUP" | "UNKNOWN";
export type AdsMetricAvailabilityStatus =
  | "available"
  | "unavailable"
  | "partial"
  | "derived";
export type AdsMetricKey =
  | "adSpend"
  | "impressions"
  | "clicks"
  | "ctr"
  | "cpc"
  | "acos"
  | "roas"
  | "cvr"
  | "totalAttributedRevenue"
  | "directGmv"
  | "broadGmv"
  | "indirectAmount"
  | "attributedOrders"
  | "attributedItemsSold"
  | "organicUnits"
  | "organicRevenue"
  | "sov"
  | "financials";
export type AdsMetricAvailability = Partial<
  Record<AdsMetricKey, AdsMetricAvailabilityStatus>
>;
export type AdsAttributionModel =
  | "DIRECT_INDIRECT_ADDITIVE"
  | "DIRECT_BROAD_INCLUSIVE";

export function getAdsCampaignIdentity(
  marketplaceAccountId: string,
  campaignId: string,
): string {
  return `${marketplaceAccountId}:${campaignId}`;
}

// ─── Overview ────────────────────────────────────────────────────────────────

export interface AdsKpis {
  adSpend: number;
  totalAmount: number;
  grossRevenue: number;
  roas: number;
  acos: number;
  tacos: number | null;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  organicUnitsAmount: number | null;
  unitsAds: number;
  unitsOrganic: number | null;
  unitsTotal: number | null;
  conversionRate: number;
  cacAds: number | null;
  cacTotal: number | null;
  sov: number | null;
}

export interface AdsChartPoint {
  date: string;
  adSpend: number;
  totalAmount: number;
  organicUnitsAmount: number | null;
}

export interface AdsAlert {
  type: "critical" | "warning";
  message: string;
  count: number;
}

export interface AdsOverviewResponse {
  accessLevel: "FULL";
  marketplace: string | null;
  marketplaceAccountId: string | null;
  metricAvailability: AdsMetricAvailability;
  attributionModels: AdsAttributionModel[];
  kpis: AdsKpis;
  tacosGoal: {
    marketplaceAccountId: string | null;
    target: number | null;
    status: AdsGoalStatus;
  };
  chartData: AdsChartPoint[];
  alerts: AdsAlert[];
  salesBreakdown: {
    adsAmount: number;
    organicWithAds: number | null;
    organicWithoutAds: number | null;
  };
}

export interface AdsBasicOverviewResponse {
  accessLevel: "BASIC";
  marketplace: string | null;
  marketplaceAccountId: string | null;
  metricAvailability: AdsMetricAvailability;
  attributionModels: AdsAttributionModel[];
  kpis: Pick<AdsKpis, "adSpend" | "totalAmount">;
  chartData: Array<Pick<AdsChartPoint, "date" | "adSpend" | "totalAmount">>;
}

// ─── Campaigns ───────────────────────────────────────────────────────────────

export interface AdsCampaignRow {
  campaignId: string;
  marketplaceAccountId: string;
  marketplace: string;
  campaignType: AdsCampaignType;
  structureType: AdsCampaignStructureType | null;
  linkedItemsQuantity: number | null;
  metricAvailability: AdsMetricAvailability;
  attributionModels: AdsAttributionModel[];
  campaignName: string;
  status: string;
  health: CampaignHealth;
  adSpend: number;
  totalAmount: number;
  roas: number;
  acos: number;
  acosTarget: number | null;
  clicks: number;
  unitsQuantity: number;
  strategy: string | null;
  budget: number | null;
  roasTarget: number | null;
  organicUnitsAmount: number | null;
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  advertisingItemsQuantity: number;
  cvr: number;
  sov: number | null;
  effectiveTargets: AdsEffectiveTargets;
  goalStatus: AdsGoalStatus;
  decisionBucket: AdsDecisionBucket;
  priorityScore: number;
  goalDeviationPercent: number;
  saleDays: number;
  spendWithoutRevenue: number;
  dataQuality: AdsDataQuality;
  recommendation: string;
}

export interface AdsEffectiveTargets {
  acosTarget: number | null;
  roasTarget: number | null;
  acosSource: AdsGoalSource;
  roasSource: AdsGoalSource;
}

export interface AdsGoalRadarSummary {
  acosTarget: number | null;
  roasTarget: number | null;
  avgAcos: number;
  avgRoas: number;
  insideCount: number;
  nearLimitCount: number;
  outsideCount: number;
  noGoalCount: number;
  pausedCount: number;
}

export interface AdsCampaignDecisionSummary {
  count: number;
  adSpend: number;
  totalAmount: number;
  estimatedGrowth: number;
}

export interface AdsOutsideGoalSummary {
  count: number;
  adSpend: number;
  totalAmount: number;
  avgDeviationPercent: number;
}

export interface AdsPotentialSavingsSummary {
  amount: number;
  campaignsCount: number;
  profitabilityImpactPercent: number;
}

export interface AdsOrbScoreSummary {
  score: number;
  level: "Elite" | "Forte" | "Atenção" | "Crítico";
}

export interface AdsDiagnosticInsight {
  type: "success" | "growth" | "warning" | "savings" | "info";
  message: string;
  count?: number;
}

export interface AdsCampaignsResponse {
  campaigns: AdsCampaignRow[];
  total: number;
  summary: {
    activeCampaigns: number;
    totalAdSpend: number;
    avgRoas: number;
    avgAcos: number;
    healthyCampaigns: number;
    criticalCampaigns: number;
    radar: AdsGoalRadarSummary;
    readyToScale: AdsCampaignDecisionSummary;
    outsideGoal: AdsOutsideGoalSummary;
    potentialSavings: AdsPotentialSavingsSummary;
    subinvested: AdsCampaignDecisionSummary;
    orbScore: AdsOrbScoreSummary;
    diagnostics: AdsDiagnosticInsight[];
  };
}

// ─── Goals ───────────────────────────────────────────────────────────────────

export interface AdsGoal {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  acosTarget: number | null;
  roasTarget: number | null;
  tacosTarget: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdsCampaignGoal {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  acosTarget: number | null;
  roasTarget: number | null;
  createdAt: string;
  updatedAt: string;
  campaignId: string;
  campaignName: string | null;
}

export interface AdsGoalsResponse {
  accountGoals: AdsGoal[];
  campaignGoals: AdsCampaignGoal[];
}

// ─── Campaign Detail ─────────────────────────────────────────────────────────

export interface AdsCampaignDetailResponse {
  hasDataInPeriod: boolean;
  marketplace: string;
  marketplaceAccountId: string;
  metricAvailability: AdsMetricAvailability;
  attributionModels: AdsAttributionModel[];
  campaign: {
    campaignId: string;
    marketplaceAccountId: string;
    marketplace: string;
    campaignType: AdsCampaignType;
    structureType: AdsCampaignStructureType | null;
    linkedItemsQuantity: number | null;
    metricAvailability: AdsMetricAvailability;
    attributionModels: AdsAttributionModel[];
    campaignName: string;
    status: string;
    health: CampaignHealth;
    acosTarget: number | null;
    strategy: string | null;
    roasTarget: number | null;
  };
  kpis: {
    adSpend: number;
    totalAmount: number;
    roas: number;
    acos: number;
    clicks: number;
    prints: number;
    ctr: number;
    cpc: number;
    organicUnitsAmount: number | null;
    unitsAds: number;
    unitsOrganic: number | null;
    sov: number | null;
  };
  chartData: AdsChartPoint[];
  items: AdsItemRow[];
}

// ─── Items ────────────────────────────────────────────────────────────────────

export interface AdsItemRow {
  itemId: string;
  marketplaceAccountId: string;
  marketplace: string;
  campaignType: AdsCampaignType;
  metricAvailability: AdsMetricAvailability;
  attributionModels: AdsAttributionModel[];
  title: string;
  thumbnail: string | null;
  campaignId: string;
  status: string;
  health: CampaignHealth;
  cost: number | null;
  adSpend: number;
  totalAmount: number;
  roas: number;
  acos: number;
  clicks: number;
  unitsQuantity: number;
  organicUnitsQuantity: number | null;
  productCost: number;
  fees: number | null;
  shipping: number | null;
  accountTax: number | null;
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  organicUnitsAmount: number | null;
  campaignName: string;
  acosTarget: number | null;
  roasTarget: number | null;
  effectiveTargets: AdsEffectiveTargets;
  goalStatus: AdsGoalStatus;
  decisionBucket: AdsDecisionBucket;
  priorityScore: number;
  goalDeviationPercent: number;
  saleDays: number;
  spendWithoutRevenue: number;
  dataQuality: AdsDataQuality;
  recommendation: string;
}

export interface AdsItemRadarSummary extends AdsGoalRadarSummary {
  criticalCount: number;
  attentionCount: number;
  insideGoalCount: number;
  scaleOpportunityCount: number;
  highPerformanceCount: number;
}

export interface AdsItemsSummary {
  activeItems: number;
  totalAdSpend: number;
  totalAmount: number;
  totalOrganicAmount: number | null;
  avgRoas: number;
  avgAcos: number;
  netProfit: number | null;
  netMargin: number | null;
  radar: AdsItemRadarSummary;
}

export interface AdsItemsResponse {
  items: AdsItemRow[];
  total: number;
  summary: AdsItemsSummary;
}

// ─── Live Cost ──────────────────────────────────────────────────────────────

export interface AdsLiveCostBreakdown {
  marketplaceAccountId: string | null;
  marketplace: string | null;
  amount: number;
  currency: string;
}

export interface AdsLiveCostPoint {
  bucketStart: string;
  amount: number | null;
  currency: string | null;
  breakdown: AdsLiveCostBreakdown[];
}

export type AdsLiveCostFreshness =
  | "current"
  | "stale"
  | "partial"
  | "unavailable";

export interface AdsLiveCostCoverage {
  expectedAccounts: number;
  successfulAccounts: number;
  failedAccounts: number;
  unsupportedAccounts: number;
}

export interface AdsLiveCostCurrencyBreakdown {
  currency: string;
  amount: number;
  accountCount: number;
}

export interface AdsLiveCostResponse {
  mode: "intraday_cumulative";
  hasData: boolean;
  amount: number | null;
  currency: string | null;
  capturedAt: string | null;
  sourceDate: string | null;
  freshness: AdsLiveCostFreshness;
  coverage: AdsLiveCostCoverage;
  updateIntervalMinutes: number;
  disclaimer: string;
  history: AdsLiveCostPoint[];
  currencyBreakdown: AdsLiveCostCurrencyBreakdown[];
}

// ─── Empty state ─────────────────────────────────────────────────────────────

export interface AdsEmptyResponse {
  noAds: true;
  accessLevel: "BASIC" | "FULL";
}

export type AdsOverviewResult =
  | AdsOverviewResponse
  | AdsBasicOverviewResponse
  | AdsEmptyResponse;

export function isAdsEmpty(r: AdsOverviewResult): r is AdsEmptyResponse {
  return (r as AdsEmptyResponse).noAds === true;
}

export function isAdsBasic(
  result: AdsOverviewResult,
): result is AdsBasicOverviewResponse {
  return !isAdsEmpty(result) && result.accessLevel === "BASIC";
}
