import {
  Marketplace,
  MarketplaceAccount,
  MarketplaceAccountActionRequiredReason,
} from "@prisma/client";
import { SyncStatusRow } from "./i-marketplace-account.service";
import { TaxRegime } from "../tax-regime.types";

export type { MarketplaceAccount };
export type MarketplaceSyncEligibleAccount = Pick<
  MarketplaceAccount,
  "id" | "userId" | "marketplace"
>;

export interface MarketplaceOnboardingRecoveryCandidate
  extends Pick<
    MarketplaceAccount,
    "id" | "userId" | "marketplace" | "actionRequiredOccurrence"
  > {
  onboardingState: {
    currentPhase: string;
    lastCheckpointAt: Date | null;
    updatedAt: Date;
  };
}

export interface CreateMarketplaceAccountData {
  userId: string;
  companyId: string;
  marketplace: Marketplace;
  externalId: string;
  sellerName?: string;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date;
}

export interface UpdateMarketplaceAccountData {
  companyId?: string;
  sellerName?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: Date;
  isRefreshing?: boolean;
  isActive?: boolean;
  billingSuspendedAt?: Date | null;
  syncStatus?: string;
  syncProgress?: number;
  lastSyncAt?: Date | null;
  advertiserId?: string | null;
  advertiserSiteId?: string | null;
  hasProductAds?: boolean;
  tokenStatus?: string;
  actionRequiredReason?: MarketplaceAccountActionRequiredReason | null;
  actionRequiredAt?: Date | null;
  actionRequiredPreviousSyncStatus?: string | null;
  actionRequiredOccurrence?: number;
  taxRegime?: TaxRegime | null;
  taxRatePercent?: number | null;
  taxConfigNotes?: string | null;
  taxIrpjPercent?: number | null;
  taxCsllPercent?: number | null;
  taxPisPercent?: number | null;
  taxCofinsPercent?: number | null;
  taxIcmsPercent?: number | null;
  taxIssPercent?: number | null;
  taxConfiguredAt?: Date | null;
}

export interface MarketplaceBillingAccessReconciliation {
  suspendedAccounts: number;
  reactivatedAccounts: number;
  reconnectRequiredAccounts: number;
}

export interface CreateMarketplaceAccountTaxHistoryData {
  marketplaceAccountId: string;
  taxRegime: TaxRegime;
  taxRatePercent: number;
  taxConfigNotes?: string | null;
  taxIrpjPercent?: number | null;
  taxCsllPercent?: number | null;
  taxPisPercent?: number | null;
  taxCofinsPercent?: number | null;
  taxIcmsPercent?: number | null;
  taxIssPercent?: number | null;
  effectiveFrom: Date;
}

export interface MarketplaceAccountTaxHistoryRecord {
  marketplaceAccountId: string;
  taxRatePercent: number;
  effectiveFrom: Date;
}

export interface UpdateReputationData {
  reputationLevelId?: string | null;
  reputationPowerSeller?: string | null;
  reputationPositiveRate?: number | null;
  reputationNegativeRate?: number | null;
  reputationNeutralRate?: number | null;
  reputationClaimsRate?: number | null;
  reputationDelayedRate?: number | null;
  reputationCancellationsRate?: number | null;
  reputationTotalSales?: number | null;
  reputationCompletedSales?: number | null;
  reputationSales60d?: number | null;
  reputationLastSyncedAt?: Date | null;
}

export interface IMarketplaceAccountRepository {
  findById(id: string): Promise<MarketplaceAccount | null>;
  findByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null>;
  findAllByUserId(userId: string): Promise<MarketplaceAccount[]>;
  findAllByScope(
    userId: string,
    companyId?: string,
    marketplace?: Marketplace,
  ): Promise<MarketplaceAccount[]>;
  findSyncStatusByUserId(userId: string): Promise<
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
  >;
  findAllByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]>;
  findByUserMarketplaceExternalId(
    userId: string,
    marketplace: Marketplace,
    externalId: string,
  ): Promise<MarketplaceAccount | null>;
  findByExternalId(
    externalId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null>;
  findAllByExternalId(
    externalId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]>;
  create(data: CreateMarketplaceAccountData, recordConnection?: boolean): Promise<MarketplaceAccount>;
  update(
    id: string,
    data: UpdateMarketplaceAccountData,
    recordConnection?: boolean,
  ): Promise<MarketplaceAccount>;
  tryClaimTokenRefresh(id: string, expectedRefreshToken: string): Promise<boolean>;
  releaseStaleTokenRefreshClaim(
    id: string,
    expectedRefreshToken: string,
    staleBefore: Date,
  ): Promise<boolean>;
  resetStuckTokenRefreshes(staleBefore: Date): Promise<number>;
  findActiveExpiringBefore(threshold: Date): Promise<MarketplaceAccount[]>;
  updateTaxConfiguration(
    id: string,
    data: UpdateMarketplaceAccountData,
    history: CreateMarketplaceAccountTaxHistoryData,
  ): Promise<MarketplaceAccount>;
  findTaxHistoriesByAccountIds(
    marketplaceAccountIds: string[],
  ): Promise<MarketplaceAccountTaxHistoryRecord[]>;
  updateSyncStatus(
    id: string,
    status: string,
    progress?: number,
  ): Promise<MarketplaceAccount>;
  updateSyncProgress(id: string, progress: number): Promise<MarketplaceAccount>;
  updateAdvertiserId(
    id: string,
    advertiserId: string | null,
    siteId: string | null,
    hasProductAds: boolean,
  ): Promise<MarketplaceAccount>;
  updateReputation(
    id: string,
    data: UpdateReputationData,
  ): Promise<MarketplaceAccount>;
  markActionRequired(input: {
    marketplaceAccountId: string;
    reason: MarketplaceAccountActionRequiredReason;
    actionRequiredAt: Date;
    previousSyncStatus: string;
  }): Promise<MarketplaceAccount>;
  clearActionRequired(input: {
    marketplaceAccountId: string;
    reason: MarketplaceAccountActionRequiredReason;
    restoredSyncStatus: string;
  }): Promise<MarketplaceAccount>;
  findAllActiveAccounts(): Promise<MarketplaceAccount[]>;
  findSyncEligibleAccounts(
    marketplace?: Marketplace,
  ): Promise<MarketplaceSyncEligibleAccount[]>;
  findAdsSyncEligibleAccounts(
    requireAdvertiserSiteId?: boolean,
  ): Promise<MarketplaceSyncEligibleAccount[]>;
  findOnboardingRecoveryCandidates(limit: number): Promise<
    MarketplaceOnboardingRecoveryCandidate[]
  >;
  findEligibleForVisitsBackfill(
    includeSyncing?: boolean,
  ): Promise<MarketplaceAccount[]>;
  reconcileBillingAccess(input: {
    now: Date;
    userId?: string;
    freePlanAvailable: boolean;
  }): Promise<MarketplaceBillingAccessReconciliation>;
}
