import { Injectable } from "@nestjs/common";
import { AdsGoalRepository } from "../../ads-goals/ads-goal.repository";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { type DailyAdCampaignSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import { formatInTimeZone } from "date-fns-tz";
import { resolveAdsFiltersDateRange } from "../ads-date-range.helpers";
import {
  AdsCampaignRow,
  AdsCampaignsResponse,
  AdsFilters,
} from "../interfaces/i-ads.service";
import {
  buildAdsDecision,
  buildAdsDiagnostics,
  campaignGoalKey,
  commonAdsTarget,
  compareAdsPriorityRows,
  computeAdsOrbScore,
  isPausedStatus,
  median,
  normalizeStatus,
  resolveAdsEffectiveTargets,
  resolveRequiredSaleDays,
  summarizeAdsDecisionRows,
} from "./ads-decision.helpers";
import {
  buildAdsCampaignFinancialsByKey,
  campaignKey,
  type AdsCampaignFinancials,
} from "./ads-campaign-financials.helpers";
import { loadSnapshotFinancialsByItem } from "./ads-item-financials.helpers";
import { buildAdsResponseMeta } from "./ads-response-meta.helpers";
import {
  buildLinkedItemIdsByCampaign,
  campaignItemKey,
  resolveAdsCampaignStructure,
} from "./ads-campaign-structure.helpers";
import { projectShopeeSingleItemCampaignRows } from "./ads-shopee-single-item-projection.helpers";

type CampaignAggregate = {
  campaignId: string;
  marketplaceAccountId: string;
  marketplace: DailyAdCampaignSnapshotRow["marketplace"];
  campaignType: string | null;
  structureType: AdsCampaignRow["structureType"];
  linkedItemsQuantity: number | null;
  campaignName: string;
  status: string;
  latestDateMs: number;
  adSpend: number;
  totalAmount: number;
  clicks: number;
  unitsQuantity: number;
  acosTarget: number | null;
  roasTarget: number | null;
  strategy: string | null;
  budget: number | null;
  organicUnitsAmount: number;
  advertisingItemsQuantity: number;
  cvrNumerator: number;
  sovNumerator: number;
  saleDayKeys: Set<string>;
  sourceRows: DailyAdCampaignSnapshotRow[];
};

type CampaignDecision = {
  row: AdsCampaignRow;
  isReadyToScale: boolean;
  isSubinvested: boolean;
  potentialSavings: number;
};

@Injectable()
export class AdsCampaignsQuery {
  constructor(
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly adsGoalRepository: AdsGoalRepository,
    private readonly snapshotRepository: SnapshotRepository,
  ) {}

  async execute(userId: string, filters: AdsFilters): Promise<AdsCampaignsResponse> {
    const { dateFrom, dateTo } = resolveAdsFiltersDateRange(filters);
    const accountIds = filters.accountIds;
    const goalAccountIds = accountIds ?? [];
    const [
      rows,
      itemRows,
      orderFinancialsByItem,
      accountGoals,
      campaignGoals,
      dailyCosts,
      periodCosts,
    ] = await Promise.all([
      this.adsSnapshotRepository.getCampaignsByUserId(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds,
      }),
      this.adsSnapshotRepository.getItemsByUserId(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds,
      }),
      loadSnapshotFinancialsByItem({
        userId,
        dateFrom,
        dateTo,
        marketplace: filters.marketplace,
        accountIds,
        snapshotRepository: this.snapshotRepository,
      }),
      this.adsGoalRepository.findAccountGoalsByAccountIds(userId, goalAccountIds),
      this.adsGoalRepository.findCampaignGoalsByAccountIds(userId, goalAccountIds),
      this.snapshotRepository.getDailyItemCostAggregates(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds,
      }),
      this.snapshotRepository.getItemCostAggregates(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds,
      }),
    ]);
    const effectiveItemRows = projectShopeeSingleItemCampaignRows(
      itemRows,
      rows,
    );
    const campaignFinancialsByKey = buildAdsCampaignFinancialsByKey({
      itemRows: effectiveItemRows,
      dailyCosts,
      periodCosts,
      orderFinancialsByItem,
    });

    const requiredSaleDays = resolveRequiredSaleDays(dateFrom, dateTo);
    const linkedItemIdsByCampaign =
      buildLinkedItemIdsByCampaign(effectiveItemRows);
    const aggregates = aggregateCampaigns(rows, linkedItemIdsByCampaign);
    const activeSpendMedian = median(
      aggregates
        .filter((campaign) => !isPausedStatus(campaign.status))
        .map((campaign) => campaign.adSpend)
        .filter((value) => value > 0),
    );

    const accountGoalMap = new Map(
      accountGoals.map((goal) => [goal.marketplaceAccountId, goal]),
    );
    const campaignGoalMap = new Map(
      campaignGoals.map((goal) => [campaignGoalKey(goal.marketplaceAccountId, goal.campaignId), goal]),
    );

    const decisions = aggregates.map((campaign) =>
      buildCampaignDecision({
        campaign,
        accountGoal: accountGoalMap.get(campaign.marketplaceAccountId) ?? null,
        campaignGoal:
          campaignGoalMap.get(campaignGoalKey(campaign.marketplaceAccountId, campaign.campaignId)) ??
          null,
        activeSpendMedian,
        requiredSaleDays,
        financials:
          campaignFinancialsByKey.get(
            campaignKey(campaign.marketplaceAccountId, campaign.campaignId),
          ) ?? null,
      }),
    );

    const campaigns = decisions
      .map((decision) => decision.row)
      .sort(compareAdsPriorityRows);

    const activeCampaigns = campaigns.filter((campaign) => !isPausedStatus(campaign.status));
    const totalAdSpend = campaigns.reduce((sum, campaign) => sum + campaign.adSpend, 0);
    const totalRevenue = campaigns.reduce((sum, campaign) => sum + campaign.totalAmount, 0);
    const avgRoas = totalAdSpend > 0 ? totalRevenue / totalAdSpend : 0;
    const avgAcos = totalRevenue > 0 ? (totalAdSpend / totalRevenue) * 100 : 0;
    const healthyCampaigns = activeCampaigns.filter(
      (campaign) => campaign.health === "excellent" || campaign.health === "good",
    ).length;
    const criticalCampaigns = activeCampaigns.filter(
      (campaign) => campaign.health === "critical",
    ).length;

    const readyDecisions = decisions.filter((decision) => decision.isReadyToScale);
    const outsideRows = activeCampaigns.filter(
      (campaign) => campaign.goalStatus === "outside",
    );
    const subinvestedDecisions = decisions.filter((decision) => decision.isSubinvested);
    const potentialSavings = decisions.reduce(
      (sum, decision) => sum + decision.potentialSavings,
      0,
    );

    const diagnostics = buildAdsDiagnostics({
      entityLabel: "campanha",
      insideCount: activeCampaigns.filter((campaign) => campaign.goalStatus === "inside").length,
      readyCount: readyDecisions.length,
      outsideCount: outsideRows.length,
      savingsAmount: potentialSavings,
      subinvestedCount: subinvestedDecisions.length,
      noGoalCount: activeCampaigns.filter((campaign) => campaign.goalStatus === "no_goal").length,
    });

    const orbScore = computeAdsOrbScore(activeCampaigns, readyDecisions.length, subinvestedDecisions.length);

    return {
      meta: buildAdsResponseMeta(rows, filters.accountIds),
      campaigns,
      total: campaigns.length,
      summary: {
        activeCampaigns: activeCampaigns.length,
        totalAdSpend,
        avgRoas,
        avgAcos,
        healthyCampaigns,
        criticalCampaigns,
        radar: {
          acosTarget: commonAdsTarget(activeCampaigns, "acosTarget"),
          roasTarget: commonAdsTarget(activeCampaigns, "roasTarget"),
          avgAcos,
          avgRoas,
          insideCount: activeCampaigns.filter((campaign) => campaign.goalStatus === "inside").length,
          nearLimitCount: activeCampaigns.filter((campaign) => campaign.goalStatus === "near_limit").length,
          outsideCount: outsideRows.length,
          noGoalCount: activeCampaigns.filter((campaign) => campaign.goalStatus === "no_goal").length,
          pausedCount: campaigns.filter((campaign) => isPausedStatus(campaign.status)).length,
        },
        readyToScale: summarizeAdsDecisionRows(readyDecisions.map((decision) => decision.row)),
        outsideGoal: {
          count: outsideRows.length,
          adSpend: outsideRows.reduce((sum, campaign) => sum + campaign.adSpend, 0),
          totalAmount: outsideRows.reduce((sum, campaign) => sum + campaign.totalAmount, 0),
          avgDeviationPercent:
            outsideRows.length > 0
              ? outsideRows.reduce((sum, campaign) => sum + campaign.goalDeviationPercent, 0) /
                outsideRows.length
              : 0,
        },
        potentialSavings: {
          amount: potentialSavings,
          campaignsCount: decisions.filter((decision) => decision.potentialSavings > 0).length,
          profitabilityImpactPercent: totalAdSpend > 0 ? (potentialSavings / totalAdSpend) * 100 : 0,
        },
        subinvested: summarizeAdsDecisionRows(subinvestedDecisions.map((decision) => decision.row)),
        orbScore,
        diagnostics,
      },
    };
  }
}

