import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  MlRateLimitError,
  MarketplaceAccountRepository,
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
  SYNC_QUEUES,
  SyncEventService,
  TokenHealthService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import type { ItemVisitsRefreshJobData } from "../sync-job.types";
import { BaseSyncProcessor } from "./base-sync.processor";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { ItemVisitsSyncService } from "../services/item-visits-sync.service";
import { ItemVisitsQueueService } from "../services/item-visits-queue.service";

@Processor(SYNC_QUEUES.ITEM_VISITS_REFRESH, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class ItemVisitsRefreshProcessor extends BaseSyncProcessor<ItemVisitsRefreshJobData> {
  constructor(
    private readonly itemVisitsSyncService: ItemVisitsSyncService,
    private readonly itemVisitsQueueService: ItemVisitsQueueService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(ItemVisitsRefreshProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<ItemVisitsRefreshJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace } = job.data;
    const refreshedAccount = await this.loadValidAccount(
      marketplaceAccountId,
      this.tokenHealthService,
      this.accountRepository,
    );
    if (!refreshedAccount) {
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId,
      userId: refreshedAccount.userId,
      marketplace,
      source: "item_visits_refresh",
      queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: buildSyncMetadata({
        mode: job.data.mode,
        limit: job.data.limit,
        itemIds: job.data.itemIds?.length ?? 0,
        triggerSource: job.data.triggerSource,
      }),
    });

    try {
      const result = await this.runJob(job);

      const remainingBudget = (job.data.scanRemainingBudget ?? 0) - (result.requestsMade ?? 0);
      if (result.hasMore && job.data.scanRunKey && job.data.scanDayKey && remainingBudget > 0) {
        await this.itemVisitsQueueService.enqueueDiagnosticScan({
          marketplaceAccountId,
          marketplace,
          mode: job.data.mode ?? "closed_day",
          runKey: job.data.scanRunKey,
          dayKey: job.data.scanDayKey,
          batchIndex: (job.data.scanBatchIndex ?? 0) + 1,
          remainingBudget,
          dailyLimit: job.data.scanDailyLimit ?? 0,
        });
      }

      if (result.failures.length > 0) {
        await this.failureReporter.reportUnitPartialFailures({
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "item_visits_refresh",
          queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
          phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
          jobId: String(job.id),
          message: `${result.failures.length} visita(s) de item ficaram pendentes`,
          context: {
            mode: job.data.mode,
            targetDateKey: result.targetDateKey,
            triggerSource: job.data.triggerSource ?? null,
          },
          failures: result.failures.map((failure) => ({
            resourceType: "item_visit",
            resourceId: failure.externalId,
            classification:
              failure.classification ??
              (failure.retryable
                ? OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_PROVIDER
                : OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.PROVIDER_CONTRACT),
            retryable: failure.retryable,
            errorCode: failure.statusCode ? String(failure.statusCode) : null,
            errorMessage: failure.error,
            retryPayload: {
              marketplaceAccountId,
              marketplace,
              mode: failure.mode,
              targetDateKey: failure.targetDateKey,
              triggerSource: "manual_retry",
              manualRetry: {
                resourceType: "item_visit",
                itemId: failure.externalId,
                mode: failure.mode === "closed_day" ? "closed_day" : "today_hot",
                targetDateKey: failure.targetDateKey,
              },
            },
          })),
        });
      }

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "item_visits_refresh",
        queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
        status:
          result.failures.length > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          result.failures.length > 0
            ? `${result.failures.length} visita(s) de item ficaram pendentes em fila manual`
            : undefined,
        metadata: buildSyncMetadata({
          mode: job.data.mode,
          processed: result.processed,
          targetDateKey: result.targetDateKey,
          triggerSource: job.data.triggerSource ?? null,
        }),
      });

      if (result.failures.length === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Job de visitas por item reprocessado manualmente com sucesso",
        );
      }
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "item_visits_refresh",
          queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: error.message,
        });
      }

      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "item_visits_refresh",
          queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
          phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
          error,
        })
      ) {
        return;
      }

      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "item_visits_refresh",
        queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
        phase: SYNC_PHASES.ITEM_VISITS_REFRESH,
        error,
      });
      throw error;
    }
  }

  private async runJob(job: Job<ItemVisitsRefreshJobData>): Promise<{
    processed: number;
    failures: Awaited<ReturnType<ItemVisitsSyncService["syncHotVisitsForItems"]>>["failures"];
    targetDateKey: string;
    hasMore?: boolean;
    requestsMade?: number;
  }> {
    if (job.data.triggerSource === "diagnostics") {
      return this.itemVisitsSyncService.syncDiagnosticPage({
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        mode: job.data.mode ?? "closed_day",
        scanRunKey: job.data.scanRunKey,
        scanDayKey: job.data.scanDayKey,
        remainingBudget: job.data.scanRemainingBudget ?? 0,
        dailyLimit: job.data.scanDailyLimit ?? 0,
      });
    }
    if (job.data.manualRetry?.resourceType === "item_visit") {
      const result =
        job.data.manualRetry.mode === "closed_day"
          ? await this.itemVisitsSyncService.syncClosedDayForItems({
              marketplaceAccountId: job.data.marketplaceAccountId,
              marketplace: job.data.marketplace,
              itemIds: [job.data.manualRetry.itemId],
              targetDateKey: job.data.manualRetry.targetDateKey,
            })
          : await this.itemVisitsSyncService.syncHotVisitsForItems({
              marketplaceAccountId: job.data.marketplaceAccountId,
              marketplace: job.data.marketplace,
              itemIds: [job.data.manualRetry.itemId],
              targetDateKey: job.data.manualRetry.targetDateKey,
            });
      return {
        processed: result.processed,
        failures: result.failures,
        targetDateKey: result.targetDateKey,
      };
    }

    if (job.data.itemIds && job.data.itemIds.length > 0) {
      const syncParams = {
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        itemIds: job.data.itemIds,
        targetDateKey: job.data.targetDateKey,
      };
      const result =
        (job.data.mode ?? "today_hot") === "closed_day"
          ? await this.itemVisitsSyncService.syncClosedDayForItems(syncParams)
          : await this.itemVisitsSyncService.syncHotVisitsForItems(syncParams);
      return {
        processed: result.processed,
        failures: result.failures,
        targetDateKey: result.targetDateKey,
      };
    }

    const result = await this.itemVisitsSyncService.syncCandidateItemVisits({
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: job.data.marketplace,
      mode: job.data.mode ?? "today_hot",
      limit: job.data.limit ?? 50,
      targetDateKey: job.data.targetDateKey,
    });
    return {
      processed: result.processed,
      failures: result.failures,
      targetDateKey: result.targetDateKey,
    };
  }
}
