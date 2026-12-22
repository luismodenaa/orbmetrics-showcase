import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { ShippingCostObservationSource } from "@prisma/client";
import {
  IntegrationsService,
  MarketplaceAccountRepository,
  MarketplaceRateLimitError,
  ShippingCostMonitoringService,
  ShippingCostOrderPendingError,
  SYNC_QUEUES,
  SyncEventService,
  TokenHealthService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import type { ShipmentReconcileJobData } from "../sync-job.types";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SHIPMENT_ORDER_PENDING_CONFIG,
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { BaseSyncProcessor } from "./base-sync.processor";
import { ShippingCostMonitoringQueueService } from "../services/shipping-cost-monitoring-queue.service";

const SOURCE_MAP = {
  webhook: ShippingCostObservationSource.WEBHOOK,
  orders_reconcile: ShippingCostObservationSource.ORDERS_RECONCILE,
  audit: ShippingCostObservationSource.AUDIT,
  seed: ShippingCostObservationSource.SEED,
} as const;

@Processor(SYNC_QUEUES.SHIPMENTS_RECONCILE, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class ShipmentReconcileProcessor extends BaseSyncProcessor<ShipmentReconcileJobData> {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly monitoringService: ShippingCostMonitoringService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly monitoringQueue: ShippingCostMonitoringQueueService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(ShipmentReconcileProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<ShipmentReconcileJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace, shipmentExternalId, source } =
      job.data;
    const account = await this.loadValidAccount(
      marketplaceAccountId,
      this.tokenHealthService,
      this.accountRepository,
    );
    if (!account) return;

    const integration = this.integrationsService.resolve(marketplace);
    if (!integration.capabilities.shippingCostMonitoring) {
      this.logger.debug(
        `Monitoramento de frete não suportado para ${marketplace}`,
      );
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId,
      userId: account.userId,
      marketplace,
      source: "shipping_cost_monitoring",
      queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: {
        shipmentExternalId,
        triggerSource: source,
        profileHint: job.data.profileHint,
        probeReason: job.data.probeReason,
      },
    });

    let pendingContext: {
      orderExternalId: string;
      firstSeenAt: Date;
      checkCount: number;
    } | null = null;
    try {
      const hasPendingMetadata =
        job.data.pendingOrderExternalId !== undefined ||
        job.data.pendingFirstSeenAt !== undefined ||
        job.data.pendingCheckCount !== undefined;
      if (hasPendingMetadata) {
        const firstSeenAt = new Date(job.data.pendingFirstSeenAt ?? "");
        const checkCount = job.data.pendingCheckCount;
        if (
          !job.data.pendingOrderExternalId ||
          typeof checkCount !== "number" ||
          !Number.isInteger(checkCount) ||
          checkCount < 1 ||
          checkCount > SHIPMENT_ORDER_PENDING_CONFIG.maxChecks ||
          !Number.isFinite(firstSeenAt.getTime())
        ) {
          throw new Error("Invalid shipment pending check metadata");
        }
        pendingContext = {
          orderExternalId: job.data.pendingOrderExternalId,
          firstSeenAt,
          checkCount,
        };

        const orderAvailable =
          await this.monitoringService.isShipmentPendingOrderAvailable(
            marketplaceAccountId,
            pendingContext.orderExternalId,
          );
        if (!orderAvailable) {
          const nextCheckCount = pendingContext.checkCount + 1;
          const discarded =
            nextCheckCount > SHIPMENT_ORDER_PENDING_CONFIG.maxChecks;
          if (!discarded) {
            await this.monitoringQueue.enqueuePendingCheck({
              orderExternalId: pendingContext.orderExternalId,
              firstSeenAt: pendingContext.firstSeenAt,
              checkCount: nextCheckCount,
              marketplaceAccountId,
              marketplace,
              shipmentExternalId,
              source,
            });
          }
          await this.recordEvent(this.syncEventService, {
            marketplaceAccountId,
            userId: account.userId,
            marketplace,
            source: "shipping_cost_monitoring",
            queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
            eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
            phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
            status: SYNC_EVENT_STATUSES.COMPLETED,
            jobId: String(job.id),
            attempt: job.attemptsMade + 1,
            metadata: {
              pendingCheckCount: pendingContext.checkCount,
              pendingStatus: discarded ? "discarded" : "waiting",
              marketplaceRequests: 0,
            },
          });
          return;
        }
      }

      const plannedAt = job.data.plannedAt
        ? new Date(job.data.plannedAt)
        : undefined;
      const preparation = pendingContext
        ? {
            shouldProbe: true,
            skipReason: null,
            knownContext: null,
            profileHint: job.data.profileHint ?? null,
          }
        : await this.monitoringService.prepareShipmentProbe({
            marketplaceAccountId,
            shipmentExternalId,
            source,
            plannedAt:
              plannedAt && Number.isFinite(plannedAt.getTime())
                ? plannedAt
                : undefined,
            force: Boolean(job.data.manualFailureId),
            allowLocalItems: job.data.allowLocalItems === true,
          });
      if (!preparation.shouldProbe) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "shipping_cost_monitoring",
          queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
          phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
          status: SYNC_EVENT_STATUSES.COMPLETED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          metadata: {
            shipmentExternalId,
            triggerSource: source,
            skippedBeforeMarketplace: true,
            skipReason: preparation.skipReason,
            marketplaceRequests: 0,
          },
        });
        await this.failureReporter.resolveManualFailureIfPresent(
          job.data.manualFailureId,
          "Shipment já reconciliado ou fora da política de amostragem",
        );
        return;
      }

      const evidence = await integration.getShipmentEvidence(
        marketplaceAccountId,
        shipmentExternalId,
        preparation.knownContext ?? undefined,
      );
      const results = await this.monitoringService.recordShipmentEvidence({
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: SOURCE_MAP[source],
        evidence,
      });

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "shipping_cost_monitoring",
        queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
        status: SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        metadata: {
          shipmentExternalId,
          triggerSource: source,
          profileHint: preparation.profileHint ?? job.data.profileHint,
          probeReason: job.data.probeReason,
          evidenceFetchMode: preparation.knownContext
            ? "details_and_costs"
            : "full",
          marketplaceRequests: preparation.knownContext ? 2 : 3,
          observations: results.length,
          outcomes: results.map((result) => result.outcome),
        },
      });
      await this.failureReporter.resolveManualFailureIfPresent(
        job.data.manualFailureId,
        "Shipment reprocessado com sucesso",
      );
    } catch (error: unknown) {
      if (error instanceof ShippingCostOrderPendingError) {
        const samePendingOrder =
          pendingContext?.orderExternalId === error.orderExternalId;
        const firstSeenAt = samePendingOrder
          ? pendingContext.firstSeenAt
          : new Date();
        const nextCheckCount = samePendingOrder
          ? pendingContext.checkCount + 1
          : 1;
        const discarded =
          nextCheckCount > SHIPMENT_ORDER_PENDING_CONFIG.maxChecks;
        if (!discarded) {
          try {
            await this.monitoringQueue.enqueuePendingCheck({
              orderExternalId: error.orderExternalId,
              firstSeenAt,
              checkCount: nextCheckCount,
              marketplaceAccountId,
              marketplace,
              shipmentExternalId,
              source,
            });
          } catch (enqueueError) {
            await this.failureReporter.reportTerminalJobFailure({
              job,
              marketplaceAccountId,
              userId: account.userId,
              marketplace,
              source: "shipping_cost_monitoring",
              queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
              phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
              error: enqueueError,
            });
            throw enqueueError;
          }
        }
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "shipping_cost_monitoring",
          queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
          eventType: discarded
            ? SYNC_EVENT_TYPES.JOB_COMPLETED
            : SYNC_EVENT_TYPES.RESOURCE_SYNC_COMPLETED,
          phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
          status: discarded
            ? SYNC_EVENT_STATUSES.COMPLETED
            : SYNC_EVENT_STATUSES.PARTIAL,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: discarded
            ? "Shipment encerrado após três checks sem pedido local"
            : "Shipment aguardando persistência local do pedido",
          metadata: {
            pendingCheckCount: discarded
              ? SHIPMENT_ORDER_PENDING_CONFIG.maxChecks
              : nextCheckCount,
            pendingStatus: discarded ? "discarded" : "waiting",
          },
        });
        return;
      }
      if (error instanceof MarketplaceRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "shipping_cost_monitoring",
          queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: error.message,
          metadata: { shipmentExternalId },
        });
      }
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "shipping_cost_monitoring",
          queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
          phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
          error,
        })
      ) {
        return;
      }
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "shipping_cost_monitoring",
        queueName: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        phase: SYNC_PHASES.SHIPPING_COST_MONITORING,
        error,
      });
      throw error;
    }
  }
}
