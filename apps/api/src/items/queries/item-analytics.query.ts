import { Injectable } from "@nestjs/common";
import {
  ItemRepository,
  Marketplace,
  MarketplaceAccountScopeService,
  SnapshotRepository,
  matchesItemCatalogSearch,
} from "@orbmetrics/core";
import { FilterAnalyticsDto } from "../dto/filter-analytics.dto";
import { RevenueOverviewQuery } from "@orbmetrics/core/dashboard-analytics/queries/revenue-overview.query";
import type { RevenueOverviewExecutionResult } from "@orbmetrics/core/dashboard-analytics/queries/revenue-overview.query";
import type { DashboardPeriod } from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";

export type ItemTag =
  | "campiao"
  | "estrela_emergente"
  | "em_queda_rentavel"
  | "em_queda_risco"
  | "estavel"
  | "vendendo_prejuizo";

export interface ItemAnalyticsRow {
  externalId: string;
  marketplace: string;
  marketplaceAccountId: string;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  revenue: number;
  revenueDelta: number;
  soldQty: number;
  soldQtyDelta: number;
  margin: number;       // %
  marginDelta: number;  // pp
  tag: ItemTag;
  // breakdown de custos
  fees: number;
  shipping: number;
  cmv: number;
  tax: number;
  adSpend: number;
  profit: number;
  hasCost: boolean;
}

export interface ItemAnalyticsSummary {
  revenue: number;
  revenueDelta: number;
  totalUnits: number;
  unitsDelta: number;
  profit: number;
  profitDelta: number;
  contributionMargin: number;
  contributionMarginDelta: number; // pp
  avgMargin: number;
  avgMarginDelta: number; // pp
}

export interface ItemTagDistribution {
  tag: ItemTag;
  count: number;
  revenueShare: number; // % do faturamento total (0-100)
}

export interface ItemAnalyticsInsightsSummary {
  activeListings: number;
  soldListings: number;
  highPerformanceListings: number;
  highPerformanceRevenueShare: number;
}

export interface ItemAnalyticsResult {
  items: ItemAnalyticsRow[];
  total: number;
  page: number;
  totalPages: number;
  summary: ItemAnalyticsSummary;
  tagDistribution: ItemTagDistribution[];
  insights: ItemAnalyticsInsightsSummary;
}

