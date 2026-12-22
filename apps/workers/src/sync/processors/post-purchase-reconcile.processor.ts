import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  classifyMlFailure,
  classifyMlFailureFromUnknown,
  MarketplaceAccountRepository,
  MlRateLimitError,
  PostPurchaseService,
  SnapshotService,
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
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import type { PostPurchaseReconcileJobData } from "../sync-job.types";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.POST_PURCHASE_RECONCILE, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class PostPurchaseReconcileProcessor extends BaseSyncProcessor<PostPurchaseReconcileJobData> {
  constructor(
    private readonly postPurchaseService: PostPurchaseService,
    private readonly snapshotService: SnapshotService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(PostPurchaseReconcileProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<PostPurchaseReconcileJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace, daysBack = 2 } = job.data;
    const account = await this.loadValidAccount(
      marketplaceAccountId,
      this.tokenHealthService,
      this.accountRepository,
    );
    if (!account) return;

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId,
      userId: account.userId,
      marketplace,
      source: "post_purchase_reconcile",
      queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: { daysBack },
    });

    try {
      let partialFailuresCount = 0;
      let snapshotsRebuilt = false;
      let metadata: Record<string, unknown> = { daysBack };

      if (job.data.manualRetry?.resourceType === "post_purchase_claim") {
        try {
          const result = await this.postPurchaseService.syncClaim(
            marketplaceAccountId,
            job.data.manualRetry.claimId,
          );
          await this.snapshotService.buildSnapshotsForAccount(marketplaceAccountId);
          snapshotsRebuilt = true;
          metadata = {
            ...metadata,
            manualRetry: true,
            claimId: result.claimId,
            returnedOrders: result.returnedOrderExternalIds.length,
            snapshotsRebuilt,
          };
        } catch (err: unknown) {
          if (err instanceof MlRateLimitError) throw err;
          partialFailuresCount = 1;
          const resolution = classifyMlFailureFromUnknown(err);
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: account.userId,
            marketplace,
            source: "post_purchase_reconcile",
            queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
            phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
            jobId: String(job.id),
            message: "Claim pós-venda permaneceu pendente após retry manual",
            failures: [
              {
                resourceType: "post_purchase_claim",
                resourceId: job.data.manualRetry.claimId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "post_purchase_claim",
                    claimId: job.data.manualRetry.claimId,
                  },
                },
              },
            ],
          });
        }
      } else {
        const result = await this.postPurchaseService.reconcileUpdatedClaims(
          marketplaceAccountId,
          { daysBack },
        );
        partialFailuresCount = result.failures.length;

        // A previous attempt may have committed returns but failed during snapshots.
        // The retry may now see no claims because its search window moved or the
        // provider omitted the claim, so every completed reconcile requests a rebuild.
        await this.snapshotService.buildSnapshotsForAccount(marketplaceAccountId);
        snapshotsRebuilt = true;

        metadata = {
          ...metadata,
          windowFrom: result.windowFrom.toISOString(),
          windowTo: result.windowTo.toISOString(),
          pagesFetched: result.pagesFetched,
          claimsSeen: result.claimsSeen,
          claimsSkippedUnchanged: result.claimsSkippedUnchanged,
          claimsSynced: result.claimsSynced,
          claimsWithoutReturn: result.claimsWithoutReturn,
          returnsFetched: result.returnsFetched,
          returnedOrders: result.returnedOrderExternalIds.length,
          snapshotsRebuilt,
        };

        if (result.failures.length > 0) {
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: account.userId,
            marketplace,
            source: "post_purchase_reconcile",
            queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
            phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
            jobId: String(job.id),
            message: `${result.failures.length} claim(s) pós-venda ficaram pendentes no reconcile`,
            context: {
              windowFrom: result.windowFrom.toISOString(),
              windowTo: result.windowTo.toISOString(),
            },
            failures: result.failures.map((failure) => {
              const resolution = classifyMlFailure({
                statusCode: failure.statusCode ?? null,
                errorMessage: failure.error,
              });
              return {
                resourceType: "post_purchase_claim",
                resourceId: failure.claimId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: failure.statusCode ? String(failure.statusCode) : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "post_purchase_claim",
                    claimId: failure.claimId,
                  },
                },
              };
            }),
          });
        }
      }

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "post_purchase_reconcile",
        queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
        status:
          partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          partialFailuresCount > 0
            ? `${partialFailuresCount} claim(s) pós-venda ficaram pendentes em fila manual`
            : undefined,
        metadata: buildSyncMetadata(metadata),
      });

      if (partialFailuresCount === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Job de pós-venda reprocessado manualmente com sucesso",
        );
      }
    } catch (err: unknown) {
      if (err instanceof MlRateLimitError) {
        this.logger.warn(
          `[post-purchase-reconcile] [rate-limit] job será reenfileirado com delay para conta ${marketplaceAccountId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "post_purchase_reconcile",
          queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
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
          userId: account.userId,
          marketplace,
          source: "post_purchase_reconcile",
          queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
          phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
          error: err,
        })
      ) {
        return;
      }

      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "post_purchase_reconcile",
        queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        phase: SYNC_PHASES.POST_PURCHASE_RECONCILE,
        error: err,
      });
      throw err;
    }
  }
}
