import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  MarketplaceRateLimitError,
  MarketplaceAccountRepository,
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
  ShopeeOrderEventualConsistencyError,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { SyncDispatchService } from "../sync-dispatch.service";
import { SYNC_EVENT_STATUSES, SYNC_EVENT_TYPES } from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { MarketplaceWebhookJobData } from "../sync-job.types";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";

/**
 * Processa jobs disparados por webhooks.
 * Concorrência: no máximo 5 jobs simultâneos, inclusive via runtime config.
 */
@Processor(SYNC_QUEUES.WEBHOOK_INGEST, {
  concurrency: 5,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class MarketplaceWebhookProcessor extends BaseSyncProcessor<MarketplaceWebhookJobData> {
  constructor(
    private readonly syncDispatchService: SyncDispatchService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly accountRepository: MarketplaceAccountRepository,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(MarketplaceWebhookProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<MarketplaceWebhookJobData>): Promise<void> {
    const queueName = job.queueName || SYNC_QUEUES.WEBHOOK_INGEST;
    const { marketplace, externalUserId, topic, resource, providerDeliveryId } =
      job.data;
    let marketplaceAccountId: string | null = null;
    let userId: string | null = null;

    this.logger.debug(
      `Processando job: marketplace=${marketplace} topic=${topic} resource=${resource}`,
    );
    try {
      const accounts = await this.accountRepository.findAllByExternalId(
        externalUserId,
        marketplace,
      );
      const activeAccounts = accounts.filter(
        (account) => account.isActive && !account.actionRequiredReason,
      );
      if (activeAccounts.length === 0) {
        this.logger.debug(
          `Webhook ignorado: nenhuma conta ativa para externalUser=${externalUserId}`,
        );
        return;
      }
      if (activeAccounts.length === 1) {
        marketplaceAccountId = activeAccounts[0].id;
        userId = activeAccounts[0].userId;
      }

      await this.recordEvent(this.syncEventService, {
        marketplace,
        marketplaceAccountId,
        userId,
        source: "webhook",
        queueName,
        eventType: SYNC_EVENT_TYPES.JOB_STARTED,
        phase: topic,
        status: SYNC_EVENT_STATUSES.RUNNING,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        metadata: { externalUserId, resource },
      });

      await this.syncDispatchService.syncResourceByExternalUser(
        externalUserId,
        marketplace,
        topic,
        resource,
        { providerDeliveryId, queueName },
      );
      await this.recordEvent(this.syncEventService, {
        marketplace,
        marketplaceAccountId,
        userId,
        source: "webhook",
        queueName,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: topic,
        status: SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        metadata: { externalUserId, resource },
      });
      await this.failureReporter.resolveManualFailureIfPresent(
        job.data.manualFailureId,
        "Webhook reprocessado manualmente com sucesso",
      );
    } catch (err) {
      if (err instanceof ShopeeOrderEventualConsistencyError) {
        const configuredAttempts =
          typeof job.opts.attempts === "number" && job.opts.attempts > 0
            ? job.opts.attempts
            : 1;
        if (
          marketplaceAccountId &&
          job.attemptsMade + 1 >= configuredAttempts
        ) {
          const orderId = this.extractOrderId(resource) ?? String(job.id);
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId,
            userId,
            marketplace,
            source: "webhook",
            queueName,
            phase: topic,
            jobId: String(job.id),
            message: "Pedido Shopee indisponível após o retry final do webhook",
            failures: [
              {
                resourceType: "order",
                resourceId: orderId,
                classification:
                  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_PROVIDER,
                retryable: true,
                errorCode: err.code,
                errorMessage: err.message,
                retryPayload: job.data as unknown as Record<string, unknown>,
              },
            ],
          });
        }
        throw err;
      }
      if (err instanceof MarketplaceRateLimitError) {
        this.logger.warn(
          `[marketplace-webhook] [rate-limit] job será reenfileirado com delay para externalUser=${externalUserId}`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplace,
          marketplaceAccountId,
          userId,
          source: "webhook",
          queueName,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: topic,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
          metadata: { externalUserId, resource },
        });
        throw err;
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId,
          marketplace,
          source: "webhook",
          queueName,
          phase: topic,
          error: err,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId,
        marketplace,
        source: "webhook",
        queueName,
        phase: topic,
        error: err,
      });
      throw err;
    }
  }

  private extractOrderId(resource: string | null | undefined): string | null {
    return resource?.match(/\/orders?\/([^/?#]+)/i)?.[1] ?? null;
  }
}

@Processor(SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class MercadoLivreWebhookProcessor extends MarketplaceWebhookProcessor {
  constructor(
    syncDispatchService: SyncDispatchService,
    syncEventService: SyncEventService,
    failureReporter: OperationalFailureReporterService,
    accountRepository: MarketplaceAccountRepository,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      syncDispatchService,
      syncEventService,
      failureReporter,
      accountRepository,
      workerJobExecutionService,
    );
  }
}

@Processor(SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class ShopeeWebhookProcessor extends MarketplaceWebhookProcessor {
  constructor(
    syncDispatchService: SyncDispatchService,
    syncEventService: SyncEventService,
    failureReporter: OperationalFailureReporterService,
    accountRepository: MarketplaceAccountRepository,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      syncDispatchService,
      syncEventService,
      failureReporter,
      accountRepository,
      workerJobExecutionService,
    );
  }
}

@Processor(SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class PromotionsWebhookProcessor extends MarketplaceWebhookProcessor {
  constructor(
    syncDispatchService: SyncDispatchService,
    syncEventService: SyncEventService,
    failureReporter: OperationalFailureReporterService,
    accountRepository: MarketplaceAccountRepository,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(
      syncDispatchService,
      syncEventService,
      failureReporter,
      accountRepository,
      workerJobExecutionService,
    );
  }
}
