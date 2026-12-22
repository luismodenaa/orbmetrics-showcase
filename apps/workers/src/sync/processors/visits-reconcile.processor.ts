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
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import type { VisitsReconcileJobData } from "../sync-job.types";
import { BaseSyncProcessor } from "./base-sync.processor";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { ItemVisitsSyncService } from "../services/item-visits-sync.service";

@Processor(SYNC_QUEUES.VISITS_RECONCILE, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class VisitsReconcileProcessor extends BaseSyncProcessor<VisitsReconcileJobData> {
  constructor(
    private readonly itemVisitsSyncService: ItemVisitsSyncService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(VisitsReconcileProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<VisitsReconcileJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace } = job.data;
    const mode = job.data.mode ?? "closed_day";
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
      source: "visits_reconcile",
      queueName: SYNC_QUEUES.VISITS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.VISITS_RECONCILE,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: buildSyncMetadata({
        mode,
        targetDateKey: job.data.targetDateKey ?? null,
        dateFromKey: job.data.dateFromKey ?? null,
        dateToKey: job.data.dateToKey ?? null,
        daysBack: job.data.daysBack ?? null,
        includeToday: job.data.includeToday ?? null,
        triggerSource: job.data.triggerSource ?? null,
      }),
    });

    try {
      const result =
        mode === "range"
          ? await this.itemVisitsSyncService.syncAccountVisitsRange({
              marketplaceAccountId,
              marketplace,
              dateFromKey: this.requireDateKey(job.data.dateFromKey, "dateFromKey"),
              dateToKey: this.requireDateKey(job.data.dateToKey, "dateToKey"),
            })
          : mode === "recent_days"
            ? await this.itemVisitsSyncService.syncRecentAccountVisits({
                marketplaceAccountId,
                marketplace,
                daysBack: Math.max(1, job.data.daysBack ?? 1),
                includeToday: job.data.includeToday ?? false,
              })
            : await this.itemVisitsSyncService.syncAccountVisits({
                marketplaceAccountId,
                marketplace,
                mode: mode === "today" ? "account_today" : "account_closed_day",
                targetDateKey: job.data.targetDateKey,
              });

      if (result.failures.length > 0) {
        await this.failureReporter.reportUnitPartialFailures({
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "visits_reconcile",
          queueName: SYNC_QUEUES.VISITS_RECONCILE,
          phase: SYNC_PHASES.VISITS_RECONCILE,
          jobId: String(job.id),
          message: `${result.failures.length} reconcile(s) de visitas ficaram pendentes`,
          context: {
            mode,
            targetDateKey: result.targetDateKey,
          },
          failures: result.failures.map((failure) => ({
            resourceType: "account_visit",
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
              mode,
              targetDateKey: failure.targetDateKey,
              dateFromKey: job.data.dateFromKey,
              dateToKey: job.data.dateToKey,
              daysBack: job.data.daysBack,
              includeToday: job.data.includeToday,
            },
          })),
        });
      }

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: refreshedAccount.userId,
        marketplace,
        source: "visits_reconcile",
        queueName: SYNC_QUEUES.VISITS_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.VISITS_RECONCILE,
        status:
          result.failures.length > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          result.failures.length > 0
            ? `${result.failures.length} reconcile(s) de visitas ficaram pendentes`
            : undefined,
        metadata: buildSyncMetadata({
          mode,
          processed: result.processed,
          targetDateKey: result.targetDateKey,
          dateFromKey: "dateFromKey" in result ? result.dateFromKey : null,
          dateToKey: "dateToKey" in result ? result.dateToKey : null,
          daysBack: job.data.daysBack ?? null,
          includeToday: job.data.includeToday ?? null,
          triggerSource: job.data.triggerSource ?? null,
        }),
      });

      if (result.failures.length === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Reconcile agregado de visitas reprocessado com sucesso",
        );
      }
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "visits_reconcile",
          queueName: SYNC_QUEUES.VISITS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.VISITS_RECONCILE,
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
          source: "visits_reconcile",
          queueName: SYNC_QUEUES.VISITS_RECONCILE,
          phase: SYNC_PHASES.VISITS_RECONCILE,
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
        source: "visits_reconcile",
        queueName: SYNC_QUEUES.VISITS_RECONCILE,
        phase: SYNC_PHASES.VISITS_RECONCILE,
        error,
      });
      throw error;
    }
  }

  private requireDateKey(value: string | undefined, field: string): string {
    const parsed = value ? new Date(value + "T00:00:00.000Z") : null;
    if (
      !value ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !parsed ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    ) {
      throw new Error(`${field} inválido para reconcile de visitas`);
    }
    return value;
  }
}
