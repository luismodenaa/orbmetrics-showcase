import { Marketplace } from "@prisma/client";
import { DashboardPeriod } from "../../dashboard-analytics/interfaces/i-dashboard.service";

// ─── Filters ──────────────────────────────────────────────────────────────────

export interface AdsFilters {
  companyId?: string;
  marketplace?: Marketplace;
  /** Filter by a specific connected account — takes priority over marketplace */
  marketplaceAccountId?: string;
  /** Resolved accountIds — populated by AdsService via MarketplaceAccountScopeService */
  accountIds?: string[];
  period?: DashboardPeriod;
  timezone?: string;
  dateFrom?: string;  // YYYY-MM-DD
  dateTo?: string;    // YYYY-MM-DD
}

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

export type AdsMetricAvailabilityStatus =
  | "available"
  | "unavailable"
  | "partial"
  | "derived";

export type AdsAttributionModel =
  | "DIRECT_INDIRECT_ADDITIVE"
  | "DIRECT_BROAD_INCLUSIVE";

export interface AdsResponseMeta {
  dataThrough: string | null;
  freshness: "current" | "partial" | "unavailable";
  coverage: {
    expectedAccounts: number;
    successfulAccounts: number;
    failedAccounts: number;
    unsupportedAccounts: number;
  };
  metricAvailability: Partial<
    Record<AdsMetricKey, AdsMetricAvailabilityStatus>
  >;
  attributionModels: AdsAttributionModel[];
}

// ─── Health ───────────────────────────────────────────────────────────────────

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
export type AdsCampaignStructureType = "INDIVIDUAL" | "GROUP" | "UNKNOWN";

export function computeCampaignHealth(
  acos: number,
  acosTarget: number | null,
  roasTarget: number | null = null,
): CampaignHealth {
  const acosThreshold =
    acosTarget != null && acosTarget > 0
      ? acosTarget
      : roasTarget != null && roasTarget > 0
        ? (1 / roasTarget) * 100
        : null;
  if (acosThreshold === null) return null;
  const ratio = acos / acosThreshold;

  if (ratio <= 0.8) return "excellent";
  if (ratio <= 1) return "good";
  if (ratio <= 1.2) return "warning";
  return "critical";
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
  date: string;       // "YYYY-MM-DD"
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
  meta: AdsResponseMeta;
  marketplace: Marketplace | null;
  marketplaceAccountId: string | null;
  metricAvailability: AdsResponseMeta["metricAvailability"];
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
  meta: AdsResponseMeta;
  marketplace: Marketplace | null;
  marketplaceAccountId: string | null;
  metricAvailability: AdsResponseMeta["metricAvailability"];
  attributionModels: AdsAttributionModel[];
  kpis: Pick<AdsKpis, "adSpend" | "totalAmount">;
  chartData: Array<Pick<AdsChartPoint, "date" | "adSpend" | "totalAmount">>;
}

export interface AdsFullOverviewResponse extends AdsOverviewResponse {
  accessLevel: "FULL";
}

// ─── Campaigns ───────────────────────────────────────────────────────────────

export interface AdsCampaignRow {
  campaignId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  campaignType: string | null;
  structureType: AdsCampaignStructureType | null;
  linkedItemsQuantity: number | null;
  metricAvailability: AdsResponseMeta["metricAvailability"];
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
  organicUnitsAmount: number;
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  advertisingItemsQuantity: number;
  cvr: number;
  sov: number;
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
  meta: AdsResponseMeta;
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

export interface AdsGoalDto {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  acosTarget: number | null;
  roasTarget: number | null;
  tacosTarget: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdsCampaignGoalDto {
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
  accountGoals: AdsGoalDto[];
  campaignGoals: AdsCampaignGoalDto[];
}

// ─── Campaign Detail ─────────────────────────────────────────────────────────

export interface AdsCampaignDetailResponse {
  meta: AdsResponseMeta;
  hasDataInPeriod: boolean;
  campaign: {
    campaignId: string;
    marketplaceAccountId: string;
    marketplace: Marketplace;
    campaignType: string | null;
    structureType: AdsCampaignStructureType | null;
    linkedItemsQuantity: number | null;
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
    organicUnitsAmount: number;
    unitsAds: number;
    unitsOrganic: number;
    sov: number;
  };
  chartData: AdsChartPoint[];
  items: AdsItemRow[];
}

// ─── Items ────────────────────────────────────────────────────────────────────

export interface AdsItemRow {
  itemId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  campaignType: string | null;
  metricAvailability: AdsResponseMeta["metricAvailability"];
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
  organicUnitsQuantity: number;
  productCost: number;
  fees: number | null;
  shipping: number | null;
  accountTax: number | null;
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  organicUnitsAmount: number;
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
  totalOrganicAmount: number;
  avgRoas: number;
  avgAcos: number;
  netProfit: number | null;
  netMargin: number | null;
  radar: AdsItemRadarSummary;
}

export interface AdsItemsResponse {
  meta: AdsResponseMeta;
  items: AdsItemRow[];
  total: number;
  summary: AdsItemsSummary;
}

// ─── Live Cost ──────────────────────────────────────────────────────────────

export interface AdsLiveCostPoint {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  amount: number;
  currency: string;
  capturedAt: string;
  sourceDate: string;
  sourceMetricFamily?: string;
  coverage?: "complete" | "partial" | "unknown";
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

export interface AdsLiveCostBreakdown {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  amount: number;
  currency: string;
}

export interface AdsLiveCostSeriesPoint {
  bucketStart: string;
  amount: number;
  currency: string;
  breakdown: AdsLiveCostBreakdown[];
}

export interface AdsLiveCostResponse {
  mode: "intraday_cumulative";
  hasData: boolean;
  amount: number | null;
  currency: string | null;
  capturedAt: string | null;
  sourceDate: string | null;
  isStale: boolean;
  freshness: AdsLiveCostFreshness;
  coverage: AdsLiveCostCoverage;
  updateIntervalMinutes: number;
  disclaimer: string;
  history: AdsLiveCostPoint[];
  series: AdsLiveCostSeriesPoint[];
  currencyBreakdown: AdsLiveCostCurrencyBreakdown[];
}

// ─── Empty state ─────────────────────────────────────────────────────────────

export interface AdsEmptyResponse {
  noAds: true;
  accessLevel: "BASIC" | "FULL";
}

export type AdsOverviewResult =
  | AdsBasicOverviewResponse
  | AdsFullOverviewResponse
  | AdsEmptyResponse;
