import { cookies } from "next/headers";
import type {
  AdsOverviewResponse,
  AdsOverviewResult,
  AdsCampaignsResponse,
  AdsCampaignRow,
  AdsCampaignDetailResponse,
  AdsItemsResponse,
  AdsItemRow,
  AdsLiveCostResponse,
  AdsEffectiveTargets,
  AdsGoal,
  AdsCampaignGoal,
  AdsGoalsResponse,
  AdsAttributionModel,
  AdsCampaignType,
  AdsLiveCostBreakdown,
  AdsLiveCostCurrencyBreakdown,
  AdsLiveCostFreshness,
  AdsLiveCostPoint,
  AdsMetricAvailability,
  AdsMetricAvailabilityStatus,
  AdsMetricKey,
} from "@/lib/types/ads";

const API_URL = process.env.BACKEND_URL ?? "http://localhost:3333";

async function getToken(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.get("orbmetrics_token")?.value ?? "";
}

export interface AdsQueryParams {
  companyId?: string;
  period?: string;
  marketplace?: string;
  dateFrom?: string;
  dateTo?: string;
  campaignId?: string;
  marketplaceAccountId?: string;
}

function buildQuery(params: AdsQueryParams): string {
  const q = new URLSearchParams();
  if (params.companyId) q.set("companyId", params.companyId);
  if (params.period) q.set("period", params.period);
  if (params.marketplace) q.set("marketplace", params.marketplace);
  if (params.dateFrom) q.set("dateFrom", params.dateFrom);
  if (params.dateTo) q.set("dateTo", params.dateTo);
  if (params.campaignId) q.set("campaignId", params.campaignId);
  if (params.marketplaceAccountId) q.set("marketplaceAccountId", params.marketplaceAccountId);
  return q.toString() ? `?${q.toString()}` : "";
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value !== null && typeof value === "object" ? (value as UnknownRecord) : {};
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const ADS_METRIC_KEYS: readonly AdsMetricKey[] = [
  "adSpend",
  "impressions",
  "clicks",
  "ctr",
  "cpc",
  "acos",
  "roas",
  "cvr",
  "totalAttributedRevenue",
  "directGmv",
  "broadGmv",
  "indirectAmount",
  "attributedOrders",
  "attributedItemsSold",
  "organicUnits",
  "organicRevenue",
  "sov",
  "financials",
];

function asMarketplace(value: unknown): string {
  return asString(value, "MERCADO_LIVRE");
}

function asCampaignType(value: unknown): AdsCampaignType {
  return value === "PRODUCT_MANUAL" ||
    value === "PRODUCT_AUTO" ||
    value === "ITEM_GMV_MAX" ||
    value === "SHOP_GMV_MAX"
    ? value
    : "UNKNOWN";
}

function asCampaignStructureType(
  value: unknown,
): AdsCampaignRow["structureType"] {
  return value === "INDIVIDUAL" || value === "GROUP" || value === "UNKNOWN"
    ? value
    : null;
}

function asAvailabilityStatus(value: unknown): AdsMetricAvailabilityStatus | null {
  return value === "available" ||
    value === "unavailable" ||
    value === "partial" ||
    value === "derived"
    ? value
    : null;
}

function normalizeMetricAvailability(value: unknown): AdsMetricAvailability {
  const source = asRecord(value);
  const result: AdsMetricAvailability = {};
  for (const key of ADS_METRIC_KEYS) {
    const status = asAvailabilityStatus(source[key]);
    if (status) result[key] = status;
  }
  return result;
}

function normalizeAttributionModels(value: unknown): AdsAttributionModel[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (model): model is AdsAttributionModel =>
      model === "DIRECT_INDIRECT_ADDITIVE" || model === "DIRECT_BROAD_INCLUSIVE",
  );
}

export function isAdsMetricAvailable(
  availability: AdsMetricAvailability,
  key: AdsMetricKey,
  marketplace: string | null,
): boolean {
  const status = availability[key];
  if (status) return status !== "unavailable";
  return marketplace === null || marketplace === "MERCADO_LIVRE";
}

function normalizeProviderMetric(
  value: unknown,
  availability: AdsMetricAvailability,
  key: AdsMetricKey,
  marketplace: string | null,
): number | null {
  return isAdsMetricAvailable(availability, key, marketplace)
    ? asNullableNumber(value)
    : null;
}

function asGoalSource(value: unknown): AdsEffectiveTargets["acosSource"] {
  return value === "campaign" || value === "account" || value === "marketplace" || value === "none"
    ? value
    : "none";
}

function asGoalStatus(value: unknown): AdsCampaignRow["goalStatus"] {
  return value === "inside" || value === "near_limit" || value === "outside" || value === "no_goal"
    ? value
    : "no_goal";
}

