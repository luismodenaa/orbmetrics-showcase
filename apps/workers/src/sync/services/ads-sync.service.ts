import { Injectable, Logger } from "@nestjs/common";
import {
  AdsAuditRunKind,
  AdsAuditRunStatus,
  Marketplace,
  MarketplaceAccount,
  MarketplaceOnboardingState,
} from "@prisma/client";
import {
  AdsItemMetricFailure,
  AdsItemMetricsResult,
  AdsAuditMetricsSummary,
  AdsCampaignMetricsPage,
  AdsItemMetricsPage,
  AdsSnapshotRepository,
  CacheService,
  classifyMlFailure,
  IntegrationsService,
  MarketplaceOnboardingStateService,
  MarketplaceAccountRepository,
  MlRateLimitError,
  NormalizedAdsCampaignMetrics,
  NormalizedAdsItemMetrics,
  ONBOARDING_PHASES,
  SnapshotService,
  SYNC_QUEUES,
  SyncEventService,
  TokenHealthService,
  UpsertDailyAdCampaignSnapshotData,
  UpsertDailyAdItemSnapshotData,
  UpsertDailyAdSnapshotData,
} from "@orbmetrics/core";
import { subDays } from "date-fns";
import { randomUUID } from "node:crypto";
import {
  adsSnapshotDateFromKey,
  resolveAdsClosedDayKey,
} from "../ads-date.helpers";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SYNC_CONTINUATION_CONFIG,
  SYNC_ONBOARDING_HISTORY_CONFIG,
  SYNC_SUCCESS_CACHE_TTL_SECONDS,
} from "../sync-timing.config";
import { OperationalFailureReporterService } from "./operational-failure-reporter.service";
import type { AdsAuditStage } from "../sync-job.types";

const ADS_AUDIT_PAGE_LIMIT = 100;
const ADS_AUDIT_MONEY_TOLERANCE = 0.05;

export interface AdsAuditResult {
  targetDateKey: string;
  stage: AdsAuditStage;
  status: "completed" | "skipped";
  campaignRows: number;
  itemRows: number;
  campaignRepairNeeded: boolean;
  itemRepairNeeded: boolean;
  nextCampaignOffset?: number;
  nextItemOffset?: number;
  auditRunId?: string;
  differences?: Record<string, unknown>;
}

