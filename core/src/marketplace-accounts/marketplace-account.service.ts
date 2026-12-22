import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { UsersService } from "../users/users.service";
import { IntegrationsService } from "../integrations/integrations.service";
import { MarketplaceAccountRepository } from "./marketplace-account.repository";
import {
  IMarketplaceAccountService,
  ConnectMarketplaceResult,
  SyncStatusRow,
  SellerReputationRow,
  UpdateMarketplaceAccountTaxConfigInput,
} from "./interfaces/i-marketplace-account.service";
import { MarketplaceAccount } from "./interfaces/i-marketplace-account.repository";
import { SellerReputation } from "../integrations/base/marketplace.types";
import type { OAuthExchangeContext } from "../integrations/base/marketplace.types";
import { CompanyService } from "./company.service";
import { MarketplaceAccountScopeService } from "./marketplace-account-scope.service";

@Injectable()
export class MarketplaceAccountService implements IMarketplaceAccountService {
  private readonly logger = new Logger(MarketplaceAccountService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly companyService: CompanyService,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  findById(id: string): Promise<MarketplaceAccount | null> {
    return this.accountRepository.findById(id);
  }

  findByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null> {
    return this.accountRepository.findByUserIdAndMarketplace(
      userId,
      marketplace,
    );
  }

  findAllByUserId(userId: string): Promise<MarketplaceAccount[]> {
    return this.accountRepository.findAllByUserId(userId);
  }

  findAllByUserIdAndMarketplace(
    userId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount[]> {
    return this.accountRepository.findAllByUserIdAndMarketplace(
      userId,
      marketplace,
    );
  }

  findAllWithHealthCheck(userId: string): Promise<MarketplaceAccount[]> {
    return this.accountRepository.findAllByUserId(userId);
  }

  async connectMarketplace(
    userId: string,
    marketplace: Marketplace,
    code: string,
    codeVerifier: string,
    exchangeContext?: OAuthExchangeContext,
    companyId?: string,
  ): Promise<ConnectMarketplaceResult> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException("Usuário não encontrado");
    }
    const company = await this.companyService.resolveForConnection(userId, companyId);

    const integration = this.integrationsService.resolve(marketplace);
    const tokens = await integration.exchangeCodeForTokens(
      code,
      codeVerifier,
      exchangeContext,
    );
    const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000);

    // Resolve seller name + reputation — fails silently if API is unavailable
    let sellerName: string | undefined;
    let reputation: SellerReputation | undefined;
    try {
      const sellerInfo = await integration.getSellerInfo(
        tokens.accessToken,
        undefined,
        tokens.externalUserId,
      );
      sellerName = sellerInfo.nickname;
      reputation = sellerInfo.reputation;
    } catch {
      // proceed without seller name
    }

    // Check for exact duplicate: same user + marketplace + external account
    const existing =
      await this.accountRepository.findByUserMarketplaceExternalId(
        userId,
        marketplace,
        tokens.externalUserId,
      );

    const reputationData = reputation
      ? {
          reputationLevelId: reputation.level ?? null,
          reputationPowerSeller: reputation.powerSellerStatus ?? null,
          reputationPositiveRate: reputation.positiveRatings ?? null,
          reputationNegativeRate: reputation.negativeRatings ?? null,
          reputationNeutralRate: reputation.neutralRatings ?? null,
          reputationClaimsRate: reputation.claimsRate ?? null,
          reputationDelayedRate: reputation.delayedHandlingTimeRate ?? null,
          reputationCancellationsRate: reputation.cancellationsRate ?? null,
          reputationTotalSales: reputation.totalTransactions ?? null,
          reputationCompletedSales: reputation.completedTransactions ?? null,
          reputationSales60d: reputation.salesCompleted60d ?? null,
        }
      : {};

