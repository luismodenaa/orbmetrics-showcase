import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  MarketplaceAccountRepository,
  MlRateLimitError,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { AdsLiveCostSyncService } from "../services/ads-live-cost-sync.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { AdsLiveCostRefreshJobData } from "../sync-job.types";

@Processor(SYNC_QUEUES.ADS_LIVE_COST_REFRESH, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class AdsLiveCostRefreshProcessor extends BaseSyncProcessor<AdsLiveCostRefreshJobData> {
  constructor(
    private readonly adsLiveCostSyncService: AdsLiveCostSyncService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(AdsLiveCostRefreshProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<AdsLiveCostRefreshJobData>): Promise<void> {
    const account = await this.accountRepository.findById(
      job.data.marketplaceAccountId,
    );
    if (!account?.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `ads-live-cost skipped: inactive account ${job.data.marketplaceAccountId}`,
      );
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: job.data.marketplace,
      source: "ads_live_cost",
      queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.LIVE_COST_REFRESH,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
    });

    try {
      await this.adsLiveCostSyncService.refreshCurrentCost(
        job.data.marketplaceAccountId,
        job.data.marketplace,
      );

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_live_cost",
        queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.LIVE_COST_REFRESH,
        status: SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
      });
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId: job.data.marketplaceAccountId,
          marketplace: job.data.marketplace,
          source: "ads_live_cost",
          queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.LIVE_COST_REFRESH,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
        });
        throw err;
      }

      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_live_cost",
          queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
          phase: SYNC_PHASES.LIVE_COST_REFRESH,
          error: err,
        })
      ) {
        return;
      }

      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_live_cost",
        queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
        phase: SYNC_PHASES.LIVE_COST_REFRESH,
        error: err,
      });
      throw err;
    }
  }
}