function asDecisionBucket(value: unknown): AdsCampaignRow["decisionBucket"] {
  return value === "ready_to_scale" ||
    value === "outside_goal" ||
    value === "subinvested" ||
    value === "monitor" ||
    value === "paused" ||
    value === "no_goal"
    ? value
    : "monitor";
}

function asDataQuality(value: unknown): AdsCampaignRow["dataQuality"] {
  return value === "enough_data" ||
    value === "low_volume" ||
    value === "no_sales" ||
    value === "no_goal"
    ? value
    : "no_goal";
}

function normalizeEffectiveTargets(value: unknown, row: UnknownRecord): AdsEffectiveTargets {
  const targets = asRecord(value);
  const acosTarget = asNullableNumber(targets.acosTarget) ?? asNullableNumber(row.acosTarget);
  const roasTarget = asNullableNumber(targets.roasTarget) ?? asNullableNumber(row.roasTarget);

  return {
    acosTarget,
    roasTarget,
    acosSource: asGoalSource(targets.acosSource),
    roasSource: asGoalSource(targets.roasSource),
  };
}

function normalizeCampaignRow(
  value: unknown,
  inheritedMetricAvailability: AdsMetricAvailability = {},
  inheritedAttributionModels: AdsAttributionModel[] = [],
): AdsCampaignRow {
  const row = asRecord(value);
  const marketplace = asMarketplace(row.marketplace);
  const metricAvailability =
    row.metricAvailability === undefined
      ? inheritedMetricAvailability
      : normalizeMetricAvailability(row.metricAvailability);
  const campaignId = asString(row.campaignId);
  const campaignName = asString(row.campaignName, campaignId || "Campanha sem nome");
  const adSpend = asNumber(row.adSpend);
  const totalAmount = asNumber(row.totalAmount);
  const organicUnitsAmount = normalizeProviderMetric(
    row.organicUnitsAmount,
    metricAvailability,
    "organicRevenue",
    marketplace,
  );

  return {
    campaignId,
    marketplaceAccountId: asString(row.marketplaceAccountId),
    marketplace,
    campaignType: asCampaignType(row.campaignType),
    structureType: asCampaignStructureType(row.structureType),
    linkedItemsQuantity: asNullableNumber(row.linkedItemsQuantity),
    metricAvailability,
    attributionModels:
      row.attributionModels === undefined
        ? inheritedAttributionModels
        : normalizeAttributionModels(row.attributionModels),
    campaignName,
    status: asString(row.status, "paused"),
    health:
      row.health === "excellent" ||
      row.health === "good" ||
      row.health === "warning" ||
      row.health === "critical"
        ? row.health
        : null,
    adSpend,
    totalAmount,
    roas: asNumber(row.roas),
    acos: asNumber(row.acos),
    acosTarget: asNullableNumber(row.acosTarget),
    clicks: asNumber(row.clicks),
    unitsQuantity: asNumber(row.unitsQuantity),
    strategy: asString(row.strategy, "") || null,
    budget: asNullableNumber(row.budget),
    roasTarget: asNullableNumber(row.roasTarget),
    organicUnitsAmount,
    netProfit: normalizeProviderMetric(
      row.netProfit,
      metricAvailability,
      "financials",
      marketplace,
    ),
    netMargin: normalizeProviderMetric(
      row.netMargin,
      metricAvailability,
      "financials",
      marketplace,
    ),
    missingCost: row.missingCost === true,
    advertisingItemsQuantity: asNumber(row.advertisingItemsQuantity),
    cvr: asNumber(row.cvr),
    sov: normalizeProviderMetric(row.sov, metricAvailability, "sov", marketplace),
    effectiveTargets: normalizeEffectiveTargets(row.effectiveTargets, row),
    goalStatus: asGoalStatus(row.goalStatus),
    decisionBucket: asDecisionBucket(row.decisionBucket),
    priorityScore: asNumber(row.priorityScore),
    goalDeviationPercent: asNumber(row.goalDeviationPercent),
    saleDays: asNumber(row.saleDays),
    spendWithoutRevenue: asNumber(row.spendWithoutRevenue),
    dataQuality: asDataQuality(row.dataQuality),
    recommendation: asString(row.recommendation),
  };
}

