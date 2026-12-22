import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AdsGoalRepository } from "../../ads-goals/ads-goal.repository";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { ItemRepository } from "../../items/item.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { type DailyAdCampaignSnapshotRow, type DailyAdItemSnapshotRow } from "../../snapshots/interfaces/i-ads-snapshot.repository";
import { resolveAdsFiltersDateRange } from "../ads-date-range.helpers";
import { formatInTimeZone } from "date-fns-tz";
import {
  AdsFilters,
  AdsCampaignDetailResponse,
  AdsChartPoint,
  AdsItemRow,
} from "../interfaces/i-ads.service";
import {
  buildAdsDecision,
  compareAdsPriorityRows,
  median,
  normalizeStatus,
  resolveAdsEffectiveTargets,
  resolveRequiredSaleDays,
} from "./ads-decision.helpers";
import {
  type AdsOrderFinancials,
  calculateAdsItemFinancials,
  loadSnapshotFinancialsByItem,
  resolveAdsAttributedProductCost,
} from "./ads-item-financials.helpers";
import { buildAdsResponseMeta } from "./ads-response-meta.helpers";
import { resolveAdsCampaignStructure } from "./ads-campaign-structure.helpers";
import { projectShopeeSingleItemCampaignRows } from "./ads-shopee-single-item-projection.helpers";

@Injectable()
export class AdsCampaignDetailQuery {
  constructor(
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly itemRepository: ItemRepository,
    private readonly adsGoalRepository: AdsGoalRepository,
    private readonly snapshotRepository: SnapshotRepository,
  ) {}

  async execute(
    userId: string,
    campaignId: string,
    filters: AdsFilters,
  ): Promise<AdsCampaignDetailResponse> {
    const { dateFrom, dateTo } = resolveAdsFiltersDateRange(filters);
    const accountIds = filters.accountIds;
    const identityRows = await this.adsSnapshotRepository.getLatestCampaignsByUserId(
      userId,
      campaignId,
      {
        marketplace: filters.marketplace,
        accountIds,
      },
    );

    if (identityRows.length === 0) {
      throw new NotFoundException(`Campaign ${campaignId} not found`);
    }

    if (!filters.marketplaceAccountId && identityRows.length > 1) {
      throw new BadRequestException(
        `Campaign ${campaignId} is ambiguous across multiple marketplace accounts`,
      );
    }

    const identityRow = filters.marketplaceAccountId
      ? identityRows.find(
          (row) => row.marketplaceAccountId === filters.marketplaceAccountId,
        )
      : identityRows[0];
    if (!identityRow) {
      throw new NotFoundException(`Campaign ${campaignId} not found`);
    }

    const resolvedAccountIds = [identityRow.marketplaceAccountId];
    const [
      campaignRows,
      itemRows,
      accountGoals,
      campaignGoals,
      dailyCosts,
      periodCosts,
    ] = await Promise.all([
      this.adsSnapshotRepository.getCampaignsByUserId(userId, {
        marketplace: filters.marketplace,
        campaignId,
        dateFrom,
        dateTo,
        accountIds: resolvedAccountIds,
      }),
      this.adsSnapshotRepository.getItemsByUserId(userId, {
        marketplace: filters.marketplace,
        campaignId,
        dateFrom,
        dateTo,
        accountIds: resolvedAccountIds,
      }),
      this.adsGoalRepository.findAccountGoalsByAccountIds(userId, resolvedAccountIds),
      this.adsGoalRepository.findCampaignGoalsByAccountIds(userId, resolvedAccountIds),
      this.snapshotRepository.getDailyItemCostAggregates(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds: resolvedAccountIds,
      }),
      this.snapshotRepository.getItemCostAggregates(userId, {
        marketplace: filters.marketplace,
        dateFrom,
        dateTo,
        accountIds: resolvedAccountIds,
      }),
    ]);
    const effectiveItemRows = projectShopeeSingleItemCampaignRows(
      itemRows,
      campaignRows,
    );
    const financialsByItem = effectiveItemRows.length > 0
      ? await loadSnapshotFinancialsByItem({
          userId,
          dateFrom,
          dateTo,
          marketplace: filters.marketplace,
          accountIds: resolvedAccountIds,
          snapshotRepository: this.snapshotRepository,
        })
      : new Map<string, AdsOrderFinancials>();
    const hasDataInPeriod = campaignRows.length > 0;
    const sourceCampaignRow =
      campaignRows[campaignRows.length - 1] ?? identityRow;
    const marketplaceAccountId = identityRow.marketplaceAccountId;
    const accountGoal =
      accountGoals.find((goal) => goal.marketplaceAccountId === marketplaceAccountId) ?? null;
    const campaignGoal =
      campaignGoals.find(
        (goal) =>
          goal.marketplaceAccountId === marketplaceAccountId &&
          goal.campaignId === campaignId,
      ) ?? null;

