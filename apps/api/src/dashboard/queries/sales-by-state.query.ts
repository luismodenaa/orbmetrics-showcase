import { Injectable } from "@nestjs/common";
import { SnapshotRepository } from "@orbmetrics/core";
import type {
  DashboardFilters,
  SalesByStateResult,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";

@Injectable()
export class SalesByStateQuery {
  constructor(private readonly snapshotRepository: SnapshotRepository) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesByStateResult> {
    const range = resolveFiltersDateRange(filters);
    const snapshotFilters = {
      marketplace: filters.marketplace,
      accountIds: filters.accountIds,
      ...range,
    };
    const [states, coverage] = await Promise.all([
      this.snapshotRepository.getSalesByState(userId, snapshotFilters),
      this.snapshotRepository.getSalesByStateCoverage(userId, snapshotFilters),
    ]);

    return {
      states,
      totals: states.reduce(
        (totals, state) => ({
          revenue: Math.round((totals.revenue + state.revenue) * 100) / 100,
          orders: totals.orders + state.orders,
          totalUnits: totals.totalUnits + state.totalUnits,
        }),
        { revenue: 0, orders: 0, totalUnits: 0 },
      ),
      unidentifiedOrders: coverage
        .map(({ marketplace, totalOrders, identifiedOrders }) => ({
          marketplace,
          orders: Math.max(totalOrders - identifiedOrders, 0),
        }))
        .filter(({ orders }) => orders > 0),
    };
  }
}