export function normalizeOverviewResult(payload: unknown): AdsOverviewResult {
  const data = asRecord(payload);
  const meta = asRecord(data.meta);
  const marketplaceValue = asString(data.marketplace, "") || null;
  const marketplace = marketplaceValue ?? "MERCADO_LIVRE";
  const marketplaceAccountId = asString(data.marketplaceAccountId, "") || null;
  const metricAvailability = normalizeMetricAvailability(
    data.metricAvailability ?? meta.metricAvailability,
  );
  const attributionModels = normalizeAttributionModels(
    data.attributionModels ?? meta.attributionModels,
  );
  const accessLevel = data.accessLevel === "BASIC" ? "BASIC" : "FULL";
  if (data.noAds === true) return { noAds: true, accessLevel };

  const kpis = asRecord(data.kpis);
  if (accessLevel === "BASIC") {
    return {
      accessLevel,
      marketplace,
      marketplaceAccountId,
      metricAvailability,
      attributionModels,
      kpis: {
        adSpend: asNumber(kpis.adSpend),
        totalAmount: asNumber(kpis.totalAmount),
      },
      chartData: Array.isArray(data.chartData)
        ? data.chartData.map((point) => {
            const row = asRecord(point);
            return {
              date: asString(row.date),
              adSpend: asNumber(row.adSpend),
              totalAmount: asNumber(row.totalAmount),
            };
          })
        : [],
    };
  }

  const tacosGoal = asRecord(data.tacosGoal);
  const salesBreakdown = asRecord(data.salesBreakdown);
  const adsAmount = asNumber(salesBreakdown.adsAmount, asNumber(kpis.totalAmount));
  const organicWithAds =
    normalizeProviderMetric(
      salesBreakdown.organicWithAds,
      metricAvailability,
      "organicRevenue",
      marketplace,
    ) ??
    normalizeProviderMetric(
      kpis.organicUnitsAmount,
      metricAvailability,
      "organicRevenue",
      marketplace,
    );
  const organicWithoutAds = normalizeProviderMetric(
    salesBreakdown.organicWithoutAds,
    metricAvailability,
    "organicRevenue",
    marketplace,
  );
  const grossRevenue = asNumber(
    kpis.grossRevenue,
    organicWithAds !== null && organicWithoutAds !== null
      ? adsAmount + organicWithAds + organicWithoutAds
      : adsAmount,
  );
  const unitsAds = asNumber(kpis.unitsAds);
  const unitsOrganic = normalizeProviderMetric(
    kpis.unitsOrganic,
    metricAvailability,
    "organicUnits",
    marketplace,
  );
  const unitsTotal = unitsOrganic === null
    ? null
    : asNullableNumber(kpis.unitsTotal) ?? unitsAds + unitsOrganic;
  const adSpend = asNumber(kpis.adSpend);
  const clicks = asNumber(kpis.clicks);

  return {
    accessLevel,
    marketplace,
    marketplaceAccountId,
    metricAvailability,
    attributionModels,
    kpis: {
      adSpend,
      totalAmount: asNumber(kpis.totalAmount),
      grossRevenue,
      roas: asNumber(kpis.roas),
      acos: asNumber(kpis.acos),
      tacos: asNullableNumber(kpis.tacos),
      clicks,
      prints: asNumber(kpis.prints),
      ctr: asNumber(kpis.ctr),
      cpc: asNumber(kpis.cpc),
      organicUnitsAmount: normalizeProviderMetric(
        kpis.organicUnitsAmount,
        metricAvailability,
        "organicRevenue",
        marketplace,
      ),
      unitsAds,
      unitsOrganic,
      unitsTotal,
      conversionRate: asNumber(
        kpis.conversionRate,
        clicks > 0 ? (unitsAds / clicks) * 100 : 0,
      ),
      cacAds: asNullableNumber(kpis.cacAds) ?? (unitsAds > 0 ? adSpend / unitsAds : null),
      cacTotal:
        asNullableNumber(kpis.cacTotal) ??
        (unitsTotal !== null && unitsTotal > 0 ? adSpend / unitsTotal : null),
      sov: normalizeProviderMetric(kpis.sov, metricAvailability, "sov", marketplace),
    },
    tacosGoal: {
      marketplaceAccountId: asString(tacosGoal.marketplaceAccountId, "") || null,
      target: asNullableNumber(tacosGoal.target),
      status: asGoalStatus(tacosGoal.status),
    },
    chartData: Array.isArray(data.chartData)
      ? data.chartData.map((point) => {
          const row = asRecord(point);
          return {
            date: asString(row.date),
            adSpend: asNumber(row.adSpend),
            totalAmount: asNumber(row.totalAmount),
            organicUnitsAmount: normalizeProviderMetric(
              row.organicUnitsAmount,
              metricAvailability,
              "organicRevenue",
              marketplace,
            ),
          };
        })
      : [],
    alerts: Array.isArray(data.alerts)
      ? data.alerts.flatMap((entry) => {
          const alert = asRecord(entry);
          const type = alert.type;
          if (type !== "critical" && type !== "warning") return [];
          return {
            type,
            message: asString(alert.message),
            count: asNumber(alert.count),
          };
        })
      : [],
    salesBreakdown: {
      adsAmount,
      organicWithAds,
      organicWithoutAds,
    },
  } satisfies AdsOverviewResponse;
}