    // Aggregate campaign KPIs
    let adSpend = 0, totalAmount = 0, clicks = 0, prints = 0, unitsQuantity = 0;
    let organicUnitsAmount = 0, unitsAds = 0, unitsOrganic = 0, sovNumerator = 0;
    let acosTarget: number | null = sourceCampaignRow.acosTarget;
    let roasTarget: number | null = sourceCampaignRow.roasTarget;
    let strategy: string | null = sourceCampaignRow.strategy;
    const campaignName = sourceCampaignRow.campaignName?.trim() || campaignId;
    const status = normalizeStatus(sourceCampaignRow.status);
    const campaignType =
      (sourceCampaignRow as DailyAdCampaignSnapshotRow & {
        campaignType?: string | null;
      }).campaignType ?? null;
    const campaignSaleDayKeys = new Set<string>();

    for (const r of campaignRows) {
      const saleDayKey = formatInTimeZone(r.date, "UTC", "yyyy-MM-dd");
      adSpend += r.adSpend;
      totalAmount += r.totalAmount;
      clicks += r.clicks;
      prints += r.prints;
      unitsQuantity += r.unitsQuantity;
      organicUnitsAmount += r.organicUnitsAmount ?? 0;
      unitsAds += r.advertisingItemsQuantity ?? 0;
      unitsOrganic += r.organicUnitsQuantity ?? 0;
      sovNumerator += (r.sov ?? 0) * r.adSpend;
      if (r.totalAmount > 0 || r.unitsQuantity > 0) {
        campaignSaleDayKeys.add(saleDayKey);
      }
      if (r.acosTarget !== null) acosTarget = r.acosTarget;
      if (r.roasTarget != null) roasTarget = r.roasTarget;
      if (r.strategy) strategy = r.strategy;
    }

    const effectiveTargets = resolveAdsEffectiveTargets({
      accountGoal,
      campaignGoal,
      marketplaceAcosTarget: acosTarget,
      marketplaceRoasTarget: roasTarget,
    });
    acosTarget = effectiveTargets.acosTarget;
    roasTarget = effectiveTargets.roasTarget;

    const requiredSaleDays = resolveRequiredSaleDays(dateFrom, dateTo);
    const ctr = prints > 0 ? clicks / prints : 0;
    const cpc = clicks > 0 ? adSpend / clicks : 0;
    const sov = adSpend > 0 ? sovNumerator / adSpend : 0;

