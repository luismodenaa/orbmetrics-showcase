import { Processor } from "@nestjs/bullmq";
import { Marketplace } from "@prisma/client";
import { Job } from "bullmq";
import {
  MarketplaceRateLimitError,
  ShopeeAdsApiError,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "../processors/base-sync.processor";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../sync-observability";
import { SHOPEE_ADS_QUEUE_OPTIONS } from "./shopee-ads.config";
import { ShopeeAdsQueueService } from "./shopee-ads-queue.service";
import { ShopeeAdsSyncService } from "./shopee-ads-sync.service";
import {
  SHOPEE_ADS_QUEUES,
  ShopeeAdsJobData,
  ShopeeAdsQueueName,
} from "./shopee-ads.types";

abstract class ShopeeAdsProcessorBase extends BaseSyncProcessor<ShopeeAdsJobData> {
  protected constructor(
    context: string,
    private readonly queueName: ShopeeAdsQueueName,
    private readonly syncService: ShopeeAdsSyncService,
    private readonly queueService: ShopeeAdsQueueService,
    private readonly syncEventService: SyncEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(context, workerJobExecutionService);
  }

  async process(job: Job<ShopeeAdsJobData>): Promise<void> {
    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: Marketplace.SHOPEE,
      source: this.queueName,
      queueName: this.queueName,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: job.data.stage,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: buildSyncMetadata({
        dateFromKey: job.data.dateFromKey,
        dateToKey: job.data.dateToKey,
        cursor: job.data.cursor,
        runId: job.data.runId,
      }),
    }).catch(() => undefined);

    try {
      const result = await this.syncService.execute(this.queueName, job.data);
      if (result.nextStage) {
        await this.queueService.enqueue(this.queueName, {
          marketplaceAccountId: job.data.marketplaceAccountId,
          dateFromKey: job.data.dateFromKey,
          dateToKey: job.data.dateToKey,
          stage: result.nextStage,
          cursor: result.nextCursor,
          sourceDateKey: result.sourceDateKey,
          runIds: result.runIds,
          workflowId: job.data.workflowId,
          runId: result.runId,
        });
      }
      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: Marketplace.SHOPEE,
        source: this.queueName,
        queueName: this.queueName,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: job.data.stage,
        status: result.nextStage
          ? SYNC_EVENT_STATUSES.PARTIAL
          : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        metadata: buildSyncMetadata({
          dateFromKey: job.data.dateFromKey,
          dateToKey: job.data.dateToKey,
          rows: result.rows,
          nextStage: result.nextStage,
          nextCursor: result.nextCursor,
          sourceDateKey: result.sourceDateKey,
          runId: result.runId,
          runIds: result.runIds,
          liveCostOutcome: result.liveCostOutcome,
          liveCostCapturedAt: result.liveCostCapturedAt,
        }),
      }).catch(() => undefined);
    } catch (error) {
      const terminalProviderError =
        error instanceof ShopeeAdsApiError && !error.retryable;
      const configuredAttempts =
        typeof job.opts.attempts === "number" && job.opts.attempts > 0
          ? job.opts.attempts
          : 1;
      const finalAttempt = job.attemptsMade + 1 >= configuredAttempts;
      if (terminalProviderError || finalAttempt) {
        await this.syncService.recordTerminalFailure(job.data, error);
      } else {
        await this.syncService.recordRetryingFailure(job.data, error);
      }
      if (terminalProviderError) {
        // Mantém a instância original para observabilidade, mas impede que um
        // 4xx determinístico consuma todas as tentativas do BullMQ.
        job.discard();
      }
      if (error instanceof MarketplaceRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId: job.data.marketplaceAccountId,
          marketplace: Marketplace.SHOPEE,
          source: this.queueName,
          queueName: this.queueName,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: job.data.stage,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: error.message,
          metadata: buildSyncMetadata({
            dateFromKey: job.data.dateFromKey,
            dateToKey: job.data.dateToKey,
            cursor: job.data.cursor,
            runId: job.data.runId,
          }),
        }).catch(() => undefined);
      }
      throw error;
    }
  }
}

@Processor(SHOPEE_ADS_QUEUES.RECONCILE, {
  concurrency: 1,
  lockDuration: SHOPEE_ADS_QUEUE_OPTIONS.lockDurationMs,
})
export class ShopeeAdsReconcileProcessor extends ShopeeAdsProcessorBase {
  constructor(
    syncService: ShopeeAdsSyncService,
    queueService: ShopeeAdsQueueService,
    syncEventService: SyncEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      ShopeeAdsReconcileProcessor.name,
      SHOPEE_ADS_QUEUES.RECONCILE,
      syncService,
      queueService,
      syncEventService,
      workerJobExecutionService,
    );
  }
}

@Processor(SHOPEE_ADS_QUEUES.AUDIT, {
  concurrency: 1,
  lockDuration: SHOPEE_ADS_QUEUE_OPTIONS.lockDurationMs,
})
export class ShopeeAdsAuditProcessor extends ShopeeAdsProcessorBase {
  constructor(
    syncService: ShopeeAdsSyncService,
    queueService: ShopeeAdsQueueService,
    syncEventService: SyncEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      ShopeeAdsAuditProcessor.name,
      SHOPEE_ADS_QUEUES.AUDIT,
      syncService,
      queueService,
      syncEventService,
      workerJobExecutionService,
    );
  }
}

@Processor(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH, {
  concurrency: 1,
  lockDuration: SHOPEE_ADS_QUEUE_OPTIONS.lockDurationMs,
})
export class ShopeeAdsLiveCostRefreshProcessor extends ShopeeAdsProcessorBase {
  constructor(
    syncService: ShopeeAdsSyncService,
    queueService: ShopeeAdsQueueService,
    syncEventService: SyncEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      ShopeeAdsLiveCostRefreshProcessor.name,
      SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH,
      syncService,
      queueService,
      syncEventService,
      workerJobExecutionService,
    );
  }
}

@Processor(SHOPEE_ADS_QUEUES.BACKFILL, {
  concurrency: 1,
  lockDuration: SHOPEE_ADS_QUEUE_OPTIONS.lockDurationMs,
})
export class ShopeeAdsBackfillProcessor extends ShopeeAdsProcessorBase {
  constructor(
    syncService: ShopeeAdsSyncService,
    queueService: ShopeeAdsQueueService,
    syncEventService: SyncEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      ShopeeAdsBackfillProcessor.name,
      SHOPEE_ADS_QUEUES.BACKFILL,
      syncService,
      queueService,
      syncEventService,
      workerJobExecutionService,
    );
  }
}
