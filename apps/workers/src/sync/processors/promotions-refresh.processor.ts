import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  classifyMlFailure,
  MarketplaceAccountRepository,
  MlRateLimitError,
  PromotionsService,
  SYNC_QUEUES,
  SyncEventService,
  TokenHealthService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { PromotionsRefreshJobData } from "../sync-job.types";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";

@Processor(SYNC_QUEUES.PROMOTIONS_RECONCILE, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class PromotionsRefreshProcessor extends BaseSyncProcessor<PromotionsRefreshJobData> {
  constructor(
    private readonly promotionsService: PromotionsService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(PromotionsRefreshProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<PromotionsRefreshJobData>): Promise<void> {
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
      source: "promotions_refresh",
      queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.RECENT_PROMOTIONS,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
    });

    try {
      let partialFailuresCount = 0;
      let syncedPromotionIds: string[] = [];
      if (job.data.manualRetry?.resourceType === "promotion") {
        const result = await this.promotionsService.syncSinglePromotionDetailed(
          marketplaceAccountId,
          job.data.manualRetry.promotionId,
          job.data.manualRetry.promotionType ?? undefined,
        );
        if (result.failure) {
          partialFailuresCount = 1;
          const resolution = classifyMlFailure({
            statusCode: result.failure.statusCode ?? null,
            errorMessage: result.failure.error,
          });
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "promotions_refresh",
            queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
            phase: SYNC_PHASES.RECENT_PROMOTIONS,
            jobId: String(job.id),
            message: "Promoção permaneceu pendente após retry manual",
            failures: [
              {
                resourceType: "promotion",
                resourceId: result.failure.promotionId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: result.failure.statusCode
                  ? String(result.failure.statusCode)
                  : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "promotion",
                    promotionId: result.failure.promotionId,
                    promotionType: result.failure.promotionType ?? null,
                  },
                },
              },
            ],
          });
        } else if (result.promotion) {
          syncedPromotionIds = [job.data.manualRetry.promotionId];
        }
      } else {
        const result = await this.promotionsService.reconcileFromML(marketplaceAccountId);
        partialFailuresCount = result.failures.length;
        syncedPromotionIds = result.syncedPromotionIds;
        if (result.failures.length > 0) {
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "promotions_refresh",
            queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
            phase: SYNC_PHASES.RECENT_PROMOTIONS,
            jobId: String(job.id),
            message: `${result.failures.length} promoção(ões) ficaram pendentes no reconcile`,
            failures: result.failures.map((failure) => {
              const resolution = classifyMlFailure({
                statusCode: failure.statusCode ?? null,
                errorMessage: failure.error,
              });
              return {
                resourceType: "promotion",
                resourceId: failure.promotionId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: failure.statusCode ? String(failure.statusCode) : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "promotion",
                    promotionId: failure.promotionId,
                    promotionType: failure.promotionType ?? null,
                  },
                },
              };
            }),
          });
        }
      }
      await this.failureReporter.resolveUnitFailures({
        marketplaceAccountId,
        queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        phase: SYNC_PHASES.RECENT_PROMOTIONS,
        resourceType: "promotion",
        resourceIds: syncedPromotionIds,
        note: "Promoção sincronizada com sucesso em reconcile posterior",
      });
      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "promotions_refresh",
        queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.RECENT_PROMOTIONS,
        status:
          partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          partialFailuresCount > 0
            ? `${partialFailuresCount} promoção(ões) ficaram pendentes em fila manual`
            : undefined,
      });
      if (partialFailuresCount === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Job de promoções reprocessado manualmente com sucesso",
        );
      }
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        this.logger.warn(
          `[promotions-refresh] [rate-limit] job será reenfileirado com delay para conta ${marketplaceAccountId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "promotions_refresh",
          queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.RECENT_PROMOTIONS,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
        });
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "promotions_refresh",
          queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
          phase: SYNC_PHASES.RECENT_PROMOTIONS,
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
        source: "promotions_refresh",
        queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        phase: SYNC_PHASES.RECENT_PROMOTIONS,
        error: err,
      });
      throw err;
    }
  }
}