    // Chart data (daily)
    const byDay = new Map<string, { adSpend: number; totalAmount: number; organicUnitsAmount: number }>();
    for (const r of campaignRows) {
      const key = formatInTimeZone(r.date, "UTC", "yyyy-MM-dd");
      const ex = byDay.get(key);
      if (ex) {
        ex.adSpend += r.adSpend;
        ex.totalAmount += r.totalAmount;
        ex.organicUnitsAmount += r.organicUnitsAmount ?? 0;
      } else {
        byDay.set(key, { adSpend: r.adSpend, totalAmount: r.totalAmount, organicUnitsAmount: r.organicUnitsAmount ?? 0 });
      }
    }
    const chartData: AdsChartPoint[] = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, ...v }));

    // Item aggregation + join with Item table for title/thumbnail/cost
    const itemAgg = new Map<
      string,
      {
        itemId: string;
        marketplaceAccountId: string;
        marketplace: DailyAdItemSnapshotRow["marketplace"];
        campaignType: string | null;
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

    for (const r of effectiveItemRows) {
      const key = `${r.itemId}:${r.marketplaceAccountId}`;
      const saleDayKey = formatInTimeZone(r.date, "UTC", "yyyy-MM-dd");
      const dailyCost = dailyCosts.get(
        `${r.itemId}:${r.marketplace}:${r.marketplaceAccountId}:${r.date.toISOString()}`,
      );
      const resolvedCost = resolveAdsAttributedProductCost({
        units: r.unitsQuantity,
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
              .campaignType ?? campaignType,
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

    const itemIds = [...new Set(Array.from(itemAgg.values()).map((value) => value.itemId))];
    const items = itemIds.length > 0
      ? await this.itemRepository.findByExternalIdsForScope(userId, itemIds, {
          marketplace: filters.marketplace,
          accountIds: resolvedAccountIds,
        })
      : [];

    const itemByExternalId = new Map(
      items.map((item) => [`${item.externalId}:${item.marketplaceAccountId}`, item]),
    );
    const activeSpendMedian = median(
      Array.from(itemAgg.values())
        .map((item) => item.adSpend)
        .filter((value) => value > 0),
    );

    const itemRows2: AdsItemRow[] = Array.from(itemAgg.entries()).map(([, m]) => {
      const itemId = m.itemId;
      const info = itemByExternalId.get(`${itemId}:${m.marketplaceAccountId}`);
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
        orderFinancials: financialsByItem.get(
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
        campaignId,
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
        campaignName,
        acosTarget,
        roasTarget,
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
    }).sort(compareAdsPriorityRows);

    const hasCompleteFinancials = itemRows2.every(
      (item) => item.netProfit !== null,
    );
    const netProfit = hasCompleteFinancials
      ? Math.round(
          itemRows2.reduce((sum, item) => sum + (item.netProfit ?? 0), 0) * 100,
        ) / 100
      : null;
    const netMargin =
      netProfit !== null && totalAmount > 0
        ? Math.round(((netProfit / totalAmount) * 100) * 10) / 10
        : null;
    const campaignDecision = buildAdsDecision({
      marketplace: identityRow.marketplace,
      status,
      adSpend,
      totalAmount,
      organicUnitsAmount,
      clicks,
      unitsQuantity,
      saleDays: campaignSaleDayKeys.size,
      effectiveTargets,
      activeSpendMedian: adSpend,
      requiredSaleDays,
      entityKind: "campaign",
      netProfit,
      netMargin,
    });
    const structure = resolveAdsCampaignStructure(
      identityRow.marketplace,
      new Set(effectiveItemRows.map((row) => row.itemId)),
    );

    return {
      meta: buildAdsResponseMeta(campaignRows, resolvedAccountIds),
      hasDataInPeriod,
      campaign: {
        campaignId,
        marketplaceAccountId,
        marketplace: identityRow.marketplace,
        campaignType,
        ...structure,
        campaignName,
        status: campaignDecision.status,
        health: campaignDecision.health,
        acosTarget,
        strategy,
        roasTarget,
      },
      kpis: {
        adSpend,
        totalAmount,
        roas: campaignDecision.roas,
        acos: campaignDecision.acos,
        clicks,
        prints,
        ctr,
        cpc,
        organicUnitsAmount,
        unitsAds,
        unitsOrganic,
        sov,
      },
      chartData,
      items: itemRows2,
    };
  }
}