@Injectable()
export class AdsSyncService {
  private readonly logger = new Logger(AdsSyncService.name);

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly cacheService: CacheService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly snapshotService: SnapshotService,
  ) {}

  async markAuditRunFailed(auditRunId: string | undefined): Promise<void> {
    if (!auditRunId) return;
    try {
      await this.adsSnapshotRepository.markAuditRunFailed(auditRunId);
    } catch (error) {
      this.logger.warn(
        `Não foi possível marcar Ads audit run ${auditRunId} como FAILED: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async ensureProductAdsIdentity(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceAccount | null> {
    const currentAccount = await this.accountRepository.findById(
      marketplaceAccountId,
    );
    if (
      !currentAccount?.isActive ||
      currentAccount.actionRequiredReason ||
      currentAccount.tokenStatus === "invalid"
    ) {
      return currentAccount;
    }

    const integration = this.integrationsService.resolve(marketplace);
    if (!integration.capabilities.ads) return currentAccount;

    await this.tokenHealthService.checkHealth(marketplaceAccountId);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (
      !account?.isActive ||
      account.actionRequiredReason ||
      account.tokenStatus === "invalid"
    ) {
      return account;
    }

    return this.discoverProductAdsIdentity(account, integration);
  }

  async refreshRecentSnapshots(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    options?: {
      jobId?: string | null;
      manualFailureId?: string;
      manualRetry?: {
        resourceType: "ads_item";
        itemId: string;
        campaignId?: string | null;
        dateFrom: string;
        dateTo: string;
      };
    },
  ): Promise<{ campaignRows: number; itemRows: number; partialFailuresCount: number }> {
    const startedAt = Date.now();
    if (marketplace !== "MERCADO_LIVRE") {
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }

    const currentAccount = await this.accountRepository.findById(
      marketplaceAccountId,
    );
    if (!currentAccount?.isActive || currentAccount.actionRequiredReason) {
      this.logger.debug(`ads-refresh skipped: inactive account ${marketplaceAccountId}`);
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }
    if (!currentAccount.hasProductAds || !currentAccount.advertiserId) {
      this.logger.debug(`ads-refresh skipped: no product ads for ${marketplaceAccountId}`);
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }

    await this.tokenHealthService.checkHealth(marketplaceAccountId);
    const refreshedAccount = await this.accountRepository.findById(
      marketplaceAccountId,
    );

    if (
      !refreshedAccount?.isActive ||
      refreshedAccount.actionRequiredReason ||
      refreshedAccount.tokenStatus === "invalid"
    ) {
      this.logger.warn(`ads-refresh aborted: invalid token for ${marketplaceAccountId}`);
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }
    if (!refreshedAccount.hasProductAds || !refreshedAccount.advertiserId) {
      this.logger.debug(`ads-refresh skipped: no product ads for ${marketplaceAccountId}`);
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }

    const integration = this.integrationsService.resolve(marketplace);
    const account = refreshedAccount;
    const siteId = account.advertiserSiteId ?? "MLB";
    const advertiserId = account.advertiserId;
    const token = await integration.getValidToken(marketplaceAccountId);
    const mlApi = this._mlApi(integration);

    if (options?.manualRetry?.resourceType === "ads_item") {
      return this.retryManualAdsItemFailure(account, token, siteId, options.manualRetry, options.jobId);
    }

    const targetDateKey = resolveAdsClosedDayKey(1);
    const dateFrom = adsSnapshotDateFromKey(targetDateKey);
    const dateTo = dateFrom;
    const refreshWindowKey = this._adsRefreshWindowKey(
      marketplaceAccountId,
      dateFrom,
      dateTo,
    );
    const alreadyCompleted = await this.cacheService.get<{
      completedAt: string;
      status: "completed" | "partial";
    }>(
      refreshWindowKey,
    );

    if (alreadyCompleted) {
      this.logger.log(
        `ads-refresh skipped: range ${dateFrom.toISOString().slice(0, 10)} → ${dateTo.toISOString().slice(0, 10)} já concluído para ${marketplaceAccountId} em ${alreadyCompleted.completedAt}`,
      );
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 0 };
    }

    this.logger.debug(
      `ads-refresh: syncing ${marketplaceAccountId} targetDate=${targetDateKey}`,
    );

    const campaignMetrics = await mlApi.getAdsCampaignMetrics(
      token,
      advertiserId,
      siteId,
      { dateFrom, dateTo },
      marketplaceAccountId,
    );

    this.logger.log(
      `ads-refresh [${marketplaceAccountId}]: ${campaignMetrics.length} campaign daily rows recebidos`,
    );

    if (campaignMetrics.length > 0) {
      await this._persistCampaignMetrics(account, campaignMetrics);
      await this._persistAccountDailyTotals(account, marketplace, campaignMetrics);
    }

    const itemMetricsResult = await mlApi.getAdsItemMetrics(
      token,
      advertiserId,
      siteId,
      { dateFrom, dateTo },
      marketplaceAccountId,
    );
    const itemMetrics = itemMetricsResult.rows;

    if (itemMetrics.length > 0) {
      await this._persistItemMetrics(account, itemMetrics);
    }
    const partialFailuresCount = itemMetricsResult.failures.length;
    await this._handleAdsItemPartialFailures(
      account,
      "ads_refresh",
      SYNC_PHASES.RECENT_REFRESH,
      itemMetricsResult.failures,
      {
        dateFrom: dateFrom.toISOString().slice(0, 10),
        dateTo: dateTo.toISOString().slice(0, 10),
      },
      options?.jobId ?? null,
    );

    if (campaignMetrics.length > 0) {
      await this.snapshotService.refreshAdsDerivedSnapshots({
        marketplaceAccountId: account.id,
        userId: account.userId,
        dateFrom,
        dateTo,
      });
    }

    await this.cacheService.delPattern(`ads:${account.userId}:*`);
    await this.cacheService.delPattern(`dashboard:${account.userId}:*`);
    await this.cacheService.del(`dashboard:${account.userId}`);
    await this.cacheService.set(
      refreshWindowKey,
      {
        completedAt: new Date().toISOString(),
        status: partialFailuresCount > 0 ? "partial" : "completed",
      },
      SYNC_SUCCESS_CACHE_TTL_SECONDS.adsRefreshWindow,
    );

    this.logger.log(
      `ads-refresh: done for ${marketplaceAccountId} — ${campaignMetrics.length} campaign rows, ${itemMetrics.length} item rows`,
    );
    this.logger.log(
      `[${SYNC_QUEUES.ADS_RECONCILE}] phase_completed account=${marketplaceAccountId} phase=recent_refresh elapsedMs=${Date.now() - startedAt} campaignRows=${campaignMetrics.length} itemRows=${itemMetrics.length}`,
    );
    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "ads_refresh",
      queueName: SYNC_QUEUES.ADS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
      phase: SYNC_PHASES.RECENT_REFRESH,
      status:
        partialFailuresCount > 0
          ? SYNC_EVENT_STATUSES.PARTIAL
          : SYNC_EVENT_STATUSES.COMPLETED,
      metadata: buildSyncMetadata({
        elapsedMs: Date.now() - startedAt,
        campaignRows: campaignMetrics.length,
        itemRows: itemMetrics.length,
        partialFailuresCount,
      }),
    });

    return {
      campaignRows: campaignMetrics.length,
      itemRows: itemMetrics.length,
      partialFailuresCount,
    };
  }

  async auditSnapshots(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    options: {
      targetDateKey: string;
      stage: AdsAuditStage;
      campaignOffset?: number;
      itemOffset?: number;
      jobId?: string | null;
      manualFailureId?: string;
      auditRunId?: string;
    },
  ): Promise<AdsAuditResult> {
    const startedAt = Date.now();
    if (marketplace !== "MERCADO_LIVRE") {
      return this.emptyAuditResult(options, "skipped");
    }

    const currentAccount = await this.accountRepository.findById(
      marketplaceAccountId,
    );
    if (!currentAccount?.isActive || currentAccount.actionRequiredReason) {
      this.logger.debug(`ads-audit skipped: inactive account ${marketplaceAccountId}`);
      return this.emptyAuditResult(options, "skipped");
    }

    await this.tokenHealthService.checkHealth(marketplaceAccountId);
    const account = await this.accountRepository.findById(marketplaceAccountId);

    if (!account?.isActive || account.tokenStatus === "invalid") {
      this.logger.warn(`ads-audit aborted: invalid token for ${marketplaceAccountId}`);
      return this.emptyAuditResult(options, "skipped");
    }

    if (!account.hasProductAds || !account.advertiserId) {
      this.logger.debug(`ads-audit skipped: no product ads for ${marketplaceAccountId}`);
      return this.emptyAuditResult(options, "skipped");
    }

    const targetDate = adsSnapshotDateFromKey(options.targetDateKey);
    const siteId = account.advertiserSiteId ?? "MLB";
    const advertiserId = account.advertiserId;
    const integration = this.integrationsService.resolve(marketplace);
    const token = await integration.getValidToken(marketplaceAccountId);
    const mlApi = this._mlApi(integration);

    if (options.stage === "checksum") {
      const [remoteCampaign, remoteItem, localCampaign, localItem] = await Promise.all([
        mlApi.getAdsCampaignMetricsSummary(
          token,
          advertiserId,
          siteId,
          { dateFrom: targetDate, dateTo: targetDate },
          marketplaceAccountId,
        ),
        mlApi.getAdsItemMetricsSummary(
          token,
          advertiserId,
          siteId,
          { dateFrom: targetDate, dateTo: targetDate },
          marketplaceAccountId,
        ),
        this.adsSnapshotRepository.getCampaignSummaryByAccountAndDate(
          marketplaceAccountId,
          targetDate,
        ),
        this.adsSnapshotRepository.getItemSummaryByAccountAndDate(
          marketplaceAccountId,
          targetDate,
        ),
      ]);
      const campaignDiff = this.compareAdsAuditSummaries(remoteCampaign, localCampaign);
      const itemDiff = this.compareAdsAuditSummaries(remoteItem, localItem);
      const campaignRepairNeeded = campaignDiff.length > 0;
      const itemRepairNeeded = itemDiff.length > 0;

      this.logger.log(
        `[${SYNC_QUEUES.ADS_AUDIT}] checksum account=${marketplaceAccountId} date=${options.targetDateKey} campaignRepair=${campaignRepairNeeded} itemRepair=${itemRepairNeeded}`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "ads_audit",
        queueName: SYNC_QUEUES.ADS_AUDIT,
        eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
        phase: SYNC_PHASES.ADS_AUDIT,
        status:
          campaignRepairNeeded || itemRepairNeeded
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: options.jobId ?? undefined,
        metadata: buildSyncMetadata({
          elapsedMs: Date.now() - startedAt,
          targetDateKey: options.targetDateKey,
          campaignDiff,
          itemDiff,
          remoteCampaign,
          localCampaign,
          remoteItem,
          localItem,
        }),
      });

      return {
        targetDateKey: options.targetDateKey,
        stage: "checksum",
        status: "completed",
        campaignRows: 0,
        itemRows: 0,
        campaignRepairNeeded,
        itemRepairNeeded,
        differences: {
          campaign: campaignDiff,
          item: itemDiff,
        },
      };
    }

    if (options.stage === "campaign_repair") {
      return this.repairCampaignAuditSnapshot({
        account,
        token,
        siteId,
        advertiserId,
        targetDate,
        targetDateKey: options.targetDateKey,
        offset: options.campaignOffset ?? 0,
        jobId: options.jobId ?? null,
        manualFailureId: options.manualFailureId,
        auditRunId: options.auditRunId,
      });
    }

    return this.repairItemAuditSnapshot({
      account,
      token,
      siteId,
      advertiserId,
      targetDate,
      targetDateKey: options.targetDateKey,
      offset: options.itemOffset ?? 0,
      jobId: options.jobId ?? null,
      manualFailureId: options.manualFailureId,
      auditRunId: options.auditRunId,
    });
  }

  async backfillHistory(
    account: MarketplaceAccount,
    onboardingState: MarketplaceOnboardingState,
    syncStartTime: Date,
    totalDays: number = SYNC_ONBOARDING_HISTORY_CONFIG.totalDays,
    batchDays: number = SYNC_ONBOARDING_HISTORY_CONFIG.batchDays,
  ): Promise<{
    completed: boolean;
    remainingBatches: number;
    remainingCampaigns: number;
    partialFailuresCount: number;
  }> {
    const startedAt = Date.now();
    if (!account.hasProductAds || !account.advertiserId) {
      this.logger.log(
        `[_syncAdsHistory] Pulando conta ${account.id} — hasProductAds: ${account.hasProductAds}, advertiserId: ${account.advertiserId ?? "null"}`,
      );
      await this.onboardingStateService.checkpoint(account.id, {
        currentPhase: ONBOARDING_PHASES.DONE,
        adsHistoryBatchIndex: Math.ceil(totalDays / batchDays),
      });
      return {
        completed: true,
        remainingBatches: 0,
        remainingCampaigns: 0,
        partialFailuresCount: 0,
      };
    }

    const integration = this.integrationsService.resolve(account.marketplace);
    const mlApi = this._mlApi(integration);
    const siteId = account.advertiserSiteId ?? "MLB";
    const totalBatches = Math.ceil(totalDays / batchDays);

    this.logger.log(
      `[_syncAdsHistory] Iniciando backfill de ads (${totalDays} dias, ${totalBatches} lotes) para conta ${account.id} — advertiserId: ${account.advertiserId}, siteId: ${siteId}`,
    );

    let totalCampaignRows = 0;
    let totalItemRows = 0;
    let remainingCampaigns = 0;
    let partialFailuresCount = 0;
    const startBatchIndex = onboardingState.adsHistoryBatchIndex;
    const maxBatchExclusive = Math.min(
      totalBatches,
      startBatchIndex + SYNC_CONTINUATION_CONFIG.adsHistoryWindowsPerExecution,
    );

    for (let i = startBatchIndex; i < maxBatchExclusive; i++) {
      const windowStartedAt = Date.now();
      const consumedDays = i * batchDays;
      const remainingDays = Math.max(totalDays - consumedDays, 0);
      const currentWindowDays = Math.min(batchDays, remainingDays);
      if (currentWindowDays <= 0) break;

      const dateTo = subDays(syncStartTime, consumedDays);
      const dateFrom = subDays(syncStartTime, consumedDays + currentWindowDays);
      const token = await integration.getValidToken(account.id);
      const campaigns = await mlApi.getAdsCampaignList(
        token,
        account.advertiserId,
        siteId,
        account.id,
      );
      const startCampaignOffset =
        i === onboardingState.adsHistoryBatchIndex
          ? onboardingState.adsHistoryCampaignOffset
          : 0;
      const endCampaignOffset = Math.min(
        campaigns.length,
        startCampaignOffset + SYNC_CONTINUATION_CONFIG.adsHistoryCampaignsPerExecution,
      );
      const campaignSlice = campaigns.slice(startCampaignOffset, endCampaignOffset);
      remainingCampaigns = Math.max(campaigns.length - endCampaignOffset, 0);

      this.logger.log(
        `[_syncAdsHistory] Lote ${i + 1}/${totalBatches}: ${dateFrom.toISOString().slice(0, 10)} → ${dateTo.toISOString().slice(0, 10)} campaigns=${startCampaignOffset + 1}-${endCampaignOffset}/${campaigns.length}`,
      );

      const campaignMetrics = await mlApi.getAdsCampaignMetricsForCampaigns(
        token,
        account.advertiserId,
        siteId,
        { dateFrom, dateTo },
        campaignSlice,
        account.id,
      );
      this.logger.log(
        `[_syncAdsHistory] Lote ${i + 1}/${totalBatches}: ${campaignMetrics.length} campaign daily rows recebidos`,
      );

      if (campaignMetrics.length > 0) {
        await this._persistCampaignMetrics(account, campaignMetrics);
        totalCampaignRows += campaignMetrics.length;
      }

      const finishedCampaignsForWindow = endCampaignOffset >= campaigns.length;

      let itemMetrics: Array<{
        externalId: string;
        campaignId?: string | null;
        date: Date;
        cost: number;
        clicks: number;
        prints: number;
        ctr: number;
        cpc: number;
        acos: number;
        roas: number;
        directAmount: number;
        indirectAmount: number;
        totalAmount: number;
        unitsQuantity: number;
        organicUnitsQuantity: number;
        organicUnitsAmount: number;
        organicItemsQuantity: number;
        advertisingItemsQuantity: number;
      }> = [];
      let itemMetricsFailuresCount = 0;

      if (finishedCampaignsForWindow) {
        const rebuiltAccountRows =
          await this.adsSnapshotRepository.rebuildAccountDailyTotalsFromCampaigns({
            marketplaceAccountId: account.id,
            userId: account.userId,
            marketplace: account.marketplace,
            dateFrom: this._toSnapshotDate(dateFrom),
            dateTo: this._toSnapshotDate(dateTo),
          });
        await this.snapshotService.refreshAdsDerivedSnapshots({
          marketplaceAccountId: account.id,
          userId: account.userId,
          dateFrom: this._toSnapshotDate(dateFrom),
          dateTo: this._toSnapshotDate(dateTo),
        });
        this.logger.log(
          `[_syncAdsHistory] Lote ${i + 1}/${totalBatches}: ${rebuiltAccountRows} account daily rows reconstruídos`,
        );

        const itemMetricsResult = await mlApi.getAdsItemMetrics(
          token,
          account.advertiserId,
          siteId,
          { dateFrom, dateTo },
          account.id,
        );
        itemMetrics = itemMetricsResult.rows;
        this.logger.log(
          `[_syncAdsHistory] Lote ${i + 1}/${totalBatches}: ${itemMetrics.length} item daily rows recebidos`,
        );

        if (itemMetrics.length > 0) {
          await this._persistItemMetrics(account, itemMetrics);
          totalItemRows += itemMetrics.length;
        }
        await this._handleAdsItemPartialFailures(
          account,
          "ads_backfill",
          SYNC_PHASES.ADS_HISTORY_WINDOW,
          itemMetricsResult.failures,
          {
            batchIndex: i + 1,
            totalBatches,
            dateFrom: dateFrom.toISOString().slice(0, 10),
            dateTo: dateTo.toISOString().slice(0, 10),
          },
          null,
        );
        itemMetricsFailuresCount = itemMetricsResult.failures.length;
        partialFailuresCount += itemMetricsResult.failures.length;

        await this.onboardingStateService.checkpoint(account.id, {
          currentPhase:
            i + 1 >= totalBatches
              ? ONBOARDING_PHASES.DONE
              : ONBOARDING_PHASES.ADS_HISTORY,
          adsHistoryBatchIndex: i + 1,
          adsHistoryCampaignOffset: 0,
        });
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] checkpoint phase=ads_history account=${account.id} batch=${i + 1}/${totalBatches} days=${currentWindowDays} campaigns=${campaigns.length}/${campaigns.length}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
          phase:
            i + 1 >= totalBatches
              ? ONBOARDING_PHASES.DONE
              : ONBOARDING_PHASES.ADS_HISTORY,
          status: SYNC_EVENT_STATUSES.RUNNING,
          metadata: buildSyncMetadata({
            batchIndex: i + 1,
            totalBatches,
            currentWindowDays,
            campaignsProcessed: campaigns.length,
            campaignsTotal: campaigns.length,
          }),
        });
      } else {
        await this.onboardingStateService.checkpoint(account.id, {
          currentPhase: ONBOARDING_PHASES.ADS_HISTORY,
          adsHistoryBatchIndex: i,
          adsHistoryCampaignOffset: endCampaignOffset,
        });
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] checkpoint phase=ads_history account=${account.id} batch=${i + 1}/${totalBatches} days=${currentWindowDays} campaigns=${endCampaignOffset}/${campaigns.length}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
          phase: ONBOARDING_PHASES.ADS_HISTORY,
          status: SYNC_EVENT_STATUSES.RUNNING,
          metadata: buildSyncMetadata({
            batchIndex: i + 1,
            totalBatches,
            currentWindowDays,
            campaignsProcessed: endCampaignOffset,
            campaignsTotal: campaigns.length,
          }),
        });
      }
      this.logger.log(
        `[ads.backfill] phase_completed account=${account.id} phase=ads_history_window elapsedMs=${Date.now() - windowStartedAt} batch=${i + 1}/${totalBatches} campaignRows=${campaignMetrics.length} itemRows=${itemMetrics.length} finishedCampaignsForWindow=${finishedCampaignsForWindow}`,
      );
      const windowPartialFailuresCount = finishedCampaignsForWindow
        ? itemMetricsFailuresCount
        : 0;
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "ads_backfill",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
        phase: SYNC_PHASES.ADS_HISTORY_WINDOW,
        status:
          windowPartialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        metadata: buildSyncMetadata({
          elapsedMs: Date.now() - windowStartedAt,
          batchIndex: i + 1,
          totalBatches,
          campaignRows: campaignMetrics.length,
          itemRows: itemMetrics.length,
          finishedCampaignsForWindow,
          partialFailuresCount: windowPartialFailuresCount,
        }),
      });
    }

    await this.cacheService.delPattern(`ads:${account.userId}:*`);

    const latestState = await this.onboardingStateService.findByMarketplaceAccountId(
      account.id,
    );
    const remainingBatches = Math.max(
      totalBatches - (latestState?.adsHistoryBatchIndex ?? totalBatches),
      0,
    );
    this.logger.log(
      `[_syncAdsHistory] Concluído para conta ${account.id} — ${totalCampaignRows} campaign rows + ${totalItemRows} item rows salvos`,
    );
    this.logger.log(
      `[ads.backfill] job_completed account=${account.id} elapsedMs=${Date.now() - startedAt} completed=${remainingBatches === 0} remainingBatches=${remainingBatches} campaignOffset=${latestState?.adsHistoryCampaignOffset ?? 0}`,
    );

    return {
      completed: remainingBatches === 0,
      remainingBatches,
      remainingCampaigns,
      partialFailuresCount,
    };
  }

  private async _persistCampaignMetrics(
    account: MarketplaceAccount,
    campaignMetrics: NormalizedAdsCampaignMetrics[],
  ): Promise<void> {
    await this.adsSnapshotRepository.upsertManyCampaigns(
      this.toCampaignSnapshotRows(account, campaignMetrics),
    );
  }

  private toCampaignSnapshotRows(
    account: MarketplaceAccount,
    campaignMetrics: NormalizedAdsCampaignMetrics[],
  ): UpsertDailyAdCampaignSnapshotData[] {
    return campaignMetrics.map((r) => ({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      campaignId: r.campaignId,
      campaignName: r.campaignName,
      status: r.status,
      date: this._toSnapshotDate(r.date),
      adSpend: r.cost,
      clicks: r.clicks,
      prints: r.prints,
      ctr: r.ctr,
      cpc: r.cpc,
      acos: r.acos,
      acosTarget: r.acosTarget,
      roas: r.roas,
      directAmount: r.directAmount,
      indirectAmount: r.indirectAmount,
      totalAmount: r.totalAmount,
      unitsQuantity: r.unitsQuantity,
      strategy: r.strategy,
      budget: r.budget,
      roasTarget: r.roasTarget,
      organicUnitsQuantity: r.organicUnitsQuantity,
      organicUnitsAmount: r.organicUnitsAmount,
      organicItemsQuantity: r.organicItemsQuantity,
      advertisingItemsQuantity: r.advertisingItemsQuantity,
      cvr: r.cvr,
      sov: r.sov,
    }));
  }

  private async _persistAccountDailyTotals(
    account: MarketplaceAccount,
    marketplace: Marketplace,
    campaignMetrics: NormalizedAdsCampaignMetrics[],
  ): Promise<void> {
    const byDate = new Map<
      string,
      Omit<UpsertDailyAdSnapshotData, "userId" | "marketplace" | "date" | "marketplaceAccountId"> & {
        sovNumerator?: number;
        cvrNumerator?: number;
      }
    >();

    for (const r of campaignMetrics) {
      const key = this._toDateKey(r.date);
      const ex = byDate.get(key);
      if (ex) {
        ex.adSpend += r.cost;
        ex.clicks += r.clicks;
        ex.prints += r.prints;
        ex.directAmount += r.directAmount;
        ex.indirectAmount += r.indirectAmount;
        ex.totalAmount += r.totalAmount;
        ex.organicUnitsAmount = (ex.organicUnitsAmount ?? 0) + r.organicUnitsAmount;
        ex.ctr = ex.prints > 0 ? ex.clicks / ex.prints : 0;
        ex.cpc = ex.clicks > 0 ? ex.adSpend / ex.clicks : 0;
        ex.acos = ex.totalAmount > 0 ? (ex.adSpend / ex.totalAmount) * 100 : 0;
        ex.roas = ex.adSpend > 0 ? ex.totalAmount / ex.adSpend : 0;
        ex.sovNumerator = (ex.sovNumerator ?? 0) + r.sov * r.cost;
        ex.cvrNumerator = (ex.cvrNumerator ?? 0) + r.cvr * r.clicks;
        ex.cvr = ex.clicks > 0 ? (ex.cvrNumerator ?? 0) / ex.clicks : 0;
      } else {
        byDate.set(key, {
          adSpend: r.cost,
          clicks: r.clicks,
          prints: r.prints,
          ctr: r.ctr,
          cpc: r.cpc,
          acos: r.acos,
          roas: r.roas,
          cvr: r.cvr,
          directAmount: r.directAmount,
          indirectAmount: r.indirectAmount,
          totalAmount: r.totalAmount,
          organicUnitsAmount: r.organicUnitsAmount,
          sovNumerator: r.sov * r.cost,
          cvrNumerator: r.cvr * r.clicks,
          sov: 0,
        });
      }
    }

    for (const [, metrics] of byDate) {
      metrics.sov = metrics.adSpend > 0
        ? (metrics.sovNumerator ?? 0) / metrics.adSpend
        : 0;
    }

    const accountRows: UpsertDailyAdSnapshotData[] = Array.from(byDate.entries()).map(
      ([key, { sovNumerator: _sov, cvrNumerator: _cvr, ...metrics }]) => ({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace,
        date: new Date(key + "T00:00:00.000Z"),
        ...metrics,
      }),
    );

    await this.adsSnapshotRepository.upsertMany(accountRows);
  }

  private async _persistItemMetrics(
    account: MarketplaceAccount,
    itemMetrics: Array<{
      externalId: string;
      campaignId?: string | null;
      date: Date | string;
      cost: number;
      clicks: number;
      prints: number;
      ctr: number;
      cpc: number;
      acos: number;
      roas: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity: number;
      organicUnitsQuantity: number;
      organicUnitsAmount: number;
      organicItemsQuantity: number;
      advertisingItemsQuantity: number;
    }>,
  ): Promise<void> {
    await this.adsSnapshotRepository.upsertManyItems(
      this.toItemSnapshotRows(account, itemMetrics),
    );
  }

  private toItemSnapshotRows(
    account: MarketplaceAccount,
    itemMetrics: Array<{
      externalId: string;
      campaignId?: string | null;
      date: Date | string;
      cost: number;
      clicks: number;
      prints: number;
      ctr: number;
      cpc: number;
      acos: number;
      roas: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity: number;
      organicUnitsQuantity: number;
      organicUnitsAmount: number;
      organicItemsQuantity: number;
      advertisingItemsQuantity: number;
    }>,
  ): UpsertDailyAdItemSnapshotData[] {
    return itemMetrics.map((r) => ({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      itemId: r.externalId,
      campaignId: r.campaignId ?? "",
      date: this._toSnapshotDate(r.date),
      adSpend: r.cost,
      clicks: r.clicks,
      prints: r.prints,
      ctr: r.ctr,
      cpc: r.cpc,
      acos: r.acos,
      roas: r.roas,
      directAmount: r.directAmount,
      indirectAmount: r.indirectAmount,
      totalAmount: r.totalAmount,
      unitsQuantity: r.unitsQuantity,
      organicUnitsQuantity: r.organicUnitsQuantity,
      organicUnitsAmount: r.organicUnitsAmount,
      organicItemsQuantity: r.organicItemsQuantity,
      advertisingItemsQuantity: r.advertisingItemsQuantity,
    }));
  }

  private async repairCampaignAuditSnapshot(input: {
    account: MarketplaceAccount;
    token: string;
    siteId: string;
    advertiserId: string;
    targetDate: Date;
    targetDateKey: string;
    offset: number;
    jobId: string | null;
    manualFailureId?: string;
    auditRunId?: string;
  }): Promise<AdsAuditResult> {
    const integration = this.integrationsService.resolve(input.account.marketplace);
    const mlApi = this._mlApi(integration);
    const run = await this.adsSnapshotRepository.getOrCreateAuditRun({
      id: input.auditRunId,
      marketplaceAccountId: input.account.id,
      kind: AdsAuditRunKind.CAMPAIGN,
      dateFrom: input.targetDate,
      dateTo: input.targetDate,
      manualFailureId: input.manualFailureId,
    });
    if (run.status === AdsAuditRunStatus.COMPLETED) {
      await this.invalidateAdsCaches(input.account.userId);
      if (run.actualChecksum && run.actualChecksum === run.expectedChecksum) {
        await this.failureReporter.resolveManualFailureIfPresent(
          input.manualFailureId ?? run.manualFailureId ?? undefined,
          "Auditoria de campanhas promovida e validada com sucesso",
        );
      }
      return {
        targetDateKey: input.targetDateKey,
        stage: "campaign_repair",
        status: "completed",
        campaignRows: 0,
        itemRows: 0,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        auditRunId: run.id,
      };
    }
    const leaseOwner = input.jobId ?? `ads-audit:${process.pid}:${randomUUID()}`;
    if (!(await this.adsSnapshotRepository.claimAuditRun(run.id, leaseOwner))) {
      return {
        targetDateKey: input.targetDateKey,
        stage: "campaign_repair",
        status: "completed",
        campaignRows: 0,
        itemRows: 0,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        nextCampaignOffset: run.nextOffset,
        auditRunId: run.id,
      };
    }
    let offset = run.nextOffset;
    let processedRows = 0;
    let nextOffset: number | null = null;
    const startedAt = Date.now();

    for (
      let i = 0;
      i < SYNC_CONTINUATION_CONFIG.adsAuditRequestsPerExecution &&
      run.status !== AdsAuditRunStatus.READY_TO_PROMOTE;
      i++
    ) {
      let page: AdsCampaignMetricsPage;
      try {
        page = await mlApi.getAdsCampaignMetricsPage(
          input.token,
          input.advertiserId,
          input.siteId,
          { dateFrom: input.targetDate, dateTo: input.targetDate },
          input.account.id,
          { limit: ADS_AUDIT_PAGE_LIMIT, offset },
        );
      } catch (error) {
        const retryCount = await this.prepareAuditRunRetry(
          run.id,
          leaseOwner,
          error,
        );
        this.attachAdsAuditRunId(error, run.id, retryCount);
        throw error;
      }
      const rows = this.toCampaignSnapshotRows(input.account, page.rows);

      await this.adsSnapshotRepository.stageCampaignAuditPage(
        run.id,
        rows,
        page.nextOffset,
      );

      processedRows += rows.length;
      nextOffset = page.nextOffset;
      if (nextOffset === null) {
        break;
      }
      offset = nextOffset;
    }

    if (nextOffset !== null) {
      await this.adsSnapshotRepository.releaseAuditRun(run.id, leaseOwner);
      return {
        targetDateKey: input.targetDateKey,
        stage: "campaign_repair",
        status: "completed",
        campaignRows: processedRows,
        itemRows: 0,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        nextCampaignOffset: nextOffset,
        auditRunId: run.id,
      };
    }

    const promoted = await this.adsSnapshotRepository.promoteCampaignAuditRun(
      run.id,
    );
    await this.invalidateAdsCaches(input.account.userId);
    if (
      promoted.actualChecksum &&
      promoted.actualChecksum === promoted.expectedChecksum
    ) {
      await this.failureReporter.resolveManualFailureIfPresent(
        input.manualFailureId ?? promoted.manualFailureId ?? undefined,
        "Auditoria de campanhas promovida e validada com sucesso",
      );
    }
    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.account.id,
      userId: input.account.userId,
      marketplace: input.account.marketplace,
      source: "ads_audit",
      queueName: SYNC_QUEUES.ADS_AUDIT,
      eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
      phase: SYNC_PHASES.ADS_AUDIT,
      status: SYNC_EVENT_STATUSES.COMPLETED,
      jobId: input.jobId ?? undefined,
      metadata: buildSyncMetadata({
        targetDateKey: input.targetDateKey,
        repairStage: "campaign_repair",
        elapsedMs: Date.now() - startedAt,
        campaignRows: processedRows,
      }),
    });

    return {
      targetDateKey: input.targetDateKey,
      stage: "campaign_repair",
      status: "completed",
      campaignRows: processedRows,
      itemRows: 0,
      campaignRepairNeeded: false,
      itemRepairNeeded: false,
      auditRunId: run.id,
    };
  }

  private async repairItemAuditSnapshot(input: {
    account: MarketplaceAccount;
    token: string;
    siteId: string;
    advertiserId: string;
    targetDate: Date;
    targetDateKey: string;
    offset: number;
    jobId: string | null;
    manualFailureId?: string;
    auditRunId?: string;
  }): Promise<AdsAuditResult> {
    const integration = this.integrationsService.resolve(input.account.marketplace);
    const mlApi = this._mlApi(integration);
    const run = await this.adsSnapshotRepository.getOrCreateAuditRun({
      id: input.auditRunId,
      marketplaceAccountId: input.account.id,
      kind: AdsAuditRunKind.ITEM,
      dateFrom: input.targetDate,
      dateTo: input.targetDate,
      manualFailureId: input.manualFailureId,
    });
    if (run.status === AdsAuditRunStatus.COMPLETED) {
      await this.invalidateAdsCaches(input.account.userId);
      if (run.actualChecksum && run.actualChecksum === run.expectedChecksum) {
        await this.failureReporter.resolveManualFailureIfPresent(
          input.manualFailureId ?? run.manualFailureId ?? undefined,
          "Auditoria de itens de Ads promovida e validada com sucesso",
        );
      }
      return {
        targetDateKey: input.targetDateKey,
        stage: "item_repair",
        status: "completed",
        campaignRows: 0,
        itemRows: 0,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        auditRunId: run.id,
      };
    }
    const leaseOwner = input.jobId ?? `ads-audit:${process.pid}:${randomUUID()}`;
    if (!(await this.adsSnapshotRepository.claimAuditRun(run.id, leaseOwner))) {
      return {
        targetDateKey: input.targetDateKey,
        stage: "item_repair",
        status: "completed",
        campaignRows: 0,
        itemRows: 0,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        nextItemOffset: run.nextOffset,
        auditRunId: run.id,
      };
    }
    let offset = run.nextOffset;
    let processedRows = 0;
    let nextOffset: number | null = null;
    const startedAt = Date.now();

    for (
      let i = 0;
      i < SYNC_CONTINUATION_CONFIG.adsAuditRequestsPerExecution &&
      run.status !== AdsAuditRunStatus.READY_TO_PROMOTE;
      i++
    ) {
      let page: AdsItemMetricsPage;
      try {
        page = await mlApi.getAdsItemMetricsPage(
          input.token,
          input.advertiserId,
          input.siteId,
          { dateFrom: input.targetDate, dateTo: input.targetDate },
          input.account.id,
          { limit: ADS_AUDIT_PAGE_LIMIT, offset },
        );
      } catch (error) {
        const retryCount = await this.prepareAuditRunRetry(
          run.id,
          leaseOwner,
          error,
        );
        this.attachAdsAuditRunId(error, run.id, retryCount);
        throw error;
      }
      const rows = this.toItemSnapshotRows(input.account, page.rows);

      await this.adsSnapshotRepository.stageItemAuditPage(
        run.id,
        rows,
        page.nextOffset,
      );

      processedRows += rows.length;
      nextOffset = page.nextOffset;
      if (nextOffset === null) {
        break;
      }
      offset = nextOffset;
    }

    if (nextOffset !== null) {
      await this.adsSnapshotRepository.releaseAuditRun(run.id, leaseOwner);
      return {
        targetDateKey: input.targetDateKey,
        stage: "item_repair",
        status: "completed",
        campaignRows: 0,
        itemRows: processedRows,
        campaignRepairNeeded: false,
        itemRepairNeeded: false,
        nextItemOffset: nextOffset,
        auditRunId: run.id,
      };
    }

    const promoted = await this.adsSnapshotRepository.promoteItemAuditRun(
      run.id,
    );
    await this.invalidateAdsCaches(input.account.userId);
    if (
      promoted.actualChecksum &&
      promoted.actualChecksum === promoted.expectedChecksum
    ) {
      await this.failureReporter.resolveManualFailureIfPresent(
        input.manualFailureId ?? promoted.manualFailureId ?? undefined,
        "Auditoria de itens de Ads promovida e validada com sucesso",
      );
    }
    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.account.id,
      userId: input.account.userId,
      marketplace: input.account.marketplace,
      source: "ads_audit",
      queueName: SYNC_QUEUES.ADS_AUDIT,
      eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
      phase: SYNC_PHASES.ADS_AUDIT,
      status: SYNC_EVENT_STATUSES.COMPLETED,
      jobId: input.jobId ?? undefined,
      metadata: buildSyncMetadata({
        targetDateKey: input.targetDateKey,
        repairStage: "item_repair",
        elapsedMs: Date.now() - startedAt,
        itemRows: processedRows,
      }),
    });

    return {
      targetDateKey: input.targetDateKey,
      stage: "item_repair",
      status: "completed",
      campaignRows: 0,
      itemRows: processedRows,
      campaignRepairNeeded: false,
      itemRepairNeeded: false,
      auditRunId: run.id,
    };
  }

  private compareAdsAuditSummaries(
    remote: AdsAuditMetricsSummary,
    local: AdsAuditMetricsSummary,
  ): Array<{ field: string; remote: number; local: number; delta: number }> {
    const moneyFields: Array<keyof AdsAuditMetricsSummary> = [
      "cost",
      "directAmount",
      "indirectAmount",
      "totalAmount",
      "organicUnitsAmount",
    ];
    const countFields: Array<keyof AdsAuditMetricsSummary> = [
      "rowCount",
      "clicks",
      "prints",
      "unitsQuantity",
      "organicUnitsQuantity",
      "organicItemsQuantity",
      "advertisingItemsQuantity",
    ];
    const differences: Array<{
      field: string;
      remote: number;
      local: number;
      delta: number;
    }> = [];

    for (const field of moneyFields) {
      const delta = Math.abs(Number(remote[field]) - Number(local[field]));
      if (delta > ADS_AUDIT_MONEY_TOLERANCE) {
        differences.push({
          field,
          remote: Number(remote[field]),
          local: Number(local[field]),
          delta,
        });
      }
    }

    for (const field of countFields) {
      const remoteValue = Math.round(Number(remote[field]));
      const localValue = Math.round(Number(local[field]));
      if (remoteValue !== localValue) {
        differences.push({
          field,
          remote: remoteValue,
          local: localValue,
          delta: Math.abs(remoteValue - localValue),
        });
      }
    }

    return differences;
  }

  private async prepareAuditRunRetry(
    runId: string,
    leaseOwner: string,
    error: unknown,
  ): Promise<number | null> {
    if (error instanceof MlRateLimitError) {
      await this.adsSnapshotRepository.releaseAuditRun(runId, leaseOwner);
      return null;
    }
    return this.adsSnapshotRepository.markAuditRunRetryWait(runId, leaseOwner);
  }

  private async invalidateAdsCaches(userId: string): Promise<void> {
    await this.cacheService.delPattern(`ads:${userId}:*`);
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.del(`dashboard:${userId}`);
  }

  private attachAdsAuditRunId(
    error: unknown,
    runId: string,
    retryCount: number | null,
  ): void {
    if (!error || typeof error !== "object") return;
    try {
      Object.defineProperty(error, "adsAuditRunId", {
        value: runId,
        enumerable: false,
        configurable: true,
      });
      if (retryCount !== null) {
        Object.defineProperty(error, "adsAuditRetryCount", {
          value: retryCount,
          enumerable: false,
          configurable: true,
        });
      }
    } catch {
      // A identidade durável permanece no banco mesmo quando o erro é imutável.
    }
  }

  private emptyAuditResult(
    options: { targetDateKey: string; stage: AdsAuditStage },
    status: "completed" | "skipped",
  ): AdsAuditResult {
    return {
      targetDateKey: options.targetDateKey,
      stage: options.stage,
      status,
      campaignRows: 0,
      itemRows: 0,
      campaignRepairNeeded: false,
      itemRepairNeeded: false,
    };
  }

  private _toDateKey(value: Date | string): string {
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid ads metric date: ${String(value)}`);
    }

    return parsed.toISOString().slice(0, 10);
  }

  private _toSnapshotDate(value: Date | string): Date {
    return new Date(`${this._toDateKey(value)}T00:00:00.000Z`);
  }

  private async discoverProductAdsIdentity(
    account: MarketplaceAccount,
    integration: ReturnType<IntegrationsService["resolve"]>,
  ): Promise<MarketplaceAccount> {
    if (!integration.capabilities.ads) return account;

    if (account.advertiserId) {
      if (account.hasProductAds) return account;
      return this.accountRepository.updateAdvertiserId(
        account.id,
        account.advertiserId,
        account.advertiserSiteId,
        true,
      );
    }

    const token = await integration.getValidToken(account.id);
    const advertiserInfo = await integration.getAdvertiserId(token, account.id);
    const advertiserId = advertiserInfo?.advertiserId ?? null;
    const siteId = advertiserInfo?.siteId ?? null;

    return this.accountRepository.updateAdvertiserId(
      account.id,
      advertiserId,
      siteId,
      advertiserId !== null,
    );
  }

  private _adsRefreshWindowKey(
    marketplaceAccountId: string,
    dateFrom: Date,
    dateTo: Date,
  ): string {
    return [
      "sync",
      "ads-refresh",
      marketplaceAccountId,
      this._toDateKey(dateFrom),
      this._toDateKey(dateTo),
      "completed",
    ].join(":");
  }

  private async _handleAdsItemPartialFailures(
    account: MarketplaceAccount,
    source: "ads_refresh" | "ads_backfill",
    phase: string,
    failures: AdsItemMetricFailure[],
    context: Record<string, unknown>,
    jobId: string | null,
  ): Promise<void> {
    if (failures.length === 0) {
      return;
    }

    await this.failureReporter.reportUnitPartialFailures({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source,
      queueName:
        source === "ads_backfill"
          ? SYNC_QUEUES.ONBOARDING_HISTORY_ADS
          : SYNC_QUEUES.ADS_RECONCILE,
      phase,
      jobId,
      message: `${failures.length} anúncio(s) de Ads ficaram pendentes em fila manual`,
      context,
      failures: failures.map((failure) => {
        const resolution = classifyMlFailure({
          statusCode: failure.statusCode ?? null,
          errorMessage: failure.error,
        });
        return {
          resourceType: "ads_item",
          resourceId: failure.externalId,
          classification: resolution.classification,
          retryable: resolution.retryable,
          errorCode: failure.statusCode ? String(failure.statusCode) : null,
          errorMessage: resolution.errorMessage,
          retryPayload: {
            __queueName: SYNC_QUEUES.ADS_RECONCILE,
            marketplaceAccountId: account.id,
            marketplace: account.marketplace,
            manualRetry: {
              resourceType: "ads_item",
              itemId: failure.externalId,
              campaignId: failure.campaignId ?? null,
              dateFrom: String(context.dateFrom ?? ""),
              dateTo: String(context.dateTo ?? ""),
            },
          },
          metadata: {
            campaignId: failure.campaignId ?? null,
            context: failure.context,
          },
        };
      }),
    });
  }

  private async retryManualAdsItemFailure(
    account: MarketplaceAccount,
    token: string,
    siteId: string,
    manualRetry: {
      resourceType: "ads_item";
      itemId: string;
      campaignId?: string | null;
      dateFrom: string;
      dateTo: string;
    },
    jobId?: string | null,
  ): Promise<{ campaignRows: number; itemRows: number; partialFailuresCount: number }> {
    const integration = this.integrationsService.resolve(account.marketplace);
    const mlApi = this._mlApi(integration);
    const result = await mlApi.getAdsItemMetricsForItem(
      token,
      siteId,
      manualRetry.itemId,
      {
        sellerId: account.externalId,
        dateFrom: new Date(`${manualRetry.dateFrom}T00:00:00.000Z`),
        dateTo: new Date(`${manualRetry.dateTo}T00:00:00.000Z`),
        marketplaceAccountId: account.id,
      },
      account.id,
      manualRetry.campaignId ?? null,
    );

    if (result.rows.length > 0) {
      await this._persistItemMetrics(account, result.rows);
      await this.cacheService.delPattern(`ads:${account.userId}:*`);
    }

    if (result.failure) {
      await this._handleAdsItemPartialFailures(
        account,
        "ads_refresh",
        SYNC_PHASES.RECENT_REFRESH,
        [result.failure],
        {
          dateFrom: manualRetry.dateFrom,
          dateTo: manualRetry.dateTo,
          manualRetry: true,
        },
        jobId ?? null,
      );
      return { campaignRows: 0, itemRows: 0, partialFailuresCount: 1 };
    }

    return { campaignRows: 0, itemRows: result.rows.length, partialFailuresCount: 0 };
  }

  private _mlApi(integration: unknown): {
    getAdsCampaignMetrics: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId?: string,
    ) => Promise<NormalizedAdsCampaignMetrics[]>;
    getAdsCampaignMetricsPage: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId: string,
      options?: { limit?: number; offset?: number },
    ) => Promise<AdsCampaignMetricsPage>;
    getAdsCampaignMetricsSummary: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId: string,
    ) => Promise<AdsAuditMetricsSummary>;
    getAdsCampaignList: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      accountId?: string,
    ) => Promise<
      Array<{
        id: number;
        name?: string;
        status?: string;
        acos_target?: number | null;
        roas_target?: number | null;
        strategy?: string | null;
        budget?: number | string | null;
      }>
    >;
    getAdsCampaignMetricsForCampaigns: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      campaigns: Array<{
        id: number;
        name?: string;
        status?: string;
        acos_target?: number | null;
        roas_target?: number | null;
        strategy?: string | null;
        budget?: number | string | null;
      }>,
      accountId?: string,
    ) => Promise<NormalizedAdsCampaignMetrics[]>;
    getAdsItemMetrics: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId?: string,
    ) => Promise<AdsItemMetricsResult>;
    getAdsItemMetricsPage: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId: string,
      options?: { limit?: number; offset?: number },
    ) => Promise<AdsItemMetricsPage>;
    getAdsItemMetricsSummary: (
      accessToken: string,
      advertiserId: string,
      siteId: string,
      params: { dateFrom: Date; dateTo: Date },
      accountId: string,
    ) => Promise<AdsAuditMetricsSummary>;
    getAdsItemMetricsForItem: (
      accessToken: string,
      siteId: string,
      itemId: string,
      params: { sellerId: string; dateFrom: Date; dateTo: Date; marketplaceAccountId?: string },
      accountId?: string,
      campaignId?: string | null,
    ) => Promise<
      | { rows: NormalizedAdsItemMetrics[]; failure?: undefined }
      | { rows: []; failure: AdsItemMetricFailure }
    >;
  } {
    return (integration as {
      apiService: {
        getAdsCampaignMetrics: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId?: string,
        ) => Promise<NormalizedAdsCampaignMetrics[]>;
        getAdsCampaignMetricsPage: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId: string,
          options?: { limit?: number; offset?: number },
        ) => Promise<AdsCampaignMetricsPage>;
        getAdsCampaignMetricsSummary: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId: string,
        ) => Promise<AdsAuditMetricsSummary>;
        getAdsCampaignList: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          accountId?: string,
        ) => Promise<
          Array<{
            id: number;
            name?: string;
            status?: string;
            acos_target?: number | null;
            roas_target?: number | null;
            strategy?: string | null;
            budget?: number | string | null;
          }>
        >;
        getAdsCampaignMetricsForCampaigns: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          campaigns: Array<{
            id: number;
            name?: string;
            status?: string;
            acos_target?: number | null;
            roas_target?: number | null;
            strategy?: string | null;
            budget?: number | string | null;
          }>,
          accountId?: string,
        ) => Promise<NormalizedAdsCampaignMetrics[]>;
        getAdsItemMetrics: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId?: string,
        ) => Promise<AdsItemMetricsResult>;
        getAdsItemMetricsPage: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId: string,
          options?: { limit?: number; offset?: number },
        ) => Promise<AdsItemMetricsPage>;
        getAdsItemMetricsSummary: (
          accessToken: string,
          advertiserId: string,
          siteId: string,
          params: { dateFrom: Date; dateTo: Date },
          accountId: string,
        ) => Promise<AdsAuditMetricsSummary>;
        getAdsItemMetricsForItem: (
          accessToken: string,
          siteId: string,
          itemId: string,
          params: { sellerId: string; dateFrom: Date; dateTo: Date; marketplaceAccountId?: string },
          accountId?: string,
          campaignId?: string | null,
        ) => Promise<
          | { rows: NormalizedAdsItemMetrics[]; failure?: undefined }
          | { rows: []; failure: AdsItemMetricFailure }
        >;
      };
    }).apiService;
  }
}
