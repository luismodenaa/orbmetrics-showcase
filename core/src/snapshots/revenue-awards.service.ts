import { Injectable } from "@nestjs/common";
import type { Marketplace } from "@prisma/client";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { SnapshotRepository } from "./snapshot.repository";
import { RevenueAwardAggregateRepository } from "./revenue-award-aggregate.repository";

const AWARD_TIERS = [1_000_000, 5_000_000, 10_000_000, 25_000_000] as const;

export interface MarketplaceRevenueAwardView {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  sellerName: string | null;
  externalId: string;
  lifetimeRevenue: number;
  currentTier: number | null;
  nextTier: number | null;
  progressRatio: number;
  computedAt: Date | null;
}

export interface RefreshRevenueAwardsSummary {
  usersProcessed: number;
  accountsProcessed: number;
}

@Injectable()
export class RevenueAwardsService {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly revenueAwardAggregateRepository: RevenueAwardAggregateRepository,
  ) {}

  async listForUser(
    userId: string,
    filters: {
      marketplace?: Marketplace;
      accountIds?: string[];
    } = {},
  ): Promise<MarketplaceRevenueAwardView[]> {
    const accounts = await this.resolveScopedAccounts(userId, filters);
    if (accounts.length === 0) return [];

    const accountIds = accounts.map((account) => account.id);
    let aggregates = await this.revenueAwardAggregateRepository.findByAccountIds(accountIds);
    const aggregateIds = new Set(aggregates.map((aggregate) => aggregate.marketplaceAccountId));
    const missingIds = accountIds.filter((accountId) => !aggregateIds.has(accountId));

    if (missingIds.length > 0) {
      await this.recomputeForUser(userId, { accountIds: missingIds });
      aggregates = await this.revenueAwardAggregateRepository.findByAccountIds(accountIds);
    }

    const aggregateByAccountId = new Map(
      aggregates.map((aggregate) => [aggregate.marketplaceAccountId, aggregate]),
    );

    return accounts
      .map((account) => {
        const aggregate = aggregateByAccountId.get(account.id);
        return {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          sellerName: account.sellerName ?? null,
          externalId: account.externalId,
          lifetimeRevenue: aggregate?.lifetimeRevenue ?? 0,
          currentTier: aggregate?.currentTier ?? null,
          nextTier: aggregate?.nextTier ?? null,
          progressRatio: aggregate?.progressRatio ?? 0,
          computedAt: aggregate?.computedAt ?? null,
        } satisfies MarketplaceRevenueAwardView;
      })
      .sort((a, b) => b.lifetimeRevenue - a.lifetimeRevenue);
  }

  async recomputeForUser(
    userId: string,
    filters: {
      marketplace?: Marketplace;
      accountIds?: string[];
    } = {},
  ): Promise<RefreshRevenueAwardsSummary> {
    const accounts = await this.resolveScopedAccounts(userId, filters);
    if (accounts.length === 0) {
      return { usersProcessed: 1, accountsProcessed: 0 };
    }

    const accountIds = accounts.map((account) => account.id);
    const lifetimeRevenueRows = await this.snapshotRepository.getLifetimeRevenueByAccount(
      userId,
      {
        marketplace: filters.marketplace,
        accountIds,
      },
    );

    const revenueByAccountId = new Map(
      lifetimeRevenueRows.map((row) => [row.marketplaceAccountId, row.revenue]),
    );
    const computedAt = new Date();

    await this.revenueAwardAggregateRepository.upsertMany(
      accounts.map((account) => {
        const lifetimeRevenue = revenueByAccountId.get(account.id) ?? 0;
        const award = this.toAward(lifetimeRevenue);
        return {
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          lifetimeRevenue: award.lifetimeRevenue,
          currentTier: award.currentTier,
          nextTier: award.nextTier,
          progressRatio: award.progressRatio,
          computedAt,
        };
      }),
    );

    return {
      usersProcessed: 1,
      accountsProcessed: accounts.length,
    };
  }

  async recomputeForAllActive(): Promise<RefreshRevenueAwardsSummary> {
    const accounts = await this.marketplaceAccountRepository.findAllActiveAccounts();
    if (accounts.length === 0) {
      return { usersProcessed: 0, accountsProcessed: 0 };
    }

    const accountsByUser = new Map<string, string[]>();
    for (const account of accounts) {
      const current = accountsByUser.get(account.userId) ?? [];
      current.push(account.id);
      accountsByUser.set(account.userId, current);
    }

    let usersProcessed = 0;
    let accountsProcessed = 0;

    for (const [userId, accountIds] of accountsByUser.entries()) {
      const summary = await this.recomputeForUser(userId, { accountIds });
      usersProcessed += summary.usersProcessed;
      accountsProcessed += summary.accountsProcessed;
    }

    return {
      usersProcessed,
      accountsProcessed,
    };
  }

  private async resolveScopedAccounts(
    userId: string,
    filters: {
      marketplace?: Marketplace;
      accountIds?: string[];
    },
  ) {
    const allowedIds = filters.accountIds ? new Set(filters.accountIds) : null;

    return (await this.marketplaceAccountRepository.findAllByUserId(userId))
      .filter((account) => account.isActive)
      .filter((account) => !filters.marketplace || account.marketplace === filters.marketplace)
      .filter((account) => !allowedIds || allowedIds.has(account.id));
  }

  private toAward(lifetimeRevenue: number) {
    const normalizedRevenue = Math.max(0, Math.round(lifetimeRevenue * 100) / 100);
    const currentTier =
      [...AWARD_TIERS].reverse().find((tier) => normalizedRevenue >= tier) ?? null;
    const nextTier = AWARD_TIERS.find((tier) => normalizedRevenue < tier) ?? null;

    let progressRatio = 1;
    if (nextTier !== null) {
      const floor = currentTier ?? 0;
      const span = nextTier - floor;
      progressRatio = span > 0 ? (normalizedRevenue - floor) / span : 0;
    }

    return {
      lifetimeRevenue: normalizedRevenue,
      currentTier,
      nextTier,
      progressRatio: Math.max(0, Math.min(1, progressRatio)),
    };
  }
}
