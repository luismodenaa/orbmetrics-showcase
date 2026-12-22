import { Injectable } from "@nestjs/common";
import { SnapshotRepository } from "@orbmetrics/core";
import type {
  DashboardFilters,
  DashboardMissingProductCostsNotice,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";

@Injectable()
export class MissingProductCostsNoticeQuery {
  constructor(private readonly snapshotRepository: SnapshotRepository) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardMissingProductCostsNotice> {
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    return this.snapshotRepository.getMissingProductCostSales(userId, {
      marketplace: filters.marketplace,
      accountIds: filters.accountIds,
      dateFrom,
      dateTo,
    });
  }
}