function aggregateCampaigns(
  rows: DailyAdCampaignSnapshotRow[],
  linkedItemIdsByCampaign: Map<string, Set<string>>,
): CampaignAggregate[] {
  const campaignMap = new Map<string, CampaignAggregate>();

  for (const row of rows) {
    const key = campaignGoalKey(row.marketplaceAccountId, row.campaignId);
    const saleDayKey = formatInTimeZone(row.date, "UTC", "yyyy-MM-dd");
    const current = campaignMap.get(key);
    const rowDateMs = row.date.getTime();

    if (current) {
      current.sourceRows.push(row);
      current.adSpend += row.adSpend;
      current.totalAmount += row.totalAmount;
      current.clicks += row.clicks;
      current.unitsQuantity += row.unitsQuantity;
      current.organicUnitsAmount += row.organicUnitsAmount ?? 0;
      current.advertisingItemsQuantity += row.advertisingItemsQuantity ?? 0;
      current.cvrNumerator += (row.cvr ?? 0) * row.clicks;
      current.sovNumerator += (row.sov ?? 0) * row.adSpend;
      if (row.totalAmount > 0 || row.unitsQuantity > 0) {
        current.saleDayKeys.add(saleDayKey);
      }
      if (rowDateMs >= current.latestDateMs) {
        current.latestDateMs = rowDateMs;
        current.campaignName = row.campaignName?.trim() || current.campaignName;
        current.status = normalizeStatus(row.status);
        current.acosTarget = row.acosTarget;
        current.roasTarget = row.roasTarget ?? null;
        current.strategy = row.strategy ?? null;
        current.budget = row.budget ?? null;
        current.campaignType =
          (row as DailyAdCampaignSnapshotRow & {
            campaignType?: string | null;
          }).campaignType ?? current.campaignType;
      }
      continue;
    }

    const structure = resolveAdsCampaignStructure(
      row.marketplace,
      linkedItemIdsByCampaign.get(
        campaignItemKey(row.marketplaceAccountId, row.campaignId),
      ),
    );
    campaignMap.set(key, {
      campaignId: row.campaignId,
      marketplaceAccountId: row.marketplaceAccountId,
      marketplace: row.marketplace,
      campaignType:
        (row as DailyAdCampaignSnapshotRow & { campaignType?: string | null })
          .campaignType ?? null,
      ...structure,
      campaignName: row.campaignName?.trim() || row.campaignId || "Campanha sem nome",
      status: normalizeStatus(row.status),
      latestDateMs: rowDateMs,
      adSpend: row.adSpend,
      totalAmount: row.totalAmount,
      clicks: row.clicks,
      unitsQuantity: row.unitsQuantity,
      acosTarget: row.acosTarget,
      roasTarget: row.roasTarget ?? null,
      strategy: row.strategy ?? null,
      budget: row.budget ?? null,
      organicUnitsAmount: row.organicUnitsAmount ?? 0,
      advertisingItemsQuantity: row.advertisingItemsQuantity ?? 0,
      cvrNumerator: (row.cvr ?? 0) * row.clicks,
      sovNumerator: (row.sov ?? 0) * row.adSpend,
      saleDayKeys:
        row.totalAmount > 0 || row.unitsQuantity > 0 ? new Set([saleDayKey]) : new Set(),
      sourceRows: [row],
    });
  }

  return Array.from(campaignMap.values());
}

