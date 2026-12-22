import { InjectQueue, Processor } from "@nestjs/bullmq";
import { Job, Queue } from "bullmq";
import { Marketplace } from "@prisma/client";
import { differenceInCalendarDays } from "date-fns";
import {
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  MlRateLimitError,
  ONBOARDING_PHASES,
  OperationalEventsService,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { AdsSyncService } from "../services/ads-sync.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { SyncCapacityService } from "../services/sync-capacity.service";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../sync-observability";
import type { MarketplaceAdsBackfillJobData } from "../sync-job.types";
import {
  SYNC_CAPACITY_DELAY_MS,
  SYNC_CAPACITY_JITTER_MS,
  SYNC_CONTINUATION_CONFIG,
  SYNC_QUEUE_BACKOFF_MS,
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";

type AdsHistoryRange = Required<
  Pick<MarketplaceAdsBackfillJobData, "dateFrom" | "dateTo">
>;

@Processor(SYNC_QUEUES.ONBOARDING_HISTORY_ADS, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class MarketplaceAdsBackfillProcessor extends BaseSyncProcessor<MarketplaceAdsBackfillJobData> {
  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly adsSyncService: AdsSyncService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly syncCapacityService: SyncCapacityService,
    private readonly syncEventService: SyncEventService,
    private readonly operationalEventsService: OperationalEventsService,
    workerJobExecutionService: WorkerJobExecutionService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_ADS)
    private readonly adsBackfillQueue: Queue,
  ) {
    super(MarketplaceAdsBackfillProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<MarketplaceAdsBackfillJobData>): Promise<void> {
    const { marketplaceAccountId } = job.data;
    const historyRange = this.getHistoryRange(job.data);

    const account = await this.marketplaceAccountService.findById(
      marketplaceAccountId,
    );
    if (!account) {
      this.logger.warn(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] Conta ${marketplaceAccountId} não encontrada`,
      );
      return;
    }
    if (!account.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] Conta ${marketplaceAccountId} inativa ou aguardando ação; job ignorado`,
      );
      return;
    }

    const onboardingState =
      await this.onboardingStateService.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!onboardingState) {
      this.logger.warn(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] Estado de onboarding ausente para conta ${marketplaceAccountId}`,
      );
      return;
    }

    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "ads_backfill",
      queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: ONBOARDING_PHASES.ADS_HISTORY,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      message: "Backfill de Ads iniciado",
    });

    const lease = await this.syncCapacityService.acquireHistoricalLease(
      marketplaceAccountId,
      SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
    );
    if (!lease) {
      await this.adsBackfillQueue.add(
        SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          ...(historyRange ?? {}),
        },
        {
          jobId: `ads-backfill-capacity-${account.id}-${Date.now()}`,
          attempts: 1,
          delay: SYNC_CAPACITY_DELAY_MS.adsBackfill,
          removeOnComplete: 10,
          removeOnFail: 10,
        },
      );
      this.logger.warn(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] capacidade ocupada para conta ${marketplaceAccountId} — reagendando em ${SYNC_CAPACITY_DELAY_MS.adsBackfill}ms`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "ads_backfill",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
        phase: ONBOARDING_PHASES.ADS_HISTORY,
        status: SYNC_EVENT_STATUSES.REQUEUED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: "Capacidade histórica ocupada para a conta",
        metadata: {
          delayMs: SYNC_CAPACITY_DELAY_MS.adsBackfill,
        },
      });
      return;
    }

    let domainLease = null;
    try {
      domainLease = await this.syncCapacityService.acquireDomainLease(
        "ads_history",
        `${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}:${account.id}`,
      );
      if (!domainLease) {
        const delayMs = this.withAccountJitter(
          SYNC_CAPACITY_DELAY_MS.adsHistoryDomain,
          account.id,
          SYNC_CAPACITY_JITTER_MS.adsHistoryDomain,
        );
        await this.adsBackfillQueue.add(
          SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          {
            marketplaceAccountId: account.id,
            marketplace: account.marketplace,
            ...(historyRange ?? {}),
          },
          {
            jobId: `ads-backfill-domain-${account.id}-${Date.now()}`,
            attempts: 1,
            delay: delayMs,
            removeOnComplete: 10,
            removeOnFail: 10,
          },
        );
        this.logger.warn(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] capacidade global ocupada para conta ${marketplaceAccountId} — reagendando em ${delayMs}ms`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
          phase: ONBOARDING_PHASES.ADS_HISTORY,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: "Capacidade global de ads_history ocupada",
          metadata: { delayMs },
        });
        return;
      }

      const syncStartTime = historyRange
        ? new Date(historyRange.dateTo)
        : onboardingState.anchorStartedAt ?? new Date();
      const totalDays = historyRange
        ? Math.max(
            1,
            differenceInCalendarDays(
              syncStartTime,
              new Date(historyRange.dateFrom),
            ) + 1,
          )
        : undefined;
      const result = await this.adsSyncService.backfillHistory(
        account,
        onboardingState,
        syncStartTime,
        totalDays,
      );
      if (!result.completed) {
        await this.adsBackfillQueue.add(
          SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          {
            marketplaceAccountId: account.id,
            marketplace: account.marketplace,
            ...(historyRange ?? {}),
          },
          {
            jobId: `ads-backfill-continue-${account.id}-${Date.now()}`,
            attempts: 1,
            delay: SYNC_CONTINUATION_CONFIG.adsBackfillDelayMs,
            removeOnComplete: 10,
            removeOnFail: 10,
          },
        );
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] Continuação agendada para conta ${marketplaceAccountId} remainingBatches=${result.remainingBatches} remainingCampaigns=${result.remainingCampaigns} delayMs=${SYNC_CONTINUATION_CONFIG.adsBackfillDelayMs}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          eventType: SYNC_EVENT_TYPES.CONTINUATION_SCHEDULED,
          phase: ONBOARDING_PHASES.ADS_HISTORY,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          metadata: buildSyncMetadata({
            delayMs: SYNC_CONTINUATION_CONFIG.adsBackfillDelayMs,
            remainingBatches: result.remainingBatches,
            remainingCampaigns: result.remainingCampaigns,
          }),
        });
        return;
      }
      await this.onboardingStateService.markCompleted(marketplaceAccountId);
      await this.marketplaceAccountService.updateSyncStatus(
        marketplaceAccountId,
        "completed",
        100,
      );
      await this.operationalEventsService.onboardingHistoryCompleted({
        userId: account.userId,
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        sellerName: account.sellerName ?? null,
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
      });
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] Concluído para conta ${marketplaceAccountId}`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "ads_backfill",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: ONBOARDING_PHASES.ADS_HISTORY,
        status:
          result.partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          result.partialFailuresCount > 0
            ? `Backfill de Ads concluído parcialmente; ${result.partialFailuresCount} item(ns) ficaram em fila manual`
            : "Backfill de Ads concluído",
      });
      await this.failureReporter.resolveManualFailureIfPresent(
        job.data.manualFailureId,
        "Backfill de Ads reprocessado manualmente com sucesso",
      );
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        await this.onboardingStateService.checkpoint(marketplaceAccountId, {
          currentPhase: ONBOARDING_PHASES.ADS_HISTORY,
        });
        await this.enqueueAdsContinuation(
          account.id,
          account.marketplace,
          SYNC_QUEUE_BACKOFF_MS.adsBackfill,
          "rate-limit",
          historyRange,
        );
        this.logger.warn(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_ADS}] [rate-limit] job reagendado para conta ${marketplaceAccountId} em ${SYNC_QUEUE_BACKOFF_MS.adsBackfill}ms`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: ONBOARDING_PHASES.ADS_HISTORY,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
          metadata: buildSyncMetadata({
            delayMs: SYNC_QUEUE_BACKOFF_MS.adsBackfill,
          }),
        });
        return;
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_backfill",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
          phase: ONBOARDING_PHASES.ADS_HISTORY,
          error: err,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "ads_backfill",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        phase: ONBOARDING_PHASES.ADS_HISTORY,
        error: err,
      });
      throw err;
    } finally {
      await this.syncCapacityService.release(domainLease);
      await this.syncCapacityService.release(lease);
    }
  }

  private getHistoryRange(
    jobData: MarketplaceAdsBackfillJobData,
  ): AdsHistoryRange | undefined {
    if (!jobData.dateFrom || !jobData.dateTo) {
      return undefined;
    }

    return {
      dateFrom: jobData.dateFrom,
      dateTo: jobData.dateTo,
    };
  }

  private async enqueueAdsContinuation(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    delayMs: number,
    reason: "continue" | "rate-limit",
    historyRange?: AdsHistoryRange,
  ): Promise<void> {
    await this.adsBackfillQueue.add(
      SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
      {
        marketplaceAccountId,
        marketplace,
        ...(historyRange ?? {}),
      },
      {
        jobId: `ads-backfill-${reason}-${marketplaceAccountId}-${Date.now()}`,
        attempts: 1,
        delay: delayMs,
        removeOnComplete: 10,
        removeOnFail: 10,
      },
    );
  }

  private withAccountJitter(
    baseDelayMs: number,
    accountId: string,
    maxJitterMs: number,
  ): number {
    if (maxJitterMs <= 0) return baseDelayMs;
    let hash = 0;
    for (let i = 0; i < accountId.length; i++) {
      hash = (hash * 31 + accountId.charCodeAt(i)) >>> 0;
    }
    return baseDelayMs + (hash % (maxJitterMs + 1));
  }
}
