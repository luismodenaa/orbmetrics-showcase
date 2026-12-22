import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  classifyMarketplaceFailure,
  classifyMarketplaceFailureFromUnknown,
  MarketplaceRateLimitError,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { MarketplaceAccountRepository, TokenHealthService } from "@orbmetrics/core";
import { ItemsSyncService } from "../services/items-sync.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { ItemsRefreshJobData } from "../sync-job.types";

/**
 * Processa jobs de sincronização de anúncios.
 * Concorrência: 3 workers — a API de items é mais pesada por request (lotes de 20).
 */
@Processor(SYNC_QUEUES.ITEMS_RECONCILE, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class ItemsRefreshProcessor extends BaseSyncProcessor<ItemsRefreshJobData> {
  constructor(
    private readonly itemsSyncService: ItemsSyncService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(ItemsRefreshProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<ItemsRefreshJobData>): Promise<void> {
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
      source: "items_refresh",
      queueName: SYNC_QUEUES.ITEMS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.RECENT_ITEMS,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
    });

    this.logger.debug(
      `Sincronizando anúncios para conta ${marketplaceAccountId} (${marketplace})`,
    );
    try {
      let partialFailuresCount = 0;
      if (job.data.manualRetry?.resourceType === "item") {
        try {
          await this.itemsSyncService.syncSingleItem(
            marketplaceAccountId,
            marketplace,
            job.data.manualRetry.itemId,
            "items_refresh",
          );
        } catch (err) {
          partialFailuresCount = 1;
          const resolution = classifyMarketplaceFailureFromUnknown(marketplace, err);
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "items_refresh",
            queueName: SYNC_QUEUES.ITEMS_RECONCILE,
            phase: SYNC_PHASES.RECENT_ITEMS,
            jobId: String(job.id),
            message: "Item permaneceu pendente após retry manual",
            failures: [
              {
                resourceType: "item",
                resourceId: job.data.manualRetry.itemId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "item",
                    itemId: job.data.manualRetry.itemId,
                  },
                },
              },
            ],
          });
        }
      } else {
        const result = await this.itemsSyncService.syncItemsIncremental(
          marketplaceAccountId,
          marketplace,
        );
        partialFailuresCount = result.failures.length;
        if (result.failures.length > 0) {
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "items_refresh",
            queueName: SYNC_QUEUES.ITEMS_RECONCILE,
            phase: SYNC_PHASES.RECENT_ITEMS,
            jobId: String(job.id),
            message: `${result.failures.length} item(ns) ficaram pendentes no reconcile incremental`,
            failures: result.failures.map((failure) => {
              const resolution = classifyMarketplaceFailure(marketplace, {
                statusCode: failure.statusCode ?? null,
                errorMessage: failure.error,
              });
              return {
                resourceType: "item",
                resourceId: failure.externalId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: failure.statusCode ? String(failure.statusCode) : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "item",
                    itemId: failure.externalId,
                  },
                },
              };
            }),
          });
        }
      }
      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "items_refresh",
        queueName: SYNC_QUEUES.ITEMS_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.RECENT_ITEMS,
        status:
          partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          partialFailuresCount > 0
            ? `${partialFailuresCount} item(ns) ficaram pendentes em fila manual`
            : undefined,
      });
      if (partialFailuresCount === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Item reprocessado manualmente com sucesso",
        );
      }
    } catch (err) {
      if (err instanceof MarketplaceRateLimitError) {
        this.logger.warn(
          `[items-refresh] [rate-limit] job será reenfileirado com delay para conta ${marketplaceAccountId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "items_refresh",
          queueName: SYNC_QUEUES.ITEMS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.RECENT_ITEMS,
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
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "items_refresh",
          queueName: SYNC_QUEUES.ITEMS_RECONCILE,
          phase: SYNC_PHASES.RECENT_ITEMS,
          error: err,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "items_refresh",
        queueName: SYNC_QUEUES.ITEMS_RECONCILE,
        phase: SYNC_PHASES.RECENT_ITEMS,
        error: err,
      });
      throw err;
    }
  }
}
