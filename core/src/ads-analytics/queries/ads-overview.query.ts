import { Injectable } from "@nestjs/common";
import { AdsGoalRepository } from "../../ads-goals/ads-goal.repository";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { resolveAdsFiltersDateRange } from "../ads-date-range.helpers";
import {
  AdsFilters,
  AdsOverviewResponse,
  AdsChartPoint,
  AdsAlert,
  AdsGoalStatus,
  computeCampaignHealth,
} from "../interfaces/i-ads.service";
import { formatInTimeZone } from "date-fns-tz";
import { buildAdsOverviewKpis } from "./ads-overview-kpis.helpers";
import {
  adsAvailabilityForRow,
  buildAdsResponseMeta,
} from "./ads-response-meta.helpers";

@Injectable()
export class AdsOverviewQuery {
  constructor(
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly snapshotRepository: SnapshotRepository,
    private readonly adsGoalRepository: AdsGoalRepository,
  ) {}

  async execute(userId: string, filters: AdsFilters): Promise<AdsOverviewResponse> {
    const { dateFrom, dateTo } = resolveAdsFiltersDateRange(filters);
    const snapshotFilters = {
      marketplace: filters.marketplace,
      dateFrom,
      dateTo,
      accountIds: filters.accountIds,
    };
    const singleAccountId =
      filters.accountIds?.length === 1 ? filters.accountIds[0] : null;

    const [adRollups, revenueRows, campaignRows, accountGoals] = await Promise.all([
      this.adsSnapshotRepository.getDailyAccountRollupsByUserId(userId, snapshotFilters),
      this.snapshotRepository.getRevenue(userId, snapshotFilters),
      this.adsSnapshotRepository.getCampaignsByUserId(userId, snapshotFilters),
      singleAccountId
        ? this.adsGoalRepository.findAccountGoalsByAccountIds(userId, [singleAccountId])
        : Promise.resolve([]),
    ]);

    // ── KPIs ─────────────────────────────────────────────────────────────────
    const totalAdSpend = adRollups.reduce((s, r) => s + r.adSpend, 0);
    const totalAmount = adRollups.reduce((s, r) => s + r.totalAmount, 0);
    const totalClicks = adRollups.reduce((s, r) => s + r.clicks, 0);
    const totalPrints = adRollups.reduce((s, r) => s + r.prints, 0);

    const organicRevenueRows = adRollups.filter(
      (row) => adsAvailabilityForRow(row).organicRevenue !== "unavailable",
    );
    const totalOrganicUnitsAmount = organicRevenueRows.length > 0
      ? organicRevenueRows.reduce((sum, row) => sum + (row.organicUnitsAmount ?? 0), 0)
      : null;
    const sovRows = adRollups.filter(
      (row) => adsAvailabilityForRow(row).sov !== "unavailable",
    );
    const sovSpend = sovRows.reduce((sum, row) => sum + row.adSpend, 0);
    const avgSov = sovRows.length === 0
      ? null
      : sovSpend > 0
        ? sovRows.reduce((sum, row) => sum + (row.sov ?? 0) * row.adSpend, 0) / sovSpend
        : 0;
    const totalUnitsAds = campaignRows.reduce((s, r) => s + (r.unitsQuantity ?? 0), 0);
    const organicUnitRows = campaignRows.filter(
      (row) => adsAvailabilityForRow(row).organicUnits !== "unavailable",
    );
    const totalUnitsOrganic = organicUnitRows.length > 0
      ? organicUnitRows.reduce((sum, row) => sum + (row.organicUnitsQuantity ?? 0), 0)
      : null;

    // TACOS — adSpend / total store revenue
    const grossRevenue = revenueRows.reduce((s, r) => s + r.revenue, 0);
    const kpis = buildAdsOverviewKpis({
      adSpend: totalAdSpend,
      adsRevenue: totalAmount,
      grossRevenue,
      clicks: totalClicks,
      prints: totalPrints,
      unitsAds: totalUnitsAds,
      unitsOrganic: totalUnitsOrganic,
      sov: avgSov,
    });

    // ── Chart data (daily adSpend + totalAmount + organicUnitsAmount) ─────────
    const byDay = new Map<string, { adSpend: number; totalAmount: number; organicUnitsAmount: number; organicAvailable: boolean }>();

    for (const r of adRollups) {
      // date is UTC-midnight key — format directly in UTC (no timezone conversion needed)
      const key = formatInTimeZone(r.date, "UTC", "yyyy-MM-dd");
      const ex = byDay.get(key);
      if (ex) {
        ex.adSpend += r.adSpend;
        ex.totalAmount += r.totalAmount;
        if (adsAvailabilityForRow(r).organicRevenue !== "unavailable") {
          ex.organicUnitsAmount += r.organicUnitsAmount ?? 0;
          ex.organicAvailable = true;
        }
      } else {
        const organicAvailable =
          adsAvailabilityForRow(r).organicRevenue !== "unavailable";
        byDay.set(key, {
          adSpend: r.adSpend,
          totalAmount: r.totalAmount,
          organicUnitsAmount: organicAvailable ? (r.organicUnitsAmount ?? 0) : 0,
          organicAvailable,
        });
      }
    }

    const chartData: AdsChartPoint[] = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        adSpend: v.adSpend,
        totalAmount: v.totalAmount,
        organicUnitsAmount: v.organicAvailable ? v.organicUnitsAmount : null,
      }));

    // ── Alerts — aggregate campaign health across period ──────────────────────
    // Campaign ids are only unique inside a marketplace account.
    const campaignAgg = new Map<
      string,
      { adSpend: number; totalAmount: number; acosTarget: number | null; campaignName: string }
    >();

    for (const r of campaignRows) {
      const campaignIdentity = `${r.marketplaceAccountId}:${r.campaignId}`;
      const ex = campaignAgg.get(campaignIdentity);
      if (ex) {
        ex.adSpend += r.adSpend;
        ex.totalAmount += r.totalAmount;
        // use most recent acosTarget (last row in sorted results)
        if (r.acosTarget !== null) ex.acosTarget = r.acosTarget;
      } else {
        campaignAgg.set(campaignIdentity, {
          adSpend: r.adSpend,
          totalAmount: r.totalAmount,
          acosTarget: r.acosTarget,
          campaignName: r.campaignName,
        });
      }
    }

    let criticalCount = 0;
    let warningCount = 0;

    for (const [, c] of campaignAgg) {
      const campaignAcos = c.totalAmount > 0 ? (c.adSpend / c.totalAmount) * 100 : 0;
      const health = computeCampaignHealth(campaignAcos, c.acosTarget, null);
      if (health === "critical") criticalCount++;
      else if (health === "warning") warningCount++;
    }

    const alerts: AdsAlert[] = [];
    if (criticalCount > 0) {
      alerts.push({
        type: "critical",
        message: `${criticalCount} campanha${criticalCount > 1 ? "s" : ""} com ACOS crítico`,
        count: criticalCount,
      });
    }
    if (warningCount > 0) {
      alerts.push({
        type: "warning",
        message: `${warningCount} campanha${warningCount > 1 ? "s" : ""} com ACOS acima da meta`,
        count: warningCount,
      });
    }

    const adsAmount = totalAmount;
    const organicWithAds = totalOrganicUnitsAmount;
    const meta = buildAdsResponseMeta(adRollups, filters.accountIds);
    const organicWithoutAds =
      meta.metricAvailability.organicRevenue === "available" ||
      meta.metricAvailability.organicRevenue === "derived"
        ? Math.max(0, grossRevenue - adsAmount - (organicWithAds ?? 0))
        : null;
    const marketplaces = new Set(adRollups.map((row) => row.marketplace));
    const responseMarketplace = filters.marketplace ??
      (marketplaces.size === 1 ? [...marketplaces][0] ?? null : null);

    return {
      meta,
      marketplace: responseMarketplace,
      marketplaceAccountId: singleAccountId,
      metricAvailability: meta.metricAvailability,
      attributionModels: meta.attributionModels,
      kpis: {
        ...kpis,
        organicUnitsAmount: totalOrganicUnitsAmount,
      },
      tacosGoal: {
        marketplaceAccountId: singleAccountId,
        target: accountGoals[0]?.tacosTarget ?? null,
        status: resolveTacosGoalStatus(
          kpis.tacos,
          accountGoals[0]?.tacosTarget ?? null,
        ),
      },
      chartData,
      alerts,
      salesBreakdown: { adsAmount, organicWithAds, organicWithoutAds },
    };
  }
}

function resolveTacosGoalStatus(
  tacos: number | null,
  target: number | null,
): AdsGoalStatus {
  if (tacos === null || target === null || target <= 0) return "no_goal";
  if (tacos > target) return "outside";
  if (tacos >= target * 0.9) return "near_limit";
  return "inside";
}
