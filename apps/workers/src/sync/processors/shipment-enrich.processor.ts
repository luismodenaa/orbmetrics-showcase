import { Processor } from "@nestjs/bullmq";
import { InjectQueue } from "@nestjs/bullmq";
import { Job, Queue } from "bullmq";
import { Marketplace } from "@prisma/client";
import {
  IntegrationsService,
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  OperationalEventsService,
  OrderRepository,
  MlRateLimitError,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { SyncCapacityService } from "../services/sync-capacity.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { OnboardingAdsHandoff } from "../services/onboarding-handoffs/ads.handoff";
import { ShippingCostEnrichmentService } from "../services/shipping-cost-enrichment.service";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SYNC_CAPACITY_DELAY_MS,
  SYNC_CONTINUATION_CONFIG,
  SYNC_QUEUE_BACKOFF_MS,
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import type { ShipmentEnrichJobData } from "../sync-job.types";
import { BaseSyncProcessor } from "./base-sync.processor";

/**
 * Enriquece progressivamente o custo real de frete do vendedor (senders[0].cost)
 * para pedidos históricos que não foram enriquecidos durante o onboarding.
 *
 * Processa um lote configurável por execução e re-enfileira automaticamente
 * enquanto houver orders pendentes, usando passesRemaining como safety counter.
 */
@Processor(SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS, {
  concurrency: 4,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class ShipmentEnrichProcessor extends BaseSyncProcessor<ShipmentEnrichJobData> {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly orderRepository: OrderRepository,
    private readonly syncCapacityService: SyncCapacityService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly operationalEventsService: OperationalEventsService,
    private readonly adsHandoff: OnboardingAdsHandoff,
    private readonly shippingCostEnrichmentService: ShippingCostEnrichmentService,
    workerJobExecutionService: WorkerJobExecutionService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
    private readonly enrichQueue: Queue,
  ) {
    super(ShipmentEnrichProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<ShipmentEnrichJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace, passesRemaining } = job.data;
    const historyRange =
      job.data.dateFrom && job.data.dateTo
        ? { dateFrom: job.data.dateFrom, dateTo: job.data.dateTo }
        : undefined;

    if (marketplace !== "MERCADO_LIVRE") return;

    const account = await this.marketplaceAccountService.findById(
      marketplaceAccountId,
    );
    if (!account?.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] Conta ${marketplaceAccountId} inativa; job ignorado`,
      );
      return;
    }

    await this.syncEventService.recordSafe({
      marketplaceAccountId,
      marketplace,
      source: "shipments",
      queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.SHIPMENTS_HISTORY,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      message: "Enriquecimento de frete iniciado",
    });

    const lease = await this.syncCapacityService.acquireHistoricalLease(
      marketplaceAccountId,
      SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
    );
    if (!lease) {
      await this.enrichQueue.add(
        SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        {
          marketplaceAccountId,
          marketplace,
          passesRemaining,
          ...(historyRange ?? {}),
        },
        {
          jobId: `shipments-enrich-capacity-${marketplaceAccountId}-${Date.now()}`,
          attempts: 3,
          backoff: { type: "exponential", delay: 60_000 },
          removeOnComplete: 10,
          removeOnFail: false,
          delay: SYNC_CAPACITY_DELAY_MS.shipmentsEnrich,
        },
      );
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] capacidade ocupada para conta ${marketplaceAccountId} — reagendando em ${SYNC_CAPACITY_DELAY_MS.shipmentsEnrich}ms`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId,
        marketplace,
        source: "shipments",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
        phase: SYNC_PHASES.SHIPMENTS_HISTORY,
        status: SYNC_EVENT_STATUSES.REQUEUED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: "Capacidade histórica ocupada para a conta",
        metadata: { delayMs: SYNC_CAPACITY_DELAY_MS.shipmentsEnrich },
      });
      return;
    }

    try {
      await this.onboardingStateService.checkpoint(marketplaceAccountId, {
        currentPhase: ONBOARDING_PHASES.SHIPMENTS_HISTORY,
      });

      const remainingOrders = await this.orderRepository.countUnenrichedOrders(
        marketplaceAccountId,
        marketplace,
      );
      const orders = await this.orderRepository.findUnenrichedOrders(
        marketplaceAccountId,
        marketplace,
        SYNC_CONTINUATION_CONFIG.shipmentsBatchSize,
      );

      if (orders.length === 0) {
        const completionMessage = await this.finishShipmentsHistory(
          marketplaceAccountId,
          historyRange,
        );
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] ${completionMessage} para conta ${marketplaceAccountId}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId,
          marketplace,
          source: "shipments",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
          eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
          phase: SYNC_PHASES.SHIPMENTS_HISTORY,
          status: SYNC_EVENT_STATUSES.COMPLETED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: completionMessage,
        });
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Enriquecimento de frete reprocessado manualmente com sucesso",
        );
        return;
      }

      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] Processando ${orders.length} orders para conta ${marketplaceAccountId} ` +
          `(faltando ${remainingOrders} orders de shipment, passes restantes: ${passesRemaining})`,
      );

      const integration = this.integrationsService.resolve(marketplace);
      const token = await integration.getValidToken(marketplaceAccountId);
      const enrichmentResult =
        await this.shippingCostEnrichmentService.enrichShippingCosts(
          marketplace,
          marketplaceAccountId,
          token,
          orders.map((order) => ({
            externalId: order.externalId,
            marketplace,
            shippingId: order.shippingId,
          })),
        );

      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] Lote concluído para conta ${marketplaceAccountId}: ` +
          `${enrichmentResult.positiveCostOrders} orders com frete alocado, ` +
          `${enrichmentResult.zeroCostOrders} com custo zero (frete grátis ou sem custo), ` +
          `${enrichmentResult.processedShipments} shipments processados`,
      );

      const remainingAfterBatch = await this.orderRepository.countUnenrichedOrders(
        marketplaceAccountId,
        marketplace,
      );
      if (remainingAfterBatch === 0) {
        const completionMessage = await this.finishShipmentsHistory(
          marketplaceAccountId,
          historyRange,
        );
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] ${completionMessage} para conta ${marketplaceAccountId} após lote final`,
        );
      }

      // Se o batch veio cheio e ainda há passes disponíveis, enfileira o próximo lote
      if (
        remainingAfterBatch > 0 &&
        orders.length === SYNC_CONTINUATION_CONFIG.shipmentsBatchSize &&
        passesRemaining > 0
      ) {
        const INTER_BATCH_DELAY_MS =
          SYNC_CONTINUATION_CONFIG.shipmentsInterBatchDelayMs;
        await this.enrichQueue.add(
          SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
          {
            marketplaceAccountId,
            marketplace,
            passesRemaining: passesRemaining - 1,
            ...(historyRange ?? {}),
          },
          {
            jobId: `shipments-enrich-${marketplaceAccountId}-${Date.now()}`,
            attempts: 3,
            backoff: { type: "exponential", delay: SYNC_QUEUE_BACKOFF_MS.shipmentsEnrich },
            removeOnComplete: 10,
            removeOnFail: false,
            delay: INTER_BATCH_DELAY_MS,
          },
        );
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] Próximo lote enfileirado para conta ${marketplaceAccountId} ` +
            `(passes restantes: ${passesRemaining - 1}, delay: ${INTER_BATCH_DELAY_MS}ms)`,
        );
      }

      await this.syncEventService.recordSafe({
        marketplaceAccountId,
        marketplace,
        source: "shipments",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.SHIPMENTS_HISTORY,
        status: SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: "Lote de frete concluído",
        metadata: buildSyncMetadata({
          ordersWithAllocatedShipping: enrichmentResult.positiveCostOrders,
          zeroCostOrders: enrichmentResult.zeroCostOrders,
          shipmentsProcessed: enrichmentResult.processedShipments,
          ordersUpdated: enrichmentResult.updatedOrders,
          ordersProcessed: orders.length,
        }),
      });
      await this.failureReporter.resolveManualFailureIfPresent(
        job.data.manualFailureId,
        "Enriquecimento de frete reprocessado manualmente com sucesso",
      );
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        const delayMs = SYNC_CONTINUATION_CONFIG.shipmentsRateLimitDelayMs;
        await this.enrichQueue.add(
          SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
          {
            marketplaceAccountId,
            marketplace,
            passesRemaining,
            ...(historyRange ?? {}),
          },
          {
            jobId: `shipments-enrich-ratelimit-${marketplaceAccountId}-${Date.now()}`,
            attempts: 3,
            backoff: { type: "exponential", delay: SYNC_QUEUE_BACKOFF_MS.shipmentsEnrich },
            removeOnComplete: 10,
            removeOnFail: false,
            delay: delayMs,
          },
        );
        this.logger.warn(
          `[${SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS}] rate limit para conta ${marketplaceAccountId} — reagendando em ${delayMs}ms`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId,
          marketplace,
          source: "shipments",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.SHIPMENTS_HISTORY,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: error.message,
          metadata: buildSyncMetadata({ delayMs }),
        });
        return;
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "shipments",
          queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
          phase: SYNC_PHASES.SHIPMENTS_HISTORY,
          error,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        marketplace,
        source: "shipments",
        queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        phase: SYNC_PHASES.SHIPMENTS_HISTORY,
        error,
      });
      throw error;
    } finally {
      await this.syncCapacityService.release(lease);
    }
  }

  private async finishShipmentsHistory(
    marketplaceAccountId: string,
    historyRange?: Required<
      Pick<ShipmentEnrichJobData, "dateFrom" | "dateTo">
    >,
  ): Promise<string> {
    const account = await this.marketplaceAccountService.findById(
      marketplaceAccountId,
    );
    if (!account) {
      await this.onboardingStateService.markCompleted(marketplaceAccountId);
      return "Enriquecimento concluído";
    }

    const onboardingState =
      await this.onboardingStateService.findByMarketplaceAccountId(
        marketplaceAccountId,
      );

    if (
      onboardingState &&
      (await this.adsHandoff.enqueue(account, onboardingState, historyRange))
    ) {
      return "Enriquecimento concluído; histórico de Ads enfileirado";
    }

    await this.onboardingStateService.markCompleted(marketplaceAccountId);
    await this.marketplaceAccountService.updateSyncStatus(
      marketplaceAccountId,
      "completed",
      100,
    );
    await this.operationalEventsService.onboardingHistoryCompleted({
      userId: account.userId,
      marketplaceAccountId: account.id,
      marketplace: account.marketplace,
      sellerName: account.sellerName ?? null,
      queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
    });
    return "Enriquecimento concluído";
  }
}