    if (existing) {
      const updated = await this.accountRepository.update(existing.id, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt,
        isActive: true,
        billingSuspendedAt: null,
        tokenStatus: "healthy",
        ...(sellerName ? { sellerName } : {}),
      }, true);
      if (reputation) {
        await this.accountRepository.updateReputation(existing.id, reputationData);
      }
      return { marketplaceAccount: updated, isNew: false };
    }

    const created = await this.accountRepository.create({
      userId,
      companyId: company.id,
      marketplace,
      externalId: tokens.externalUserId,
      sellerName,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt,
    }, true);
    if (reputation) {
      await this.accountRepository.updateReputation(created.id, reputationData);
    }

    return { marketplaceAccount: created, isNew: true };
  }

  async disconnectMarketplace(
    userId: string,
    accountId: string,
  ): Promise<void> {
    const account = await this.accountRepository.findById(accountId);
    if (!account || account.userId !== userId) return;
    await this.accountRepository.update(accountId, {
      isActive: false,
      billingSuspendedAt: null,
    });
  }

  updateSyncStatus(
    id: string,
    status: string,
    progress = 0,
  ): Promise<MarketplaceAccount> {
    return this.accountRepository.updateSyncStatus(id, status, progress);
  }

  updateSyncProgress(
    id: string,
    progress: number,
  ): Promise<MarketplaceAccount> {
    return this.accountRepository.updateSyncProgress(id, progress);
  }

  updateAdvertiserId(
    id: string,
    advertiserId: string | null,
    siteId: string | null,
    hasProductAds: boolean,
  ): Promise<MarketplaceAccount> {
    return this.accountRepository.updateAdvertiserId(
      id,
      advertiserId,
      siteId,
      hasProductAds,
    );
  }

  async updateTaxConfiguration(
    userId: string,
    accountId: string,
    input: UpdateMarketplaceAccountTaxConfigInput,
  ): Promise<MarketplaceAccount> {
    const account = await this.accountRepository.findById(accountId);
    if (!account || account.userId !== userId) {
      throw new NotFoundException("Conta conectada não encontrada");
    }

    const usesBreakdown =
      input.taxRegime === "LUCRO_PRESUMIDO" || input.taxRegime === "LUCRO_REAL";
    const effectiveFrom = new Date();
    const normalizedNotes = input.taxConfigNotes?.trim()
      ? input.taxConfigNotes.trim()
      : null;

    return this.accountRepository.updateTaxConfiguration(
      accountId,
      {
      taxRegime: input.taxRegime,
      taxRatePercent: input.taxRatePercent,
      taxConfigNotes: normalizedNotes,
      taxIrpjPercent: usesBreakdown ? (input.taxIrpjPercent ?? 0) : null,
      taxCsllPercent: usesBreakdown ? (input.taxCsllPercent ?? 0) : null,
      taxPisPercent: usesBreakdown ? (input.taxPisPercent ?? 0) : null,
      taxCofinsPercent: usesBreakdown ? (input.taxCofinsPercent ?? 0) : null,
      taxIcmsPercent: usesBreakdown ? (input.taxIcmsPercent ?? 0) : null,
      taxIssPercent: usesBreakdown ? (input.taxIssPercent ?? 0) : null,
      taxConfiguredAt: effectiveFrom,
      },
      {
        marketplaceAccountId: accountId,
        taxRegime: input.taxRegime,
        taxRatePercent: input.taxRatePercent,
        taxConfigNotes: normalizedNotes,
        taxIrpjPercent: usesBreakdown ? (input.taxIrpjPercent ?? 0) : null,
        taxCsllPercent: usesBreakdown ? (input.taxCsllPercent ?? 0) : null,
        taxPisPercent: usesBreakdown ? (input.taxPisPercent ?? 0) : null,
        taxCofinsPercent: usesBreakdown ? (input.taxCofinsPercent ?? 0) : null,
        taxIcmsPercent: usesBreakdown ? (input.taxIcmsPercent ?? 0) : null,
        taxIssPercent: usesBreakdown ? (input.taxIssPercent ?? 0) : null,
        effectiveFrom,
      },
    );
  }

  async getSyncStatusByUserId(userId: string): Promise<SyncStatusRow[]> {
    const accounts = await this.accountRepository.findSyncStatusByUserId(userId);
    return accounts.map((a) => ({
      id: a.id,
      marketplace: a.marketplace,
      externalId: a.externalId,
      sellerName: a.sellerName ?? null,
      syncStatus: a.syncStatus,
      syncProgress: a.syncProgress,
      requiresTaxConfiguration: a.requiresTaxConfiguration,
      onboardingState: this.resolveOnboardingState(
        a.syncStatus,
        a.onboardingCurrentPhase,
        a.onboardingStatus,
      ),
      onboardingPhase: a.onboardingPhase,
      lastSyncAt: a.lastSyncAt,
      isActive: a.isActive,
      actionRequiredReason: a.actionRequiredReason,
      actionRequiredAt: a.actionRequiredAt,
    }));
  }

  async refreshReputation(accountId: string): Promise<void> {
    const account = await this.accountRepository.findById(accountId);
    if (!account || !account.isActive || account.actionRequiredReason) return;

    const integration = this.integrationsService.resolve(account.marketplace);
    const token = await integration.getValidToken(accountId);
    const sellerInfo = await integration.getSellerInfo(token, accountId);
    const rep = sellerInfo.reputation;

    await this.accountRepository.updateReputation(accountId, {
      reputationLevelId: rep?.level ?? null,
      reputationPowerSeller: rep?.powerSellerStatus ?? null,
      reputationPositiveRate: rep?.positiveRatings ?? null,
      reputationNegativeRate: rep?.negativeRatings ?? null,
      reputationNeutralRate: rep?.neutralRatings ?? null,
      reputationClaimsRate: rep?.claimsRate ?? null,
      reputationDelayedRate: rep?.delayedHandlingTimeRate ?? null,
      reputationCancellationsRate: rep?.cancellationsRate ?? null,
      reputationTotalSales: rep?.totalTransactions ?? null,
      reputationCompletedSales: rep?.completedTransactions ?? null,
      reputationSales60d: rep?.salesCompleted60d ?? null,
    });
  }

  async refreshReputationForAllActive(): Promise<{ refreshed: number; failed: number }> {
    const accounts = await this.accountRepository.findAllActiveAccounts();
    let refreshed = 0;
    let failed = 0;

    for (const account of accounts) {
      if (account.actionRequiredReason) continue;
      try {
        await this.refreshReputation(account.id);
        refreshed++;
      } catch (err) {
        failed++;
        this.logger.warn(
          `Falha ao atualizar reputação da conta ${account.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return { refreshed, failed };
  }

  async getReputationByUserId(
    userId: string,
    companyId?: string,
    marketplace?: Marketplace,
    marketplaceAccountId?: string,
  ): Promise<SellerReputationRow[]> {
    const { accounts } = await this.scopeService.resolveWithAccounts(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
    });

    return accounts.map((a) => this.toReputationRow(a));
  }

  reconcileBillingAccess(input: { now: Date; userId?: string; freePlanAvailable: boolean }) {
    return this.accountRepository.reconcileBillingAccess(input);
  }

  private toReputationRow(a: MarketplaceAccount): SellerReputationRow {
    const hasReputation = a.reputationLastSyncedAt !== null;
    return {
      id: a.id,
      marketplace: a.marketplace,
      sellerName: a.sellerName ?? null,
      reputation: hasReputation
        ? {
            levelId: a.reputationLevelId ?? null,
            powerSellerStatus: a.reputationPowerSeller ?? null,
            positiveRate: a.reputationPositiveRate ?? null,
            negativeRate: a.reputationNegativeRate ?? null,
            neutralRate: a.reputationNeutralRate ?? null,
            claimsRate: a.reputationClaimsRate ?? null,
            delayedHandlingTimeRate: a.reputationDelayedRate ?? null,
            cancellationsRate: a.reputationCancellationsRate ?? null,
            totalSales: a.reputationTotalSales ?? null,
            completedSales: a.reputationCompletedSales ?? null,
            sales60d: a.reputationSales60d ?? null,
            lastSyncedAt: a.reputationLastSyncedAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  private resolveOnboardingState(
    syncStatus: string,
    currentPhase: string | null,
    onboardingStatus: string | null,
  ): SyncStatusRow["onboardingState"] {
    if (!currentPhase && syncStatus === "pending") return "not_started";
    if (onboardingStatus === "completed") return "history_done";
    // After the core sync finishes we set MarketplaceAccount.syncStatus to completed,
    // but background history jobs (Ads / shipments) may still be running.
    // In that case the UI must keep showing historical enrichment feedback.
    if (currentPhase && onboardingStatus !== "completed") return "history_in_progress";
    if (syncStatus === "completed") return "core_ready";
    return "not_started";
  }
}