function normalizeItemRow(
  value: unknown,
  inheritedMetricAvailability: AdsMetricAvailability = {},
  inheritedAttributionModels: AdsAttributionModel[] = [],
): AdsItemRow {
  const row = asRecord(value);
  const marketplace = asMarketplace(row.marketplace);
  const metricAvailability =
    row.metricAvailability === undefined
      ? inheritedMetricAvailability
      : normalizeMetricAvailability(row.metricAvailability);
  const itemId = asString(row.itemId);
  const title = asString(row.title, itemId || "Anúncio sem título");
  const campaignId = asString(row.campaignId);
  const adSpend = asNumber(row.adSpend);
  const totalAmount = asNumber(row.totalAmount);
  const organicUnitsAmount = normalizeProviderMetric(
    row.organicUnitsAmount,
    metricAvailability,
    "organicRevenue",
    marketplace,
  );

  return {
    itemId,
    marketplaceAccountId: asString(row.marketplaceAccountId),
    marketplace,
    campaignType: asCampaignType(row.campaignType),
    metricAvailability,
    attributionModels:
      row.attributionModels === undefined
        ? inheritedAttributionModels
        : normalizeAttributionModels(row.attributionModels),
    title,
    thumbnail: typeof row.thumbnail === "string" && row.thumbnail.length > 0 ? row.thumbnail : null,
    campaignId,
    status: asString(row.status, "active"),
    health:
      row.health === "excellent" ||
      row.health === "good" ||
      row.health === "warning" ||
      row.health === "critical"
        ? row.health
        : null,
    cost: asNullableNumber(row.cost),
    adSpend,
    totalAmount,
    roas: asNumber(row.roas),
    acos: asNumber(row.acos),
    clicks: asNumber(row.clicks),
    unitsQuantity: asNumber(row.unitsQuantity),
    organicUnitsQuantity: normalizeProviderMetric(
      row.organicUnitsQuantity,
      metricAvailability,
      "organicUnits",
      marketplace,
    ),
    productCost: asNumber(row.productCost),
    fees: normalizeProviderMetric(row.fees, metricAvailability, "financials", marketplace),
    shipping: normalizeProviderMetric(
      row.shipping,
      metricAvailability,
      "financials",
      marketplace,
    ),
    accountTax: normalizeProviderMetric(
      row.accountTax,
      metricAvailability,
      "financials",
      marketplace,
    ),
    netProfit: normalizeProviderMetric(
      row.netProfit,
      metricAvailability,
      "financials",
      marketplace,
    ),
    netMargin: normalizeProviderMetric(
      row.netMargin,
      metricAvailability,
      "financials",
      marketplace,
    ),
    missingCost: row.missingCost === true,
    organicUnitsAmount,
    campaignName: asString(row.campaignName, campaignId || "Campanha sem nome"),
    acosTarget: asNullableNumber(row.acosTarget),
    roasTarget: asNullableNumber(row.roasTarget),
    effectiveTargets: normalizeEffectiveTargets(row.effectiveTargets, row),
    goalStatus: asGoalStatus(row.goalStatus),
    decisionBucket: asDecisionBucket(row.decisionBucket),
    priorityScore: asNumber(row.priorityScore),
    goalDeviationPercent: asNumber(row.goalDeviationPercent),
    saleDays: asNumber(row.saleDays),
    spendWithoutRevenue: asNumber(row.spendWithoutRevenue),
    dataQuality: asDataQuality(row.dataQuality),
    recommendation: asString(row.recommendation),
  };
}

