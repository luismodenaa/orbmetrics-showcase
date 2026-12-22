import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  MarketplaceAccountRepository,
  MlRateLimitError,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { AdsSyncService } from "../services/ads-sync.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { AdsRefreshJobData } from "../sync-job.types";

@Processor(SYNC_QUEUES.ADS_RECONCILE, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class AdsRefreshProcessor extends BaseSyncProcessor<AdsRefreshJobData> {
  constructor(
    private readonly adsSyncService: AdsSyncService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(AdsRefreshProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<AdsRefreshJobData>): Promise<void> {
    const account = await this.accountRepository.findById(
      job.data.marketplaceAccountId,
    );
    if (!account?.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `ads-refresh skipped: inactive account ${job.data.marketplaceAccountId}`,
      );
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: job.data.marketplace,
      source: "ads_refresh",
      queueName: SYNC_QUEUES.ADS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.RECENT_REFRESH,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
    });
    try {
      const result = await this.adsSyncService.refreshRecentSnapshots(
        job.data.marketplaceAccountId,
        job.data.marketplace,
        {
          jobId: String(job.id),
          manualFailureId: job.data.manualFailureId,
          manualRetry: job.data.manualRetry,
        },
      );
      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_refresh",
        queueName: SYNC_QUEUES.ADS_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.RECENT_REFRESH,
        status:
          result.partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          result.partialFailuresCount > 0
            ? `${result.partialFailuresCount} item(ns) de Ads ficaram pendentes em fila manual`
            : undefined,
      });
      if (result.partialFailuresCount === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Anúncio de Ads reprocessado manualmente com sucesso",
        );
      }
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        this.logger.warn(
          `[ads-refresh] [rate-limit] job será reenfileirado com delay para conta ${job.data.marketplaceAccountId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId: job.data.marketplaceAccountId,
          marketplace: job.data.marketplace,
          source: "ads_refresh",
          queueName: SYNC_QUEUES.ADS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.RECENT_REFRESH,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
        });
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_refresh",
          queueName: SYNC_QUEUES.ADS_RECONCILE,
          phase: SYNC_PHASES.RECENT_REFRESH,
          error: err,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_refresh",
        queueName: SYNC_QUEUES.ADS_RECONCILE,
        phase: SYNC_PHASES.RECENT_REFRESH,
        error: err,
      });
      throw err;
    }
  }
}