@Injectable()
export class ItemAnalyticsQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly itemRepository: ItemRepository,
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly revenueOverviewQuery: RevenueOverviewQuery,
  ) {}

  async execute(
    userId: string,
    dto: FilterAnalyticsDto,
    timezone: string,
  ): Promise<ItemAnalyticsResult> {
    const accountIds = await this.scopeService.resolve(
      userId,
      {
        companyId: dto.companyId,
        marketplace: dto.marketplace as Marketplace | undefined,
        marketplaceAccountId: dto.marketplaceAccountId,
      },
    );

    // A Dashboard é a fonte canônica para os totais do período. Reutilizar o
    // mesmo Query Object impede divergência de range, timezone e fórmulas.
    const canonical = await this.revenueOverviewQuery.executeWithSharedData(
      userId,
      {
        marketplace: dto.marketplace as Marketplace | undefined,
        marketplaceAccountId: dto.marketplaceAccountId,
        period: dto.period as DashboardPeriod | undefined,
        dateFrom: dto.dateFrom,
        dateTo: dto.dateTo,
        timezone,
        accountIds,
      },
    );
    const current = {
      dateFrom: canonical.shared.dateFrom,
      dateTo: canonical.shared.dateTo,
    };
    const prev = canonical.shared.previous;

    // Step 3 — Fetch current + previous snapshot aggregates in parallel
    const [currAgg, prevAgg] = await Promise.all([
      this.snapshotRepository.getTopItems(
        userId,
        {
          marketplace: dto.marketplace as any,
          dateFrom: current.dateFrom,
          dateTo: current.dateTo,
          accountIds,
        },
        10000,
      ),
      this.snapshotRepository.getTopItems(
        userId,
        {
          marketplace: dto.marketplace as any,
          dateFrom: prev.dateFrom,
          dateTo: prev.dateTo,
          accountIds,
        },
        10000,
      ),
    ]);

    // Step 4 — Fetch fees for current + previous periods in parallel
    const [currAdSpendMap, prevAdSpendMap, currCmvMap, prevCmvMap, activeListingsInScope] =
      await Promise.all([
        this.snapshotRepository.getAdSpendByItem(userId, {
          marketplace: dto.marketplace as any,
          dateFrom: current.dateFrom,
          dateTo: current.dateTo,
          accountIds,
        }),
        this.snapshotRepository.getAdSpendByItem(userId, {
          marketplace: dto.marketplace as any,
          dateFrom: prev.dateFrom,
          dateTo: prev.dateTo,
          accountIds,
        }),
        this.snapshotRepository.getItemCostAggregates(userId, {
          marketplace: dto.marketplace as any,
          dateFrom: current.dateFrom,
          dateTo: current.dateTo,
          accountIds,
        }),
        this.snapshotRepository.getItemCostAggregates(userId, {
          marketplace: dto.marketplace as any,
          dateFrom: prev.dateFrom,
          dateTo: prev.dateTo,
          accountIds,
        }),
        this.itemRepository.countActiveForAnalytics(userId, {
          marketplace: dto.marketplace as Marketplace | undefined,
          accountIds,
          sku: dto.sku,
        }),
      ]);
    const currentCosts = canonical.shared.costs.current.itemBreakdown;
    const previousCosts = canonical.shared.costs.previous.itemBreakdown;
    const currFees = currentCosts?.feesByItem ?? new Map<string, number>();
    const prevFeesMap = previousCosts?.feesByItem ?? new Map<string, number>();
    const currShippingMap =
      currentCosts?.shippingByItem ?? new Map<string, number>();
    const prevShippingMap =
      previousCosts?.shippingByItem ?? new Map<string, number>();
    const currAccountTaxMap =
      currentCosts?.accountTaxByItem ?? new Map<string, number>();
    const prevAccountTaxMap =
      previousCosts?.accountTaxByItem ?? new Map<string, number>();

    // Step 4.5 — Exclude items with no units sold in the current period
    const activeCurrAgg = currAgg.filter((a) => a.soldQty > 0);

    // Step 5 — Fetch item metadata for all externalIds from current aggregates
    const externalIds = activeCurrAgg.map((a) => a.externalId);
    const items = await this.itemRepository.findByExternalIdsForScope(userId, externalIds, {
      marketplace: dto.marketplace as Marketplace | undefined,
      accountIds,
    });

    const itemMap = new Map<
      string,
      {
        title: string;
        thumbnail: string | null;
        sku: string | null;
        status: string;
      }
    >();
    for (const item of items) {
      itemMap.set(
        `${item.externalId}:${item.marketplace}:${item.marketplaceAccountId}`,
        {
          title: item.title,
          thumbnail: item.thumbnail,
          sku: this._resolveDisplaySku(item),
          status: item.status,
        },
      );
    }

    // Step 6 — Build prevMap from previous aggregates
    const prevMap = new Map<string, { revenue: number; soldQty: number }>();
    for (const p of prevAgg) {
      prevMap.set(`${p.externalId}:${p.marketplace}:${p.marketplaceAccountId}`, {
        revenue: p.revenue,
        soldQty: p.soldQty,
      });
    }

    // Step 7 — Compute per-item rows
    const allRows: ItemAnalyticsRow[] = activeCurrAgg.map((a) => {
      const key = `${a.externalId}:${a.marketplace}:${a.marketplaceAccountId}`;
      const meta = itemMap.get(key);
      const prevEntry = prevMap.get(key) ?? { revenue: 0, soldQty: 0 };

      const revenueDelta = this._calcDelta(a.revenue, prevEntry.revenue);
      const soldQtyDelta = this._calcDelta(a.soldQty, prevEntry.soldQty);

      const fees = currFees.get(key) ?? a.revenue * 0.14;
      const shipping = currShippingMap.get(key) ?? 0;
      const canonicalCmv = currCmvMap.get(key);
      const cmv = canonicalCmv?.cmv ?? 0;
      const accountTax = currAccountTaxMap.get(key) ?? 0;
      const adSpend = currAdSpendMap.get(key) ?? 0;
      const profit = a.revenue - fees - shipping - cmv - adSpend - accountTax;
      const margin =
        a.revenue > 0 ? Math.round((profit / a.revenue) * 1000) / 10 : 0;

      const prevFeesValue = prevFeesMap.get(key) ?? prevEntry.revenue * 0.14;
      const prevShipping = prevShippingMap.get(key) ?? 0;
      const prevCmv = prevCmvMap.get(key)?.cmv ?? 0;
      const prevAccountTax = prevAccountTaxMap.get(key) ?? 0;
      const prevAdSpend = prevAdSpendMap.get(key) ?? 0;
      const prevProfit =
        prevEntry.revenue -
        prevFeesValue -
        prevShipping -
        prevCmv -
        prevAdSpend -
        prevAccountTax;
      const prevMargin =
        prevEntry.revenue > 0
          ? Math.round((prevProfit / prevEntry.revenue) * 1000) / 10
          : 0;

      const marginDelta = Math.round((margin - prevMargin) * 10) / 10;
      const tag = this._classifyTag(revenueDelta, soldQtyDelta, margin);

      return {
        externalId: a.externalId,
        marketplace: a.marketplace,
        marketplaceAccountId: a.marketplaceAccountId,
        title: meta?.title ?? a.externalId,
        thumbnail: meta?.thumbnail ?? null,
        sku: meta?.sku ?? null,
        revenue: a.revenue,
        revenueDelta,
        soldQty: a.soldQty,
        soldQtyDelta,
        margin,
        marginDelta,
        tag,
        fees,
        shipping,
        cmv,
        tax: accountTax,
        adSpend,
        profit,
        hasCost: canonicalCmv?.hasAllCostData ?? false,
      };
    });

    // Step 8 — Apply in-memory filters (catalog search and tag)
    let filtered = allRows;
    if (dto.sku) {
      filtered = filtered.filter((row) =>
        matchesItemCatalogSearch(
          {
            title: row.title,
            sku: row.sku,
            externalId: row.externalId,
          },
          dto.sku!,
        ),
      );
    }
    if (dto.tag) {
      filtered = filtered.filter((r) => r.tag === dto.tag);
    }

    // Step 9 — Compute summary from the currently filtered list
    let totalRevenue = 0;
    let totalPrevRevenue = 0;
    let totalUnits = 0;
    let totalPrevUnits = 0;
    let totalProfit = 0;
    let totalPrevProfit = 0;
    let totalContributionProfit = 0;
    let totalPrevContributionProfit = 0;

    for (const row of filtered) {
      const key = `${row.externalId}:${row.marketplace}:${row.marketplaceAccountId}`;
      const prevEntry = prevMap.get(key) ?? { revenue: 0, soldQty: 0 };

      totalRevenue += row.revenue;
      totalPrevRevenue += prevEntry.revenue;
      totalUnits += row.soldQty;
      totalPrevUnits += prevEntry.soldQty;

      const fees = currFees.get(key) ?? row.revenue * 0.14;
      const shipping = currShippingMap.get(key) ?? 0;
      const cmv = row.cmv;
      const accountTax = currAccountTaxMap.get(key) ?? 0;
      const adSpend = currAdSpendMap.get(key) ?? 0;
      totalProfit += row.revenue - fees - shipping - cmv - adSpend - accountTax;
      totalContributionProfit += row.revenue - fees - shipping - cmv - accountTax;

      const prevFeesValue = prevFeesMap.get(key) ?? prevEntry.revenue * 0.14;
      const prevShipping = prevShippingMap.get(key) ?? 0;
      const prevCmv = prevCmvMap.get(key)?.cmv ?? 0;
      const prevAccountTax = prevAccountTaxMap.get(key) ?? 0;
      const prevAdSpend = prevAdSpendMap.get(key) ?? 0;
      totalPrevProfit +=
        prevEntry.revenue -
        prevFeesValue -
        prevShipping -
        prevCmv -
        prevAdSpend -
        prevAccountTax;
      totalPrevContributionProfit +=
        prevEntry.revenue -
        prevFeesValue -
        prevShipping -
        prevCmv -
        prevAccountTax;
    }

    const contributionMargin =
      totalRevenue > 0
        ? Math.round((totalContributionProfit / totalRevenue) * 1000) / 10
        : 0;
    const prevContributionMargin =
      totalPrevRevenue > 0
        ? Math.round((totalPrevContributionProfit / totalPrevRevenue) * 1000) / 10
        : 0;

    const avgMargin =
      totalRevenue > 0
        ? Math.round((totalProfit / totalRevenue) * 1000) / 10
        : 0;
    const prevAvgMargin =
      totalPrevRevenue > 0
        ? Math.round((totalPrevProfit / totalPrevRevenue) * 1000) / 10
        : 0;

    const filteredSummary: ItemAnalyticsSummary = {
      revenue: totalRevenue,
      revenueDelta: this._calcDelta(totalRevenue, totalPrevRevenue),
      totalUnits,
      unitsDelta: this._calcDelta(totalUnits, totalPrevUnits),
      profit: totalProfit,
      profitDelta: this._calcDelta(totalProfit, totalPrevProfit),
      contributionMargin,
      contributionMarginDelta:
        Math.round((contributionMargin - prevContributionMargin) * 10) / 10,
      avgMargin,
      avgMarginDelta: Math.round((avgMargin - prevAvgMargin) * 10) / 10,
    };
    const summary =
      dto.sku || dto.tag
        ? filteredSummary
        : this._buildCanonicalSummary(canonical);

    // Step 10 — Compute tag distribution from the currently filtered rows
    const tagMap = new Map<ItemTag, { count: number; revenue: number }>();
    for (const row of filtered) {
      const entry = tagMap.get(row.tag) ?? { count: 0, revenue: 0 };
      entry.count++;
      entry.revenue += row.revenue;
      tagMap.set(row.tag, entry);
    }
    const tagDistribution: ItemTagDistribution[] = Array.from(tagMap.entries())
      .map(([tag, data]) => ({
        tag,
        count: data.count,
        revenueShare:
          totalRevenue > 0
            ? Math.round((data.revenue / totalRevenue) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.revenueShare - a.revenueShare);

    // Step 11 — Sort filtered rows by revenue descending, then paginate
    const sorted = filtered.sort((a, b) => b.revenue - a.revenue);
    const total = sorted.length;
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 50;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const paginatedItems = sorted.slice((page - 1) * limit, page * limit);
    const activeListings = dto.tag
      ? sorted.filter((row) => {
          const key = `${row.externalId}:${row.marketplace}:${row.marketplaceAccountId}`;
          return itemMap.get(key)?.status === "active";
        }).length
      : activeListingsInScope;
    const insights = this._buildInsightsSummary(sorted, totalRevenue, activeListings);

    // Step 12 — Return result
    return {
      items: paginatedItems,
      total,
      page,
      totalPages,
      summary,
      tagDistribution,
      insights,
    };
  }

  private _buildCanonicalSummary(
    canonical: RevenueOverviewExecutionResult,
  ): ItemAnalyticsSummary {
    const summary = canonical.summary;
    const previousRevenue = canonical.shared.previousRows.reduce(
      (total, row) => total + row.revenue,
      0,
    );
    const previousContributionProfit =
      previousRevenue -
      canonical.shared.costs.previous.fees -
      canonical.shared.costs.previous.shipping -
      canonical.shared.costs.previous.accountTax -
      canonical.shared.itemPerformance.previous.cmv;
    const previousContributionMargin =
      previousRevenue > 0
        ? (previousContributionProfit / previousRevenue) * 100
        : 0;
    const previousProfit =
      previousContributionProfit - canonical.shared.previousAdSpend;
    const previousMargin =
      previousRevenue > 0 ? (previousProfit / previousRevenue) * 100 : 0;
    const contributionMargin = summary.contributionMargin ?? 0;
    const avgMargin = summary.netMarginAfterAds ?? 0;

    return {
      revenue: summary.totalRevenue ?? 0,
      revenueDelta: summary.totalRevenueDelta,
      totalUnits: summary.totalUnits,
      unitsDelta: summary.totalUnitsDelta,
      profit: summary.netProfitAfterAds ?? 0,
      profitDelta: summary.netProfitAfterAdsDelta,
      contributionMargin,
      contributionMarginDelta:
        Math.round((contributionMargin - previousContributionMargin) * 10) / 10,
      avgMargin,
      avgMarginDelta: Math.round((avgMargin - previousMargin) * 10) / 10,
    };
  }

  private _calcDelta(curr: number, prev: number): number {
    if (prev === 0) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / Math.abs(prev)) * 1000) / 10;
  }

  private _classifyTag(
    revenueDelta: number,
    soldQtyDelta: number,
    margin: number,
  ): ItemTag {
    const declining = revenueDelta <= -2 || soldQtyDelta <= -5;
    const growing = revenueDelta >= 10;
    const strongGrowth = revenueDelta >= 30;
    const profitable = margin >= 15;
    if (margin < 0) return "vendendo_prejuizo";
    if (strongGrowth && profitable) return "campiao";
    if (growing) return "estrela_emergente";
    if (declining && profitable) return "em_queda_rentavel";
    if (declining || margin < 5) return "em_queda_risco";
    return "estavel";
  }

  private _buildInsightsSummary(
    rows: ItemAnalyticsRow[],
    totalRevenue: number,
    activeListings: number,
  ): ItemAnalyticsInsightsSummary {
    if (rows.length === 0 || totalRevenue <= 0) {
      return {
        activeListings,
        soldListings: rows.length,
        highPerformanceListings: 0,
        highPerformanceRevenueShare: 0,
      };
    }

    let cumulativeRevenue = 0;
    let highPerformanceListings = 0;

    for (const row of rows) {
      if (cumulativeRevenue >= totalRevenue * 0.8) break;
      cumulativeRevenue += row.revenue;
      highPerformanceListings++;
    }

    return {
      activeListings,
      soldListings: rows.length,
      highPerformanceListings,
      highPerformanceRevenueShare:
        Math.round((cumulativeRevenue / totalRevenue) * 1000) / 10,
    };
  }

  private _resolveDisplaySku(item: {
    sku: string | null;
    variations?: Array<{ sku: string | null }>;
  }): string | null {
    const parentSku = item.sku?.trim() || null;
    if (parentSku) return parentSku;

    const variationSkus = (item.variations ?? [])
      .map((variation) => variation.sku?.trim())
      .filter((sku): sku is string => Boolean(sku));

    if (variationSkus.length === 0) return null;
    return variationSkus.join(", ");
  }
}