function buildCampaignDecision(input: {
  campaign: CampaignAggregate;
  accountGoal: Parameters<typeof resolveAdsEffectiveTargets>[0]["accountGoal"];
  campaignGoal: Parameters<typeof resolveAdsEffectiveTargets>[0]["campaignGoal"];
  activeSpendMedian: number;
  requiredSaleDays: number;
  financials: AdsCampaignFinancials | null;
}): CampaignDecision {
  const {
    campaign,
    accountGoal,
    campaignGoal,
    activeSpendMedian,
    requiredSaleDays,
    financials,
  } = input;
  const cvr = campaign.clicks > 0 ? campaign.cvrNumerator / campaign.clicks : 0;
  const sov = campaign.adSpend > 0 ? campaign.sovNumerator / campaign.adSpend : 0;
  const effectiveTargets = resolveAdsEffectiveTargets({
    accountGoal,
    campaignGoal,
    marketplaceAcosTarget: campaign.acosTarget,
    marketplaceRoasTarget: campaign.roasTarget,
  });
  const saleDays = campaign.saleDayKeys.size;
  const missingCost = financials?.missingCost ?? campaign.unitsQuantity > 0;
  const netProfit =
    missingCost || financials?.netProfit == null ? null : financials.netProfit;
  const netMargin =
    netProfit !== null && campaign.totalAmount > 0
      ? Math.round(((netProfit / campaign.totalAmount) * 100) * 10) / 10
      : null;
  const decision = buildAdsDecision({
    marketplace: campaign.marketplace,
    status: campaign.status,
    adSpend: campaign.adSpend,
    totalAmount: campaign.totalAmount,
    organicUnitsAmount: campaign.organicUnitsAmount,
    clicks: campaign.clicks,
    unitsQuantity: campaign.unitsQuantity,
    saleDays,
    effectiveTargets,
    activeSpendMedian,
    requiredSaleDays,
    entityKind: "campaign",
    netProfit,
    netMargin,
  });
  const responseMeta = buildAdsResponseMeta(campaign.sourceRows, [
    campaign.marketplaceAccountId,
  ]);

  const row: AdsCampaignRow = {
    campaignId: campaign.campaignId,
    marketplaceAccountId: campaign.marketplaceAccountId,
    marketplace: campaign.marketplace,
    campaignType: campaign.campaignType,
    structureType: campaign.structureType,
    linkedItemsQuantity: campaign.linkedItemsQuantity,
    metricAvailability: {
      ...responseMeta.metricAvailability,
      financials:
        campaign.marketplace === "SHOPEE"
          ? financials?.hasAnyFinancials === true
            ? "derived"
            : "unavailable"
          : responseMeta.metricAvailability.financials,
    },
    attributionModels: responseMeta.attributionModels,
    campaignName: campaign.campaignName,
    status: decision.status,
    health: decision.health,
    adSpend: campaign.adSpend,
    totalAmount: campaign.totalAmount,
    roas: decision.roas,
    acos: decision.acos,
    acosTarget: effectiveTargets.acosTarget,
    clicks: campaign.clicks,
    unitsQuantity: campaign.unitsQuantity,
    strategy: campaign.strategy,
    budget: campaign.budget,
    roasTarget: effectiveTargets.roasTarget,
    organicUnitsAmount: campaign.organicUnitsAmount,
    netProfit,
    netMargin,
    missingCost,
    advertisingItemsQuantity: campaign.advertisingItemsQuantity,
    cvr,
    sov,
    effectiveTargets: decision.effectiveTargets,
    goalStatus: decision.goalStatus,
    decisionBucket: decision.decisionBucket,
    priorityScore: decision.priorityScore,
    goalDeviationPercent: decision.goalDeviationPercent,
    saleDays,
    spendWithoutRevenue: decision.spendWithoutRevenue,
    dataQuality: decision.dataQuality,
    recommendation: decision.recommendation,
  };

  return {
    row,
    isReadyToScale: decision.isReadyToScale,
    isSubinvested: decision.isSubinvested,
    potentialSavings: decision.potentialSavings,
  };
}
