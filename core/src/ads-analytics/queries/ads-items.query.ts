import { Injectable } from "@nestjs/common";
import { AdsGoalRepository } from "../../ads-goals/ads-goal.repository";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { ItemRepository } from "../../items/item.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { type DailyAdItemSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import { formatInTimeZone } from "date-fns-tz";
import { resolveAdsFiltersDateRange } from "../ads-date-range.helpers";
import {
  AdsFilters,
  AdsItemsResponse,
  AdsItemRow,
} from "../interfaces/i-ads.service";
import {
  buildAdsDecision,
  campaignGoalKey,
  commonAdsTarget,
  compareAdsPriorityRows,
  isPausedStatus,
  median,
  normalizeStatus,
  resolveAdsEffectiveTargets,
  resolveRequiredSaleDays,
} from "./ads-decision.helpers";
import {
  calculateAdsItemFinancials,
  loadSnapshotFinancialsByItem,
  resolveAdsAttributedProductCost,
} from "./ads-item-financials.helpers";
import { buildAdsResponseMeta } from "./ads-response-meta.helpers";
import { projectShopeeSingleItemCampaignRows } from "./ads-shopee-single-item-projection.helpers";

@Injectable()
export class AdsItemsQuery {
  constructor(
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly itemRepository: ItemRepository,
    private readonly adsGoalRepository: AdsGoalRepository,
    private readonly snapshotRepository: SnapshotRepository,
  ) {}