export function normalizeCampaignsResponse(payload: unknown): AdsCampaignsResponse {
  const data = asRecord(payload);
  const meta = asRecord(data.meta);
  const metricAvailability = normalizeMetricAvailability(meta.metricAvailability);
  const attributionModels = normalizeAttributionModels(meta.attributionModels);
  const summary = asRecord(data.summary);
  const radar = asRecord(summary.radar);
  const readyToScale = asRecord(summary.readyToScale);
  const outsideGoal = asRecord(summary.outsideGoal);
  const potentialSavings = asRecord(summary.potentialSavings);
  const subinvested = asRecord(summary.subinvested);
  const orbScore = asRecord(summary.orbScore);
  const campaigns = Array.isArray(data.campaigns)
    ? data.campaigns.map((row) =>
        normalizeCampaignRow(row, metricAvailability, attributionModels),
      )
    : [];

  return {
    campaigns,
    total: asNumber(data.total, campaigns.length),
    summary: {
      activeCampaigns: asNumber(summary.activeCampaigns),
      totalAdSpend: asNumber(summary.totalAdSpend),
      avgRoas: asNumber(summary.avgRoas),
      avgAcos: asNumber(summary.avgAcos),
      healthyCampaigns: asNumber(summary.healthyCampaigns),
      criticalCampaigns: asNumber(summary.criticalCampaigns),
      radar: {
        acosTarget: asNullableNumber(radar.acosTarget),
        roasTarget: asNullableNumber(radar.roasTarget),
        avgAcos: asNumber(radar.avgAcos, asNumber(summary.avgAcos)),
        avgRoas: asNumber(radar.avgRoas, asNumber(summary.avgRoas)),
        insideCount: asNumber(radar.insideCount),
        nearLimitCount: asNumber(radar.nearLimitCount),
        outsideCount: asNumber(radar.outsideCount),
        noGoalCount: asNumber(radar.noGoalCount),
        pausedCount: asNumber(radar.pausedCount),
      },
      readyToScale: normalizeDecisionSummary(readyToScale),
      outsideGoal: {
        count: asNumber(outsideGoal.count),
        adSpend: asNumber(outsideGoal.adSpend),
        totalAmount: asNumber(outsideGoal.totalAmount),
        avgDeviationPercent: asNumber(outsideGoal.avgDeviationPercent),
      },
      potentialSavings: {
        amount: asNumber(potentialSavings.amount),
        campaignsCount: asNumber(potentialSavings.campaignsCount),
        profitabilityImpactPercent: asNumber(potentialSavings.profitabilityImpactPercent),
      },
      subinvested: normalizeDecisionSummary(subinvested),
      orbScore: {
        score: asNumber(orbScore.score),
        level:
          orbScore.level === "Elite" ||
          orbScore.level === "Forte" ||
          orbScore.level === "Atenção" ||
          orbScore.level === "Crítico"
            ? orbScore.level
            : "Crítico",
      },
      diagnostics: Array.isArray(summary.diagnostics)
        ? summary.diagnostics.map((entry) => {
            const diagnostic = asRecord(entry);
            const type = diagnostic.type;
            return {
              type:
                type === "success" ||
                type === "growth" ||
                type === "warning" ||
                type === "savings" ||
                type === "info"
                  ? type
                  : "info",
              message: asString(diagnostic.message),
              count: asNullableNumber(diagnostic.count) ?? undefined,
            };
          })
        : [],
    },
  };
}

function normalizeDecisionSummary(value: UnknownRecord) {
  return {
    count: asNumber(value.count),
    adSpend: asNumber(value.adSpend),
    totalAmount: asNumber(value.totalAmount),
    estimatedGrowth: asNumber(value.estimatedGrowth),
  };
}

function normalizeGoal(value: unknown): AdsGoal {
  const row = asRecord(value);
  return {
    id: asString(row.id),
    userId: asString(row.userId),
    marketplaceAccountId: asString(row.marketplaceAccountId),
    acosTarget: asNullableNumber(row.acosTarget),
    roasTarget: asNullableNumber(row.roasTarget),
    tacosTarget: asNullableNumber(row.tacosTarget),
    createdAt: asString(row.createdAt),
    updatedAt: asString(row.updatedAt),
  };
}

function normalizeCampaignGoal(value: unknown): AdsCampaignGoal {
  const row = asRecord(value);
  return {
    id: asString(row.id),
    userId: asString(row.userId),
    marketplaceAccountId: asString(row.marketplaceAccountId),
    acosTarget: asNullableNumber(row.acosTarget),
    roasTarget: asNullableNumber(row.roasTarget),
    createdAt: asString(row.createdAt),
    updatedAt: asString(row.updatedAt),
    campaignId: asString(row.campaignId),
    campaignName: asString(row.campaignName, "") || null,
  };
}

function normalizeGoalsResponse(payload: unknown): AdsGoalsResponse {
  const data = asRecord(payload);
  return {
    accountGoals: Array.isArray(data.accountGoals)
      ? data.accountGoals.map((goal) => normalizeGoal(goal))
      : [],
    campaignGoals: Array.isArray(data.campaignGoals)
      ? data.campaignGoals.map((goal) => normalizeCampaignGoal(goal))
      : [],
  };
}

export function normalizeItemsResponse(payload: unknown): AdsItemsResponse {
  const data = asRecord(payload);
  const meta = asRecord(data.meta);
  const metricAvailability = normalizeMetricAvailability(meta.metricAvailability);
  const attributionModels = normalizeAttributionModels(meta.attributionModels);
  const items = Array.isArray(data.items)
    ? data.items.map((row) =>
        normalizeItemRow(row, metricAvailability, attributionModels),
      )
    : [];

  return {
    items,
    total: asNumber(data.total, items.length),
    summary: normalizeItemsSummary(data.summary, items),
  };
}

