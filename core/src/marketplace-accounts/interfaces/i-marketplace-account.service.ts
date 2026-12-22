import { Marketplace, MarketplaceAccount } from "@prisma/client";
import type { OAuthExchangeContext } from "../../integrations/base/marketplace.types";
import { TaxRegime } from "../tax-regime.types";
import type { MarketplaceBillingAccessReconciliation } from "./i-marketplace-account.repository";

export interface ConnectMarketplaceResult {
  marketplaceAccount: MarketplaceAccount;
  isNew: boolean;
}

export interface SyncStatusRow {
  id: string;
  marketplace: Marketplace;
  externalId: string;
  sellerName: string | null;
  syncStatus: string;
  syncProgress: number;
  requiresTaxConfiguration: boolean;
  onboardingState: "core_ready" | "history_in_progress" | "history_done" | "not_started";
  onboardingPhase: string | null;
  lastSyncAt: Date | null;
  isActive: boolean;
  actionRequiredReason: MarketplaceAccount["actionRequiredReason"];
  actionRequiredAt: Date | null;
}

export interface UpdateMarketplaceAccountTaxConfigInput {
  taxRegime: TaxRegime;
  taxRatePercent: number;
  taxConfigNotes?: string | null;
  taxIrpjPercent?: number | null;
  taxCsllPercent?: number | null;
  taxPisPercent?: number | null;
  taxCofinsPercent?: number | null;
  taxIcmsPercent?: number | null;
  taxIssPercent?: number | null;
}

export interface IMarketplaceAccountService {
  findById(id: string): Promise<MarketplaceAccount | null>;
  findByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null>;
  findAllByUserId(userId: string): Promise<MarketplaceAccount[]>;
  findAllWithHealthCheck(userId: string): Promise<MarketplaceAccount[]>;
  findAllByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]>;
  connectMarketplace(
    userId: string,
    marketplace: Marketplace,
    code: string,
    codeVerifier: string,
    exchangeContext?: OAuthExchangeContext,
    companyId?: string,
  ): Promise<ConnectMarketplaceResult>;
  disconnectMarketplace(userId: string, accountId: string): Promise<void>;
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
  updateTaxConfiguration(
    userId: string,
    accountId: string,
    input: UpdateMarketplaceAccountTaxConfigInput,
  ): Promise<MarketplaceAccount>;
  getSyncStatusByUserId(userId: string): Promise<SyncStatusRow[]>;
  refreshReputation(accountId: string): Promise<void>;
  refreshReputationForAllActive(): Promise<{ refreshed: number; failed: number }>;
  getReputationByUserId(
    userId: string,
    companyId?: string,
    marketplace?: Marketplace,
    marketplaceAccountId?: string,
  ): Promise<SellerReputationRow[]>;
  reconcileBillingAccess(input: {
    now: Date;
    userId?: string;
    freePlanAvailable: boolean;
  }): Promise<MarketplaceBillingAccessReconciliation>;
}

export interface SellerReputationRow {
  id: string;
  marketplace: Marketplace;
  sellerName: string | null;
  reputation: {
    levelId: string | null;
    powerSellerStatus: string | null;
    positiveRate: number | null;
    negativeRate: number | null;
    neutralRate: number | null;
    claimsRate: number | null;
    delayedHandlingTimeRate: number | null;
    cancellationsRate: number | null;
    totalSales: number | null;
    completedSales: number | null;
    sales60d: number | null;
    lastSyncedAt: string | null;
  } | null;
}
