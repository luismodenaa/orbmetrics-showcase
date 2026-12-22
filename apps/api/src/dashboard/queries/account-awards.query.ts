import { Injectable } from "@nestjs/common";
import {
  RevenueAwardsService,
} from "@orbmetrics/core";
import type {
  DashboardAccountAward,
  DashboardFilters,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";

@Injectable()
export class AccountAwardsQuery {
  constructor(
    private readonly revenueAwardsService: RevenueAwardsService,
  ) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardAccountAward[]> {
    const awards = await this.revenueAwardsService.listForUser(userId, {
      marketplace: filters.marketplace,
      accountIds: filters.accountIds,
    });

    return awards.map((award) => ({
      marketplaceAccountId: award.marketplaceAccountId,
      marketplace: award.marketplace,
      sellerName: award.sellerName,
      externalId: award.externalId,
      lifetimeRevenue: award.lifetimeRevenue,
      currentTier: award.currentTier,
      nextTier: award.nextTier,
      progressRatio: award.progressRatio,
    }));
  }
}