function normalizeItemsSummary(
  value: unknown,
  items: AdsItemRow[],
): AdsItemsResponse["summary"] {
  const summary = asRecord(value);
  const radar = asRecord(summary.radar);
  const totalAdSpend = asNumber(
    summary.totalAdSpend,
    items.reduce((sum, item) => sum + item.adSpend, 0),
  );
  const totalAmount = asNumber(
    summary.totalAmount,
    items.reduce((sum, item) => sum + item.totalAmount, 0),
  );
  const hasCompleteOrganicRevenue = items.every(
    (item) => item.organicUnitsAmount !== null,
  );
  const totalOrganicAmount = hasCompleteOrganicRevenue
    ? asNullableNumber(summary.totalOrganicAmount) ??
      items.reduce((sum, item) => sum + (item.organicUnitsAmount ?? 0), 0)
    : null;
  const avgRoas = asNumber(
    summary.avgRoas,
    totalAdSpend > 0 ? totalAmount / totalAdSpend : 0,
  );
  const avgAcos = asNumber(
    summary.avgAcos,
    totalAmount > 0 ? (totalAdSpend / totalAmount) * 100 : 0,
  );
  const activeItems = items.filter((item) => item.decisionBucket !== "paused");
  const scaleOpportunityCount = activeItems.filter(
    (item) =>
      item.decisionBucket === "ready_to_scale" ||
      item.decisionBucket === "subinvested",
  ).length;

  return {
    activeItems: asNumber(summary.activeItems, activeItems.length),
    totalAdSpend,
    totalAmount,
    totalOrganicAmount,
    avgRoas,
    avgAcos,
    netProfit: items.every((item) => item.netProfit !== null)
      ? asNullableNumber(summary.netProfit) ??
        items.reduce((sum, item) => sum + (item.netProfit ?? 0), 0)
      : null,
    netMargin: items.every((item) => item.netProfit !== null)
      ? asNullableNumber(summary.netMargin)
      : null,
    radar: {
      acosTarget: asNullableNumber(radar.acosTarget),
      roasTarget: asNullableNumber(radar.roasTarget),
      avgAcos: asNumber(radar.avgAcos, avgAcos),
      avgRoas: asNumber(radar.avgRoas, avgRoas),
      insideCount: asNumber(
        radar.insideCount,
        activeItems.filter((item) => item.goalStatus === "inside").length,
      ),
      nearLimitCount: asNumber(
        radar.nearLimitCount,
        activeItems.filter((item) => item.goalStatus === "near_limit").length,
      ),
      outsideCount: asNumber(
        radar.outsideCount,
        activeItems.filter((item) => item.goalStatus === "outside").length,
      ),
      noGoalCount: asNumber(
        radar.noGoalCount,
        activeItems.filter((item) => item.goalStatus === "no_goal").length,
      ),
      pausedCount: asNumber(
        radar.pausedCount,
        items.filter((item) => item.decisionBucket === "paused").length,
      ),
      criticalCount: asNumber(
        radar.criticalCount,
        activeItems.filter((item) => item.health === "critical").length,
      ),
      attentionCount: asNumber(
        radar.attentionCount,
        activeItems.filter((item) => item.health === "warning").length,
      ),
      insideGoalCount: asNumber(
        radar.insideGoalCount,
        activeItems.filter(
          (item) =>
            item.goalStatus === "inside" &&
            item.decisionBucket !== "ready_to_scale" &&
            item.decisionBucket !== "subinvested",
        ).length,
      ),
      scaleOpportunityCount: asNumber(
        radar.scaleOpportunityCount,
        scaleOpportunityCount,
      ),
      highPerformanceCount: asNumber(
        radar.highPerformanceCount,
        activeItems.filter(
          (item) => item.health === "excellent" && item.goalStatus === "inside",
        ).length,
      ),
    },
  };
}

