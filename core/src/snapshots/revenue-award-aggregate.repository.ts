import { Injectable } from "@nestjs/common";
import type { Marketplace } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export interface UpsertMarketplaceRevenueAwardAggregateData {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  lifetimeRevenue: number;
  currentTier: number | null;
  nextTier: number | null;
  progressRatio: number;
  computedAt: Date;
}

@Injectable()
export class RevenueAwardAggregateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByAccountIds(accountIds: string[]) {
    if (accountIds.length === 0) return [];

    return this.prisma.marketplaceRevenueAwardAggregate.findMany({
      where: {
        marketplaceAccountId: { in: accountIds },
      },
    });
  }

  async upsertMany(
    data: UpsertMarketplaceRevenueAwardAggregateData[],
  ): Promise<void> {
    if (data.length === 0) return;

    await Promise.all(
      data.map((entry) =>
        this.prisma.marketplaceRevenueAwardAggregate.upsert({
          where: {
            marketplaceAccountId: entry.marketplaceAccountId,
          },
          create: entry,
          update: {
            userId: entry.userId,
            marketplace: entry.marketplace,
            lifetimeRevenue: entry.lifetimeRevenue,
            currentTier: entry.currentTier,
            nextTier: entry.nextTier,
            progressRatio: entry.progressRatio,
            computedAt: entry.computedAt,
          },
        }),
      ),
    );
  }
}
