import { Injectable } from "@nestjs/common";
import { MarketplaceAccountScopeService, OrderCostsQuery, SnapshotRepository } from "@orbmetrics/core";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";
import type { OrderListStats } from "./interfaces/i-orders.service";
import type { FilterOrdersSummaryDto } from "./dto/filter-orders-summary.dto";

@Injectable()
export class OrdersSummaryQuery {
  constructor(
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderCosts: OrderCostsQuery,
  ) {}

  async execute(
    userId: string,
    filters: FilterOrdersSummaryDto,
  ): Promise<OrderListStats> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    const snapshotFilters = {
      marketplace: filters.marketplace,
      accountIds,
      dateFrom,
      dateTo,
    };
    const [revenueRows, itemCosts, costs] = await Promise.all([
      this.snapshotRepository.getRevenue(userId, snapshotFilters),
      this.snapshotRepository.getCmvAndTaxes(userId, snapshotFilters),
      this.orderCosts.getDashboardCostsForRanges(
        userId,
        { dateFrom, dateTo },
        { dateFrom, dateTo },
        filters.timezone ?? "America/Sao_Paulo",
        filters.marketplace,
        accountIds,
      ),
    ]);

    const grossRevenue = revenueRows.reduce((sum, row) => sum + row.revenue, 0);
    const confirmedOrders = revenueRows.reduce((sum, row) => sum + row.orders, 0);
    const cancelledOrders = revenueRows.reduce(
      (sum, row) => sum + row.cancelledOrders,
      0,
    );
    const returnedOrders = revenueRows.reduce(
      (sum, row) => sum + row.returnedOrders,
      0,
    );
    const contributionProfit =
      grossRevenue -
      costs.current.fees -
      costs.current.shipping -
      itemCosts.cmv -
      costs.current.accountTax;

    return {
      confirmedOrders,
      cancelledOrders,
      returnedOrders,
      refundedOrders: returnedOrders,
      grossRevenue,
      contributionProfit,
      contributionMarginPercent:
        grossRevenue > 0 ? (contributionProfit / grossRevenue) * 100 : 0,
    };
  }
}