function normalizeCampaignDetailResponse(payload: unknown): AdsCampaignDetailResponse {
  const data = asRecord(payload);
  const meta = asRecord(data.meta);
  const campaign = asRecord(data.campaign);
  const marketplace = asMarketplace(campaign.marketplace ?? data.marketplace);
  const marketplaceAccountId = asString(
    campaign.marketplaceAccountId,
    asString(data.marketplaceAccountId),
  );
  const metricAvailability = normalizeMetricAvailability(
    campaign.metricAvailability ?? data.metricAvailability ?? meta.metricAvailability,
  );
  const attributionModels = normalizeAttributionModels(
    campaign.attributionModels ?? data.attributionModels ?? meta.attributionModels,
  );
  const kpis = asRecord(data.kpis);
  const chartData = Array.isArray(data.chartData)
    ? data.chartData.map((point) => {
        const row = asRecord(point);
        return {
          date: asString(row.date),
          adSpend: asNumber(row.adSpend),
          totalAmount: asNumber(row.totalAmount),
          organicUnitsAmount: normalizeProviderMetric(
            row.organicUnitsAmount,
            metricAvailability,
            "organicRevenue",
            marketplace,
          ),
        };
      })
    : [];
  const items = Array.isArray(data.items)
    ? data.items.map((row) =>
        normalizeItemRow(row, metricAvailability, attributionModels),
      )
    : [];

  return {
    hasDataInPeriod: data.hasDataInPeriod !== false,
    marketplace,
    marketplaceAccountId,
    metricAvailability,
    attributionModels,
    campaign: {
      campaignId: asString(campaign.campaignId),
      marketplaceAccountId,
      marketplace,
      campaignType: asCampaignType(campaign.campaignType),
      structureType: asCampaignStructureType(campaign.structureType),
      linkedItemsQuantity: asNullableNumber(campaign.linkedItemsQuantity),
      metricAvailability,
      attributionModels,
      campaignName: asString(
        campaign.campaignName,
        asString(campaign.campaignId, "Campanha sem nome"),
      ),
      status: asString(campaign.status, "paused"),
      health:
        campaign.health === "excellent" ||
        campaign.health === "good" ||
        campaign.health === "warning" ||
        campaign.health === "critical"
          ? campaign.health
          : null,
      acosTarget: asNullableNumber(campaign.acosTarget),
      strategy: asString(campaign.strategy, "") || null,
      roasTarget: asNullableNumber(campaign.roasTarget),
    },
    kpis: {
      adSpend: asNumber(kpis.adSpend),
      totalAmount: asNumber(kpis.totalAmount),
      roas: asNumber(kpis.roas),
      acos: asNumber(kpis.acos),
      clicks: asNumber(kpis.clicks),
      prints: asNumber(kpis.prints),
      ctr: asNumber(kpis.ctr),
      cpc: asNumber(kpis.cpc),
      organicUnitsAmount: normalizeProviderMetric(
        kpis.organicUnitsAmount,
        metricAvailability,
        "organicRevenue",
        marketplace,
      ),
      unitsAds: asNumber(kpis.unitsAds),
      unitsOrganic: normalizeProviderMetric(
        kpis.unitsOrganic,
        metricAvailability,
        "organicUnits",
        marketplace,
      ),
      sov: normalizeProviderMetric(kpis.sov, metricAvailability, "sov", marketplace),
    },
    chartData,
    items,
  };
}