  async execute(
    userId: string,
    filters: AdsFilters & { campaignId?: string },
  ): Promise<AdsItemsResponse> {
    const { dateFrom, dateTo } = resolveAdsFiltersDateRange(filters);
    const accountIds = filters.accountIds;
    const goalAccountIds = accountIds ?? [];

    const [
      snapshotRows,
      campaignSnaps,
      orderFinancialsByItem,
      accountGoals,
      campaignGoals,
      dailyCosts,
      periodCosts,
    ] = await Promise.all([
        this.adsSnapshotRepository.getItemsByUserId(userId, {
          marketplace: filters.marketplace,
          campaignId: filters.campaignId,
          dateFrom,
          dateTo,
          accountIds,
        }),
        this.adsSnapshotRepository.getCampaignsByUserId(userId, {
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
    const rows = projectShopeeSingleItemCampaignRows(
      snapshotRows,
      campaignSnaps,
    );

    // Aggregate by itemId
    const itemAgg = new Map<
      string,
      {
        itemId: string;
        marketplaceAccountId: string;
        marketplace: DailyAdItemSnapshotRow["marketplace"];
        campaignType: string | null;
        campaignId: string;
        adSpend: number;
        totalAmount: number;
        clicks: number;
        unitsQuantity: number;
        organicUnitsQuantity: number;
        organicUnitsAmount: number;
        productCost: number;
        hasAllCostData: boolean;
        saleDayKeys: Set<string>;
        sourceRows: DailyAdItemSnapshotRow[];
      }
    >();

    for (const r of rows) {
      const key = `${r.itemId}:${r.marketplaceAccountId}:${r.campaignId}`;
      const saleDayKey = formatInTimeZone(r.date, "UTC", "yyyy-MM-dd");
      const dailyCost = dailyCosts.get(
        `${r.itemId}:${r.marketplace}:${r.marketplaceAccountId}:${r.date.toISOString()}`,
      );
      const attributedUnits = r.unitsQuantity;
      const resolvedCost = resolveAdsAttributedProductCost({
        units: attributedUnits,
        dailyCost,
        periodCost:
          r.marketplace === "SHOPEE"
            ? periodCosts.get(
                `${r.itemId}:${r.marketplace}:${r.marketplaceAccountId}`,
              )
            : undefined,
      });
      const rowHasCost = resolvedCost.hasAllCostData;
      const rowProductCost = resolvedCost.productCost;
      const ex = itemAgg.get(key);
      if (ex) {
        ex.sourceRows.push(r);
        ex.adSpend += r.adSpend;
        ex.totalAmount += r.totalAmount;
        ex.clicks += r.clicks;
        ex.unitsQuantity += r.unitsQuantity;
        ex.organicUnitsQuantity += r.organicUnitsQuantity ?? 0;
        ex.organicUnitsAmount += r.organicUnitsAmount ?? 0;
        ex.productCost += rowProductCost;
        ex.hasAllCostData = ex.hasAllCostData && rowHasCost;
        ex.campaignType =
          (r as DailyAdItemSnapshotRow & { campaignType?: string | null })
            .campaignType ?? ex.campaignType;
        if (
          r.totalAmount > 0 ||
          r.unitsQuantity > 0 ||
          (r.organicUnitsAmount ?? 0) > 0 ||
          (r.organicUnitsQuantity ?? 0) > 0
        ) {
          ex.saleDayKeys.add(saleDayKey);
        }
      } else {
        itemAgg.set(key, {
          itemId: r.itemId,
          marketplaceAccountId: r.marketplaceAccountId,
          marketplace: r.marketplace,
          campaignType:
            (r as DailyAdItemSnapshotRow & { campaignType?: string | null })
              .campaignType ?? null,
          campaignId: r.campaignId,
          adSpend: r.adSpend,
          totalAmount: r.totalAmount,
          clicks: r.clicks,
          unitsQuantity: r.unitsQuantity,
          organicUnitsQuantity: r.organicUnitsQuantity ?? 0,
          organicUnitsAmount: r.organicUnitsAmount ?? 0,
          productCost: rowProductCost,
          hasAllCostData: rowHasCost,
          saleDayKeys:
            r.totalAmount > 0 ||
            r.unitsQuantity > 0 ||
            (r.organicUnitsAmount ?? 0) > 0 ||
            (r.organicUnitsQuantity ?? 0) > 0
              ? new Set([saleDayKey])
              : new Set(),
          sourceRows: [r],
        });
      }
    }

    // Fetch campaign info for campaignName and marketplace ACOS/ROAS targets.
    const accountGoalMap = new Map(
      accountGoals.map((goal) => [goal.marketplaceAccountId, goal]),
    );
    const campaignGoalMap = new Map(
      campaignGoals.map((goal) => [campaignGoalKey(goal.marketplaceAccountId, goal.campaignId), goal]),
    );
    const campaignInfoMap = new Map<
      string,
      {
        campaignName: string;
        status: string;
        acosTarget: number | null;
        roasTarget: number | null;
        effectiveTargets: ReturnType<typeof resolveAdsEffectiveTargets>;
        latestDateMs: number;
      }
    >();
    for (const c of campaignSnaps) {
      const effectiveTargets = resolveAdsEffectiveTargets({
        accountGoal: accountGoalMap.get(c.marketplaceAccountId) ?? null,
        campaignGoal:
          campaignGoalMap.get(campaignGoalKey(c.marketplaceAccountId, c.campaignId)) ??
          null,
        marketplaceAcosTarget: c.acosTarget,
        marketplaceRoasTarget: c.roasTarget ?? null,
      });
      const key = campaignGoalKey(c.marketplaceAccountId, c.campaignId);
      const existing = campaignInfoMap.get(key);
      if (existing && c.date.getTime() < existing.latestDateMs) continue;
      campaignInfoMap.set(key, {
        campaignName: c.campaignName,
        status: normalizeStatus(c.status),
        acosTarget: effectiveTargets.acosTarget,
        roasTarget: effectiveTargets.roasTarget,
        effectiveTargets,
        latestDateMs: c.date.getTime(),
      });
    }

    const itemIds = [...new Set(Array.from(itemAgg.values()).map((value) => value.itemId))];
    const items = itemIds.length > 0
      ? await this.itemRepository.findByExternalIdsForScope(userId, itemIds, {
          marketplace: filters.marketplace,
          accountIds,
        })
      : [];

    const itemByExternalId = new Map(
      items.map((item) => [`${item.externalId}:${item.marketplaceAccountId}`, item]),
    );
    const requiredSaleDays = resolveRequiredSaleDays(dateFrom, dateTo);
    const activeSpendMedian = median(
      Array.from(itemAgg.values())
        .filter((item) => {
          const campaignInfo = campaignInfoMap.get(
            campaignGoalKey(item.marketplaceAccountId, item.campaignId),
          );
          return !isPausedStatus(campaignInfo?.status ?? "active");
        })
        .map((item) => item.adSpend)
        .filter((value) => value > 0),
    );

    const result: AdsItemRow[] = Array.from(itemAgg.entries())
      .map(([, m]) => {
        const itemId = m.itemId;
        const info = itemByExternalId.get(`${itemId}:${m.marketplaceAccountId}`);
        const campaignKey = campaignGoalKey(m.marketplaceAccountId, m.campaignId);
        const campaignInfo = campaignInfoMap.get(campaignKey);
        const effectiveTargets =
          campaignInfo?.effectiveTargets ??
          resolveAdsEffectiveTargets({
            accountGoal: accountGoalMap.get(m.marketplaceAccountId) ?? null,
            campaignGoal: campaignGoalMap.get(campaignKey) ?? null,
            marketplaceAcosTarget: null,
            marketplaceRoasTarget: null,
          });
        const status = campaignInfo?.status ?? "active";
        const saleDays = m.saleDayKeys.size;
        const responseMeta = buildAdsResponseMeta(m.sourceRows, [
          m.marketplaceAccountId,
        ]);
        const financials = calculateAdsItemFinancials({
          marketplace: m.marketplace,
          adRevenue: m.totalAmount,
          organicRevenue: m.organicUnitsAmount,
          adSpend: m.adSpend,
          unitsAds: m.unitsQuantity,
          unitsOrganic: m.organicUnitsQuantity,
          unitCost: null,
          resolvedProductCost: m.productCost,
          hasAllCostData: m.hasAllCostData,
          orderFinancials: orderFinancialsByItem.get(
            `${itemId}:${m.marketplace}:${m.marketplaceAccountId}`,
          ),
        });
        const decision = buildAdsDecision({
          marketplace: m.marketplace,
          status,
          adSpend: m.adSpend,
          totalAmount: m.totalAmount,
          organicUnitsAmount: m.organicUnitsAmount,
          clicks: m.clicks,
          unitsQuantity: m.unitsQuantity,
          saleDays,
          effectiveTargets,
          activeSpendMedian,
          requiredSaleDays,
          entityKind: "item",
          netProfit: financials.netProfit,
          netMargin: financials.netMargin,
        });

        return {
          itemId,
          marketplaceAccountId: m.marketplaceAccountId,
          marketplace: m.marketplace,
          campaignType: m.campaignType,
          metricAvailability: {
            ...responseMeta.metricAvailability,
            financials:
              m.marketplace === "SHOPEE"
                ? financials.fees !== null ||
                  financials.shipping !== null ||
                  financials.accountTax !== null
                  ? ("derived" as const)
                  : ("unavailable" as const)
                : responseMeta.metricAvailability.financials,
          },
          attributionModels: responseMeta.attributionModels,
          title: info?.title?.trim() || itemId,
          thumbnail: info?.thumbnail ?? null,
          campaignId: m.campaignId,
          status: decision.status,
          health: decision.health,
          cost: m.hasAllCostData && m.unitsQuantity > 0
            ? m.productCost / m.unitsQuantity
            : null,
          adSpend: m.adSpend,
          totalAmount: m.totalAmount,
          roas: decision.roas,
          acos: decision.acos,
          clicks: m.clicks,
          unitsQuantity: m.unitsQuantity,
          organicUnitsQuantity: m.organicUnitsQuantity,
          productCost: financials.productCost,
          fees: financials.fees,
          shipping: financials.shipping,
          accountTax: financials.accountTax,
          netProfit: financials.netProfit,
          netMargin: financials.netMargin,
          missingCost: financials.missingCost,
          organicUnitsAmount: m.organicUnitsAmount,
          campaignName: campaignInfo?.campaignName?.trim() || m.campaignId || "",
          acosTarget: effectiveTargets.acosTarget,
          roasTarget: effectiveTargets.roasTarget,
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
      })
      .sort(compareAdsPriorityRows);

    return {
      meta: buildAdsResponseMeta(rows, filters.accountIds),
      items: result,
      total: result.length,
      summary: buildItemsSummary(result),
    };
  }
}

function buildItemsSummary(items: AdsItemRow[]): AdsItemsResponse["summary"] {
  const activeItems = items.filter((item) => !isPausedStatus(item.status));
  const totalAdSpend = items.reduce((sum, item) => sum + item.adSpend, 0);
  const totalAmount = items.reduce((sum, item) => sum + item.totalAmount, 0);
  const totalOrganicAmount = items.reduce(
    (sum, item) => sum + item.organicUnitsAmount,
    0,
  );
  const avgRoas = totalAdSpend > 0 ? totalAmount / totalAdSpend : 0;
  const avgAcos = totalAmount > 0 ? (totalAdSpend / totalAmount) * 100 : 0;
  const hasCompleteFinancials = items.every((item) => item.netProfit !== null);
  const netProfit = hasCompleteFinancials
    ? items.reduce((sum, item) => sum + (item.netProfit ?? 0), 0)
    : null;
  const netMargin =
    netProfit !== null && totalAmount > 0
      ? (netProfit / totalAmount) * 100
      : null;
  const readyRows = activeItems.filter(
    (item) =>
      item.decisionBucket === "ready_to_scale" ||
      item.decisionBucket === "subinvested",
  );
  const outsideRows = activeItems.filter((item) => item.goalStatus === "outside");

  return {
    activeItems: activeItems.length,
    totalAdSpend,
    totalAmount,
    totalOrganicAmount,
    avgRoas,
    avgAcos,
    netProfit,
    netMargin: netMargin !== null ? Math.round(netMargin * 10) / 10 : null,
    radar: {
      acosTarget: commonAdsTarget(activeItems, "acosTarget"),
      roasTarget: commonAdsTarget(activeItems, "roasTarget"),
      avgAcos,
      avgRoas,
      insideCount: activeItems.filter((item) => item.goalStatus === "inside").length,
      nearLimitCount: activeItems.filter((item) => item.goalStatus === "near_limit").length,
      outsideCount: outsideRows.length,
      noGoalCount: activeItems.filter((item) => item.goalStatus === "no_goal").length,
      pausedCount: items.filter((item) => isPausedStatus(item.status)).length,
      criticalCount: activeItems.filter((item) => item.health === "critical").length,
      attentionCount: activeItems.filter((item) => item.health === "warning").length,
      insideGoalCount: activeItems.filter(
        (item) =>
          item.goalStatus === "inside" &&
          item.decisionBucket !== "ready_to_scale" &&
          item.decisionBucket !== "subinvested",
      ).length,
      scaleOpportunityCount: readyRows.length,
      highPerformanceCount: activeItems.filter(
        (item) => item.health === "excellent" && item.goalStatus === "inside",
      ).length,
    },
  };
}
