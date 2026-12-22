import { persistFirstMarketplaceConnection } from "../order-quota/order-quota.repository";
import { persistMetaConnection } from "../meta-conversions/meta-conversions.repository";
import { Injectable } from "@nestjs/common";
import {
  Marketplace,
  MarketplaceAccountActionRequiredReason,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { billingEntitlementFilters } from "../billing/billing-entitlement-filter";
import {
  IMarketplaceAccountRepository,
  CreateMarketplaceAccountData,
  CreateMarketplaceAccountTaxHistoryData,
  MarketplaceAccountTaxHistoryRecord,
  UpdateMarketplaceAccountData,
  UpdateReputationData,
  MarketplaceAccount,
  MarketplaceBillingAccessReconciliation,
  MarketplaceOnboardingRecoveryCandidate,
  MarketplaceSyncEligibleAccount,
} from "./interfaces/i-marketplace-account.repository";

const BILLING_ACCESS_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
} as const;
import { SyncStatusRow } from "./interfaces/i-marketplace-account.service";

@Injectable()
export class MarketplaceAccountRepository implements IMarketplaceAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<MarketplaceAccount | null> {
    return this.prisma.marketplaceAccount.findUnique({ where: { id } });
  }

  findByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null> {
    return this.prisma.marketplaceAccount.findFirst({
      where: { userId, marketplace },
      orderBy: { createdAt: "asc" },
    });
  }

  findAllByUserId(userId: string): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
  }

  findAllByScope(
    userId: string,
    companyId?: string,
    marketplace?: Marketplace,
  ): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: {
        userId,
        ...(companyId ? { companyId } : {}),
        ...(marketplace ? { marketplace } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async findSyncStatusByUserId(userId: string): Promise<
    Array<
      Pick<
        SyncStatusRow,
        | "id"
        | "marketplace"
        | "externalId"
        | "sellerName"
        | "syncStatus"
        | "syncProgress"
        | "lastSyncAt"
        | "isActive"
        | "actionRequiredReason"
        | "actionRequiredAt"
        | "requiresTaxConfiguration"
        | "onboardingPhase"
      > & {
        onboardingCurrentPhase: string | null;
        onboardingStatus: string | null;
      }
    >
  > {
    const accounts = await this.prisma.marketplaceAccount.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        marketplace: true,
        externalId: true,
        sellerName: true,
        syncStatus: true,
        syncProgress: true,
        lastSyncAt: true,
        isActive: true,
        actionRequiredReason: true,
        actionRequiredAt: true,
        taxConfiguredAt: true,
        onboardingState: {
          select: {
            currentPhase: true,
            status: true,
          },
        },
      },
    });

    return accounts.map((account) => ({
      id: account.id,
      marketplace: account.marketplace,
      externalId: account.externalId,
      sellerName: account.sellerName ?? null,
      syncStatus: account.syncStatus,
      syncProgress: account.syncProgress,
      lastSyncAt: account.lastSyncAt,
      isActive: account.isActive,
      actionRequiredReason: account.actionRequiredReason,
      actionRequiredAt: account.actionRequiredAt,
      requiresTaxConfiguration:
        account.isActive &&
        account.actionRequiredReason === null &&
        !account.lastSyncAt &&
        account.taxConfiguredAt === null,
      onboardingPhase: account.onboardingState?.currentPhase ?? null,
      onboardingCurrentPhase: account.onboardingState?.currentPhase ?? null,
      onboardingStatus: account.onboardingState?.status ?? null,
    }));
  }

  findAllByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: { userId, marketplace },
      orderBy: { createdAt: "asc" },
    });
  }

  findByUserMarketplaceExternalId(
    userId: string,
    marketplace: Marketplace,
    externalId: string,
  ): Promise<MarketplaceAccount | null> {
    return this.prisma.marketplaceAccount.findUnique({
      where: {
        userId_marketplace_externalId: { userId, marketplace, externalId },
      },
    });
  }

  findByExternalId(
    externalId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null> {
    return this.prisma.marketplaceAccount.findFirst({
      where: { externalId, marketplace },
    });
  }

  findAllByExternalId(
    externalId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: { externalId, marketplace },
      orderBy: { createdAt: "asc" },
    });
  }

  create(data: CreateMarketplaceAccountData, recordConnection = false): Promise<MarketplaceAccount> {
    if (!recordConnection) return this.prisma.marketplaceAccount.create({ data });
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.marketplaceAccount.create({ data });
      await persistFirstMarketplaceConnection(tx, account.userId);
      await persistMetaConnection(tx, account.userId, account.marketplace);
      return account;
    });
  }

  update(
    id: string,
    data: UpdateMarketplaceAccountData,
    recordConnection = false,
  ): Promise<MarketplaceAccount> {
    if (!recordConnection) return this.prisma.marketplaceAccount.update({ where: { id }, data });
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.marketplaceAccount.update({ where: { id }, data });
      await persistMetaConnection(tx, account.userId, account.marketplace);
      return account;
    });
  }

  async tryClaimTokenRefresh(
    id: string,
    expectedRefreshToken: string,
  ): Promise<boolean> {
    const result = await this.prisma.marketplaceAccount.updateMany({
      where: {
        id,
        refreshToken: expectedRefreshToken,
        isRefreshing: false,
        isActive: true,
      },
      data: { isRefreshing: true },
    });
    return result.count === 1;
  }

  async releaseStaleTokenRefreshClaim(
    id: string,
    expectedRefreshToken: string,
    staleBefore: Date,
  ): Promise<boolean> {
    const result = await this.prisma.marketplaceAccount.updateMany({
      where: {
        id,
        refreshToken: expectedRefreshToken,
        isRefreshing: true,
        updatedAt: { lt: staleBefore },
      },
      data: { isRefreshing: false },
    });
    return result.count === 1;
  }

  async resetStuckTokenRefreshes(staleBefore: Date): Promise<number> {
    const result = await this.prisma.marketplaceAccount.updateMany({
      where: { isRefreshing: true, updatedAt: { lt: staleBefore } },
      data: { isRefreshing: false },
    });
    return result.count;
  }

  findActiveExpiringBefore(threshold: Date): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: {
        isActive: true,
        isRefreshing: false,
        tokenExpiresAt: { lt: threshold },
      },
    });
  }

  async updateTaxConfiguration(
    id: string,
    data: UpdateMarketplaceAccountData,
    history: CreateMarketplaceAccountTaxHistoryData,
  ): Promise<MarketplaceAccount> {
    const { marketplaceAccountId: _omit, ...historyData } = history;
    return this.prisma.marketplaceAccount.update({
      where: { id },
      data: {
        ...data,
        taxHistory: {
          create: historyData,
        },
      },
    });
  }

  async findTaxHistoriesByAccountIds(
    marketplaceAccountIds: string[],
  ): Promise<MarketplaceAccountTaxHistoryRecord[]> {
    if (marketplaceAccountIds.length === 0) return [];

    return this.prisma.marketplaceAccountTaxHistory.findMany({
      where: {
        marketplaceAccountId: { in: marketplaceAccountIds },
      },
      orderBy: [
        { marketplaceAccountId: "asc" },
        { effectiveFrom: "asc" },
      ],
      select: {
        marketplaceAccountId: true,
        taxRatePercent: true,
        effectiveFrom: true,
      },
    });
  }

  updateSyncStatus(
    id: string,
    status: string,
    progress = 0,
  ): Promise<MarketplaceAccount> {
    return this.prisma.marketplaceAccount.update({
      where: { id },
      data: {
        syncStatus: status,
        syncProgress: progress,
        ...(status === "completed" ? { lastSyncAt: new Date() } : {}),
      },
    });
  }

  updateSyncProgress(
    id: string,
    progress: number,
  ): Promise<MarketplaceAccount> {
    return this.prisma.marketplaceAccount.update({
      where: { id },
      data: { syncProgress: progress },
    });
  }

  updateAdvertiserId(
    id: string,
    advertiserId: string | null,
    siteId: string | null,
    hasProductAds: boolean,
  ): Promise<MarketplaceAccount> {
    return this.prisma.marketplaceAccount.update({
      where: { id },
      data: { advertiserId, advertiserSiteId: siteId, hasProductAds },
    });
  }

  updateReputation(
    id: string,
    data: UpdateReputationData,
  ): Promise<MarketplaceAccount> {
    return this.prisma.marketplaceAccount.update({
      where: { id },
      data: {
        ...data,
        reputationLastSyncedAt: new Date(),
      },
    });
  }

  async markActionRequired(input: {
    marketplaceAccountId: string;
    reason: MarketplaceAccountActionRequiredReason;
    actionRequiredAt: Date;
    previousSyncStatus: string;
  }): Promise<MarketplaceAccount> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.marketplaceAccount.updateMany({
        where: {
          id: input.marketplaceAccountId,
          actionRequiredReason: null,
        },
        data: {
          actionRequiredReason: input.reason,
          actionRequiredAt: input.actionRequiredAt,
          actionRequiredPreviousSyncStatus: input.previousSyncStatus,
          actionRequiredOccurrence: { increment: 1 },
          syncStatus: "action_required",
          syncProgress: 0,
        },
      });

      return transaction.marketplaceAccount.findUniqueOrThrow({
        where: { id: input.marketplaceAccountId },
      });
    });
  }

  async clearActionRequired(input: {
    marketplaceAccountId: string;
    reason: MarketplaceAccountActionRequiredReason;
    restoredSyncStatus: string;
  }): Promise<MarketplaceAccount> {
    await this.prisma.marketplaceAccount.updateMany({
      where: {
        id: input.marketplaceAccountId,
        actionRequiredReason: input.reason,
      },
      data: {
        actionRequiredReason: null,
        actionRequiredAt: null,
        actionRequiredPreviousSyncStatus: null,
        syncStatus: input.restoredSyncStatus,
      },
    });

    return this.prisma.marketplaceAccount.findUniqueOrThrow({
      where: { id: input.marketplaceAccountId },
    });
  }

  findAllActiveAccounts(): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: {
        isActive: true,
        syncStatus: "completed",
      },
      orderBy: { createdAt: "asc" },
    });
  }

  findSyncEligibleAccounts(
    marketplace?: Marketplace,
  ): Promise<MarketplaceSyncEligibleAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      select: { id: true, userId: true, marketplace: true },
      where: {
        ...(marketplace ? { marketplace } : {}),
        isActive: true,
        isRefreshing: false,
        actionRequiredReason: null,
        syncStatus: { not: "syncing" },
        OR: [
          { onboardingState: { is: null } },
          { onboardingState: { is: { status: "completed" } } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
  }

  findAdsSyncEligibleAccounts(
    requireAdvertiserSiteId = false,
  ): Promise<MarketplaceSyncEligibleAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      select: { id: true, userId: true, marketplace: true },
      where: {
        marketplace: Marketplace.MERCADO_LIVRE,
        isActive: true,
        actionRequiredReason: null,
        hasProductAds: true,
        advertiserId: { not: null },
        ...(requireAdvertiserSiteId
          ? { advertiserSiteId: { not: null } }
          : {}),
        syncStatus: { not: "syncing" },
        OR: [
          { onboardingState: { is: null } },
          { onboardingState: { is: { status: "completed" } } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
  }

  findOnboardingRecoveryCandidates(limit: number): Promise<
    MarketplaceOnboardingRecoveryCandidate[]
  > {
    return this.prisma.marketplaceAccount.findMany({
      select: {
        id: true,
        userId: true,
        marketplace: true,
        actionRequiredOccurrence: true,
        onboardingState: {
          select: {
            currentPhase: true,
            lastCheckpointAt: true,
            updatedAt: true,
          },
        },
      },
      where: {
        isActive: true,
        isRefreshing: false,
        tokenStatus: { not: "invalid" },
        actionRequiredReason: null,
        actionRequiredOccurrence: { gt: 0 },
        syncStatus: "pending",
        lastSyncAt: null,
        taxConfiguredAt: { not: null },
        onboardingState: {
          is: { status: { not: "completed" } },
        },
      },
      orderBy: { updatedAt: "asc" },
      take: limit,
    });
  }

  findEligibleForVisitsBackfill(
    includeSyncing = false,
  ): Promise<MarketplaceAccount[]> {
    return this.prisma.marketplaceAccount.findMany({
      where: {
        isActive: true,
        actionRequiredReason: null,
        ...(includeSyncing ? {} : { syncStatus: { not: "syncing" } }),
        OR: [
          { onboardingState: { is: null } },
          { onboardingState: { is: { status: "completed" } } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
  }

  reconcileBillingAccess(input: {
    now: Date;
    userId?: string;
    freePlanAvailable: boolean;
  }): Promise<MarketplaceBillingAccessReconciliation> {
    // Após a ativação, toda assinatura tem pelo menos Free e a cota não interfere na coleta.
    const entitledSubscription: Prisma.UserSubscriptionWhereInput = input.freePlanAvailable
      ? {}
      : { OR: Object.values(billingEntitlementFilters(input.now)) };
    const userScope = input.userId ? { userId: input.userId } : {};

    return this.prisma.$transaction(async (transaction) => {
      const suspended = await transaction.marketplaceAccount.updateMany({
        where: {
          ...userScope,
          isActive: true,
          billingSuspendedAt: null,
          NOT: {
            user: {
              subscription: { is: entitledSubscription },
            },
          },
        },
        data: {
          isActive: false,
          billingSuspendedAt: input.now,
          isRefreshing: false,
        },
      });

      const reactivated = await transaction.marketplaceAccount.updateMany({
        where: {
          ...userScope,
          billingSuspendedAt: { not: null },
          tokenStatus: { not: "invalid" },
          user: {
            subscription: { is: entitledSubscription },
          },
        },
        data: {
          isActive: true,
          billingSuspendedAt: null,
        },
      });

      const reconnectRequired = await transaction.marketplaceAccount.updateMany({
        where: {
          ...userScope,
          billingSuspendedAt: { not: null },
          tokenStatus: "invalid",
          user: {
            subscription: { is: entitledSubscription },
          },
        },
        data: { billingSuspendedAt: null },
      });

      return {
        suspendedAccounts: suspended.count,
        reactivatedAccounts: reactivated.count,
        reconnectRequiredAccounts: reconnectRequired.count,
      };
    }, BILLING_ACCESS_TRANSACTION_OPTIONS);
  }
}