export async function fetchAdsOverview(params: AdsQueryParams): Promise<AdsOverviewResult> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/overview${buildQuery(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/overview: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeOverviewResult(await res.json());
}

export async function fetchAdsCampaigns(params: AdsQueryParams): Promise<AdsCampaignsResponse> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/campaigns${buildQuery(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/campaigns: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeCampaignsResponse(await res.json());
}

export async function fetchAdsGoals(params: AdsQueryParams): Promise<AdsGoalsResponse> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/goals${buildQuery(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/goals: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeGoalsResponse(await res.json());
}

export interface AdsGoalMutationPayload {
  marketplaceAccountId: string;
  acosTarget?: number | null;
  roasTarget?: number | null;
  tacosTarget?: number | null;
}

export interface AdsCampaignGoalMutationPayload {
  marketplaceAccountId: string;
  acosTarget?: number | null;
  roasTarget?: number | null;
  campaignName?: string;
}

export async function updateAdsAccountGoal(
  payload: AdsGoalMutationPayload,
): Promise<AdsGoal> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/goals/account`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/goals/account: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeGoal(await res.json());
}

export async function deleteAdsAccountGoal(marketplaceAccountId: string): Promise<void> {
  const token = await getToken();
  const res = await fetch(
    `${API_URL}/dashboard/ads/goals/account?marketplaceAccountId=${encodeURIComponent(marketplaceAccountId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw Object.assign(new Error(`ads/goals/account/delete: ${res.status}`), {
      status: res.status,
    });
  }
}

export async function updateAdsCampaignGoal(
  campaignId: string,
  payload: AdsCampaignGoalMutationPayload,
): Promise<AdsCampaignGoal> {
  const token = await getToken();
  const res = await fetch(
    `${API_URL}/dashboard/ads/goals/campaigns/${encodeURIComponent(campaignId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw Object.assign(new Error(`ads/goals/campaigns: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeCampaignGoal(await res.json());
}

export async function deleteAdsCampaignGoal(
  campaignId: string,
  marketplaceAccountId: string,
): Promise<void> {
  const token = await getToken();
  const res = await fetch(
    `${API_URL}/dashboard/ads/goals/campaigns/${encodeURIComponent(campaignId)}?marketplaceAccountId=${encodeURIComponent(marketplaceAccountId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw Object.assign(new Error(`ads/goals/campaigns/delete: ${res.status}`), {
      status: res.status,
    });
  }
}

export async function fetchAdsCampaignDetail(
  campaignId: string,
  params: AdsQueryParams,
): Promise<AdsCampaignDetailResponse> {
  const token = await getToken();
  const res = await fetch(
    `${API_URL}/dashboard/ads/campaigns/${campaignId}${buildQuery(params)}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (res.status === 404) {
    // Only 404 means "campaign not found" — caller should call notFound()
    throw Object.assign(new Error("not_found"), { status: 404 });
  }
  if (!res.ok) {
    throw Object.assign(
      new Error(`ads/campaigns/${campaignId}: ${res.status}`),
      { status: res.status },
    );
  }
  return normalizeCampaignDetailResponse(await res.json());
}

export async function fetchAdsItems(params: AdsQueryParams): Promise<AdsItemsResponse> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/items${buildQuery(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/items: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeItemsResponse(await res.json());
}

function normalizeLiveCostBreakdown(value: unknown): AdsLiveCostBreakdown[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = asRecord(entry);
    const amount = asNullableNumber(row.amount);
    const currency = asString(row.currency);
    if (amount === null || !currency) return [];
    return [{
      marketplaceAccountId: asString(row.marketplaceAccountId, "") || null,
      marketplace: asString(row.marketplace, "") || null,
      amount,
      currency,
    }];
  });
}

function normalizeLiveCostPoint(value: unknown): AdsLiveCostPoint | null {
  const row = asRecord(value);
  const bucketStart = asString(row.bucketStart, asString(row.capturedAt));
  if (!bucketStart) return null;
  return {
    bucketStart,
    amount: asNullableNumber(row.amount),
    currency: asString(row.currency, "") || null,
    breakdown: normalizeLiveCostBreakdown(row.breakdown),
  };
}

function normalizeLiveCostFreshness(
  value: unknown,
  hasData: boolean,
  isStale: boolean,
): AdsLiveCostFreshness {
  return value === "current" ||
    value === "stale" ||
    value === "partial" ||
    value === "unavailable"
    ? value
    : !hasData
      ? "unavailable"
      : isStale
        ? "stale"
        : "current";
}

function normalizeCurrencyBreakdown(value: unknown): AdsLiveCostCurrencyBreakdown[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = asRecord(entry);
    const amount = asNullableNumber(row.amount);
    const currency = asString(row.currency);
    if (amount === null || !currency) return [];
    return [{
      currency,
      amount,
      accountCount: Math.max(0, Math.trunc(asNumber(row.accountCount))),
    }];
  });
}

export function normalizeAdsLiveCostResponse(payload: unknown): AdsLiveCostResponse {
  const data = asRecord(payload);
  const rawSeries = Array.isArray(data.series)
    ? data.series
    : Array.isArray(data.history)
      ? data.history
      : [];
  const history = rawSeries.flatMap((point) => {
    const normalized = normalizeLiveCostPoint(point);
    return normalized ? [normalized] : [];
  });
  const amount = asNullableNumber(data.amount);
  const hasData = data.hasData === true || amount !== null || history.some((point) => point.amount !== null);
  const isStale = data.isStale === true;
  const coverage = asRecord(data.coverage);

  return {
    mode: "intraday_cumulative",
    hasData,
    amount,
    currency: asString(data.currency, "") || null,
    capturedAt: asString(data.capturedAt, "") || null,
    sourceDate: asString(data.sourceDate, "") || null,
    freshness: normalizeLiveCostFreshness(data.freshness, hasData, isStale),
    coverage: {
      expectedAccounts: Math.max(0, Math.trunc(asNumber(coverage.expectedAccounts))),
      successfulAccounts: Math.max(0, Math.trunc(asNumber(coverage.successfulAccounts))),
      failedAccounts: Math.max(0, Math.trunc(asNumber(coverage.failedAccounts))),
      unsupportedAccounts: Math.max(0, Math.trunc(asNumber(coverage.unsupportedAccounts))),
    },
    updateIntervalMinutes: Math.max(1, Math.trunc(asNumber(data.updateIntervalMinutes, 60))),
    disclaimer: asString(
      data.disclaimer,
      "Dado intradiário atualizado por hora. Pode mudar ao longo do dia e não substitui a visão consolidada D-1.",
    ),
    history,
    currencyBreakdown: normalizeCurrencyBreakdown(data.currencyBreakdown),
  };
}

export async function fetchAdsLiveCost(
  params: AdsQueryParams,
  options: { signal?: AbortSignal } = {},
): Promise<AdsLiveCostResponse> {
  const token = await getToken();
  const res = await fetch(`${API_URL}/dashboard/ads/live-cost${buildQuery(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: options.signal,
  });
  if (!res.ok) {
    throw Object.assign(new Error(`ads/live-cost: ${res.status}`), {
      status: res.status,
    });
  }
  return normalizeAdsLiveCostResponse(await res.json());
}
