import { Injectable } from "@nestjs/common";
import { CacheService, MarketplaceAccountScopeService } from "@orbmetrics/core";
import { RevenueOverviewQuery } from "@orbmetrics/core/dashboard-analytics/queries/revenue-overview.query";
import { RevenueChartQuery } from "@orbmetrics/core/dashboard-analytics/queries/revenue-chart.query";
import { TopItemsQuery } from "@orbmetrics/core/dashboard-analytics/queries/top-items.query";
import { MarketplaceBreakdownQuery } from "./queries/marketplace-breakdown.query";
import { SalesHeatmapQuery } from "./queries/sales-heatmap.query";
import { AccountAwardsQuery } from "./queries/account-awards.query";
import { MissingProductCostsNoticeQuery } from "./queries/missing-product-costs-notice.query";
import { ShippingCostAlertQuery } from "./queries/shipping-cost-alert.query";
import { SalesByStateQuery } from "./queries/sales-by-state.query";
import { RevenueForecastQuery } from "./queries/revenue-forecast.query";
import {
  IDashboardService,
  DashboardFilters,
  DashboardOverviewResult,
  DashboardTopItem,
  ABCItem,
  DashboardAbcMetric,
  SalesHeatmapResult,
  DashboardAccountAward,
  DashboardMissingProductCostsNotice,
  DashboardShippingCostAlert,
  SalesByStateResult,
  RevenueForecastResult,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import {
  resolveEventFiltersDateRange,
  resolveFiltersDateRange,
} from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";

const CACHE_TTL = 5 * 60; // 5 minutos

@Injectable()
export class DashboardService implements IDashboardService {
  constructor(
    private readonly revenueOverviewQuery: RevenueOverviewQuery,
    private readonly revenueChartQuery: RevenueChartQuery,
    private readonly topItemsQuery: TopItemsQuery,
    private readonly marketplaceBreakdownQuery: MarketplaceBreakdownQuery,
    private readonly salesHeatmapQuery: SalesHeatmapQuery,
    private readonly accountAwardsQuery: AccountAwardsQuery,
    private readonly missingProductCostsNoticeQuery: MissingProductCostsNoticeQuery,
    private readonly shippingCostAlertQuery: ShippingCostAlertQuery,
    private readonly salesByStateQuery: SalesByStateQuery,
    private readonly revenueForecastQuery: RevenueForecastQuery,
    private readonly cacheService: CacheService,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async getRevenueForecast(
    userId: string,
    filters: DashboardFilters,
  ): Promise<RevenueForecastResult> {
    const scope = await this.scopeService.resolveWithAccounts(userId, filters);
    return this.revenueForecastQuery.execute(
      userId,
      { ...filters, accountIds: scope.accountIds },
      scope.accounts,
    );
  }

  async getOverview(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardOverviewResult> {
    const scope = await this.scopeService.resolveWithAccounts(userId, filters);
    const accountIds = scope.accountIds;
    const resolvedFilters: DashboardFilters = { ...filters, accountIds };

    const rangeKey =
      filters.dateFrom && filters.dateTo
        ? `custom:${filters.dateFrom}:${filters.dateTo}`
        : (filters.period ?? "30d");
    const scopeKey = this.scopeKey(filters);
    const cacheKey = `dashboard:${userId}:v5:${scopeKey}:${rangeKey}:${filters.abcMetric ?? "revenue"}`;
    const cached =
      await this.cacheService.get<DashboardOverviewResult>(cacheKey);
    if (cached) return cached;

    const overview = await this.revenueOverviewQuery.executeWithSharedData(
      userId,
      resolvedFilters,
    );
    const [chartData, allTopItems, byMarketplace] = await Promise.all([
      this.revenueChartQuery.execute(userId, resolvedFilters, overview.shared),
      this.topItemsQuery.execute(userId, resolvedFilters, 100, overview.shared),
      this.marketplaceBreakdownQuery.execute(userId, resolvedFilters, {
        revenueRows: overview.shared.currentRows,
        accounts: scope.accounts,
      }),
    ]);

    const topItems = allTopItems.slice(0, 10);
    const abcItems = this._classifyABC(
      allTopItems,
      filters.abcMetric ?? "revenue",
    );

    const result: DashboardOverviewResult = {
      summary: overview.summary,
      chartData,
      topItems,
      abcItems,
      byMarketplace,
    };

    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getSalesHeatmap(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesHeatmapResult> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: DashboardFilters = { ...filters, accountIds };

    const { dateFrom, dateTo } = resolveFiltersDateRange(resolvedFilters);
    const rangeKey =
      filters.dateFrom && filters.dateTo
        ? `custom:${filters.dateFrom}:${filters.dateTo}`
        : (filters.period ?? "30d");
    const scopeKey = this.scopeKey(filters);
    const cacheKey = `dashboard:heatmap:${userId}:${scopeKey}:${rangeKey}`;

    const cached = await this.cacheService.get<SalesHeatmapResult>(cacheKey);
    if (cached) return cached;

    const result = await this.salesHeatmapQuery.execute(userId, {
      ...resolvedFilters,
      dateFrom: dateFrom.toISOString().slice(0, 10),
      dateTo: dateTo.toISOString().slice(0, 10),
    });

    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getSalesByState(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesByStateResult> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: DashboardFilters = { ...filters, accountIds };
    const rangeKey =
      filters.dateFrom && filters.dateTo
        ? `custom:${filters.dateFrom}:${filters.dateTo}`
        : (filters.period ?? "30d");
    const cacheKey = `dashboard:${userId}:sales-by-state:v2:${this.scopeKey(filters)}:${rangeKey}`;
    const cached = await this.cacheService.get<SalesByStateResult>(cacheKey);
    if (cached) return cached;

    const result = await this.salesByStateQuery.execute(userId, resolvedFilters);
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getAccountAwards(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardAccountAward[]> {
    const accountIds = await this.scopeService.resolve(userId, filters);

    return this.accountAwardsQuery.execute(userId, {
      ...filters,
      accountIds,
    });
  }

  async getMissingProductCostsNotice(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardMissingProductCostsNotice> {
    const accountIds = await this.scopeService.resolve(userId, filters);

    const rangeKey =
      filters.dateFrom && filters.dateTo
        ? `custom:${filters.dateFrom}:${filters.dateTo}`
        : (filters.period ?? "30d");
    const scopeKey = this.scopeKey(filters);
    const cacheKey = `dashboard:${userId}:missing-costs:v2:${scopeKey}:${rangeKey}`;
    const cached =
      await this.cacheService.get<DashboardMissingProductCostsNotice>(cacheKey);
    if (cached) return cached;

    const result = await this.missingProductCostsNoticeQuery.execute(userId, {
      ...filters,
      accountIds,
    });
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getShippingCostAlert(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardShippingCostAlert> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const rangeKey =
      filters.dateFrom && filters.dateTo
        ? `custom:${filters.dateFrom}:${filters.dateTo}`
        : (filters.period ?? "30d");
    const cacheKey = `dashboard:${userId}:shipping-cost-alert:v1:${this.scopeKey(filters)}:${rangeKey}`;
    const cached =
      await this.cacheService.get<DashboardShippingCostAlert>(cacheKey);
    if (cached) return cached;

    const range = resolveEventFiltersDateRange(filters);
    const summary = await this.shippingCostAlertQuery.execute(userId, {
      accountIds,
      ...range,
    });
    const snapshotRange = resolveFiltersDateRange(filters);
    const result: DashboardShippingCostAlert = {
      ...summary,
      dateFrom: snapshotRange.dateFrom.toISOString().slice(0, 10),
      dateTo: snapshotRange.dateTo.toISOString().slice(0, 10),
    };
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  private _classifyABC(
    items: DashboardTopItem[],
    metric: DashboardAbcMetric,
  ): ABCItem[] {
    if (items.length === 0) return [];

    const sorted = [...items].sort((a, b) => b[metric] - a[metric]);
    const totalMetric = sorted.reduce((sum, item) => sum + item[metric], 0);

    if (totalMetric === 0) return [];

    let cumulative = 0;
    return sorted.map((item) => {
      cumulative += item[metric];
      const cumulativeSharePercent =
        Math.round((cumulative / totalMetric) * 1000) / 10;
      let abcClass: "A" | "B" | "C";
      if (cumulativeSharePercent <= 80) {
        abcClass = "A";
      } else if (cumulativeSharePercent <= 95) {
        abcClass = "B";
      } else {
        abcClass = "C";
      }
      return { ...item, abcClass, cumulativeSharePercent, abcMetric: metric };
    });
  }

  private scopeKey(filters: DashboardFilters): string {
    if (filters.marketplaceAccountId)
      return `account:${filters.marketplaceAccountId}`;
    if (filters.companyId && filters.marketplace) {
      return `company:${filters.companyId}:marketplace:${filters.marketplace}`;
    }
    if (filters.companyId) return `company:${filters.companyId}`;
    if (filters.marketplace) return `marketplace:${filters.marketplace}`;
    return "all";
  }
}
