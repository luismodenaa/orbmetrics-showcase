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
import { SyncDispatchService } from "../sync-dispatch.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { OrdersRefreshJobData } from "../sync-job.types";

abstract class OrdersRefreshProcessorBase extends BaseSyncProcessor<OrdersRefreshJobData> {
  constructor(
    processorName: string,
    private readonly queueName: string,
    private readonly syncDispatchService: SyncDispatchService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(processorName, workerJobExecutionService);
  }

  protected async processOrderJob(job: Job<OrdersRefreshJobData>): Promise<void> {
    const {
      marketplaceAccountId,
      marketplace,
      daysBack = 90,
      mode = "recent",
      dateFilter = "date_closed",
    } = job.data;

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
      source: "orders_refresh",
      queueName: this.queueName,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.RECENT_ORDERS,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
    });

    this.logger.debug(
      `Sincronizando pedidos para conta ${marketplaceAccountId} (${marketplace}) ` +
        `mode=${mode} daysBack=${daysBack} dateFilter=${dateFilter}`,
    );
    try {
      let partialFailuresCount = 0;

      if (job.data.manualRetry?.resourceType === "order") {
        try {
          await this.syncDispatchService.syncSingleOrder(
            marketplaceAccountId,
            marketplace,
            job.data.manualRetry.orderId,
          );
        } catch (err) {
          partialFailuresCount = 1;
          const resolution = classifyMarketplaceFailureFromUnknown(marketplace, err);
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "orders_refresh",
            queueName: this.queueName,
            phase: SYNC_PHASES.RECENT_ORDERS,
            jobId: String(job.id),
            message: "Pedido permaneceu pendente após retry manual",
            failures: [
              {
                resourceType: "order",
                resourceId: job.data.manualRetry.orderId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "order",
                    orderId: job.data.manualRetry.orderId,
                  },
                },
              },
            ],
          });
        }
      } else {
        const result = await this.syncDispatchService.syncRecentOrders(
          marketplaceAccountId,
          marketplace,
          daysBack,
          { mode, dateFilter },
        );
        partialFailuresCount = result.failures.length;
        if (result.failures.length > 0) {
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId: refreshedAccount.userId,
            marketplace,
            source: "orders_refresh",
            queueName: this.queueName,
            phase: SYNC_PHASES.RECENT_ORDERS,
            jobId: String(job.id),
            message: `${result.failures.length} pedido(s) ficaram pendentes no reconcile recente`,
            failures: result.failures.map((failure) => {
              const resolution = classifyMarketplaceFailure(marketplace, {
                statusCode: failure.statusCode ?? null,
                errorMessage: failure.error,
              });
              return {
                resourceType: "order",
                resourceId: failure.externalId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: failure.statusCode ? String(failure.statusCode) : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  marketplaceAccountId,
                  marketplace,
                  manualRetry: {
                    resourceType: "order",
                    orderId: failure.externalId,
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
        source: "orders_refresh",
        queueName: this.queueName,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.RECENT_ORDERS,
        status:
          partialFailuresCount > 0
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          partialFailuresCount > 0
            ? `${partialFailuresCount} pedido(s) ficaram pendentes em fila manual`
            : undefined,
        metadata: { daysBack, mode, dateFilter },
      });
      if (partialFailuresCount === 0) {
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Job de pedidos reprocessado manualmente com sucesso",
        );
      }
    } catch (err) {
      if (err instanceof MarketplaceRateLimitError) {
        this.logger.warn(
          `[orders-refresh] [rate-limit] job será reenfileirado com delay para conta ${marketplaceAccountId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: refreshedAccount.userId,
          marketplace,
          source: "orders_refresh",
          queueName: this.queueName,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.RECENT_ORDERS,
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
          source: "orders_refresh",
          queueName: this.queueName,
          phase: SYNC_PHASES.RECENT_ORDERS,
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
        source: "orders_refresh",
        queueName: this.queueName,
        phase: SYNC_PHASES.RECENT_ORDERS,
        error: err,
      });
      throw err;
    }
  }
}

@Processor(SYNC_QUEUES.ORDERS_RECENT_RECONCILE, {
  concurrency: 3,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class OrdersRecentReconcileProcessor extends OrdersRefreshProcessorBase {
  constructor(
    syncDispatchService: SyncDispatchService,
    tokenHealthService: TokenHealthService,
    accountRepository: MarketplaceAccountRepository,
    syncEventService: SyncEventService,
    failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      OrdersRecentReconcileProcessor.name,
      SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
      syncDispatchService,
      tokenHealthService,
      accountRepository,
      syncEventService,
      failureReporter,
      workerJobExecutionService,
    );
  }

  process(job: Job<OrdersRefreshJobData>): Promise<void> {
    return this.processOrderJob(job);
  }
}

@Processor(SYNC_QUEUES.ORDERS_AUDIT_RECONCILE, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class OrdersAuditReconcileProcessor extends OrdersRefreshProcessorBase {
  constructor(
    syncDispatchService: SyncDispatchService,
    tokenHealthService: TokenHealthService,
    accountRepository: MarketplaceAccountRepository,
    syncEventService: SyncEventService,
    failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      OrdersAuditReconcileProcessor.name,
      SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
      syncDispatchService,
      tokenHealthService,
      accountRepository,
      syncEventService,
      failureReporter,
      workerJobExecutionService,
    );
  }

  process(job: Job<OrdersRefreshJobData>): Promise<void> {
    return this.processOrderJob(job);
  }
}
