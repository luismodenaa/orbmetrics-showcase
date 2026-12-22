import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { InjectQueue } from "@nestjs/bullmq";
import { JobSchedulerJson, Queue } from "bullmq";
import * as Sentry from "@sentry/nestjs";
import {
  PrismaService,
  SCHEDULER_DEFINITIONS,
  SchedulerExecutionRunnerService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { AdsLiveCostRefreshProcessor } from "../processors/ads-live-cost-refresh.processor";
import { AdsAuditProcessor } from "../processors/ads-audit.processor";
import { AdsRefreshProcessor } from "../processors/ads-refresh.processor";
import { AdminBroadcastProcessor } from "../processors/admin-broadcast.processor";
import { WebPushProcessor } from "../processors/web-push.processor";
import { ItemsRefreshProcessor } from "../processors/items-refresh.processor";
import { ItemVisitsRefreshProcessor } from "../processors/item-visits-refresh.processor";
import { VisitsReconcileProcessor } from "../processors/visits-reconcile.processor";
import { MarketplaceAdsBackfillProcessor } from "../processors/marketplace-ads-backfill.processor";
import { MarketplaceOnboardingProcessor } from "../processors/marketplace-onboarding.processor";
import {
  MarketplaceWebhookProcessor,
  MercadoLivreWebhookProcessor,
  PromotionsWebhookProcessor,
  ShopeeWebhookProcessor,
} from "../processors/marketplace-webhook.processor";
import {
  OrdersAuditReconcileProcessor,
  OrdersRecentReconcileProcessor,
} from "../processors/orders-refresh.processor";
import { PromotionsRefreshProcessor } from "../processors/promotions-refresh.processor";
import { PostPurchaseReconcileProcessor } from "../processors/post-purchase-reconcile.processor";
import { PromotionMutationProcessor } from "../processors/promotion-mutation.processor";
import { SchedulerProcessor } from "../processors/scheduler.processor";
import { ShipmentEnrichProcessor } from "../processors/shipment-enrich.processor";
import { ShipmentReconcileProcessor } from "../processors/shipment-reconcile.processor";
import { SalesDigestProcessor } from "../processors/sales-digest.processor";
import { SaleNotificationProcessor } from "../processors/sale-notification.processor";
import { SchedulerJobName } from "../sync-job.types";
import { SYNC_QUEUE_BACKOFF_MS } from "../sync-timing.config";
import {
  ShopeeAdsAuditProcessor,
  ShopeeAdsBackfillProcessor,
  ShopeeAdsLiveCostRefreshProcessor,
  ShopeeAdsReconcileProcessor,
} from "../shopee-ads/shopee-ads.processors";
import { SHOPEE_ADS_QUEUES } from "../shopee-ads/shopee-ads.types";
import { resolveWorkerRole } from "../worker-role.config";

const LEGACY_SCHEDULER_IDS = [
  "scheduler.ads.refresh.noon",
  "scheduler.ads.refresh.afternoon",
];

const LEGACY_SCHEDULER_PREFIXES = [
  "scheduler.orders.reconcile",
  "scheduler.orders.recent",
  "scheduler.orders.audit",
  "scheduler.item-visits.reconcile",
];

// Webhooks misturam operações leves com reconciliations que materializam milhares
// de itens de promoção. Acima do limite do processor, bursts de public_candidates
// mantêm várias respostas grandes simultaneamente no heap do Node.
const WEBHOOK_INGEST_MAX_CONCURRENCY = 5;

type SchedulerRecord = {
  schedulerName: string;
  patterns: string[];
  enabled: boolean;
  updatedAt: Date;
};

@Injectable()
export class WorkerRuntimeConfigService implements OnApplicationBootstrap {
  private readonly logger = new Logger(WorkerRuntimeConfigService.name);
  private readonly appliedSchedules = new Map<string, string>();
  private observationTicks = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
    @InjectQueue(SYNC_QUEUES.SCHEDULER)
    private readonly schedulerQueue: Queue,
    private readonly ordersRecentProcessor: OrdersRecentReconcileProcessor,
    private readonly ordersAuditProcessor: OrdersAuditReconcileProcessor,
    private readonly itemsProcessor: ItemsRefreshProcessor,
    private readonly visitsProcessor: VisitsReconcileProcessor,
    private readonly itemVisitsProcessor: ItemVisitsRefreshProcessor,
    private readonly promotionsProcessor: PromotionsRefreshProcessor,
    private readonly postPurchaseProcessor: PostPurchaseReconcileProcessor,
    private readonly promotionMutationProcessor: PromotionMutationProcessor,
    private readonly webhookProcessor: MarketplaceWebhookProcessor,
    private readonly mercadoLivreWebhookProcessor: MercadoLivreWebhookProcessor,
    private readonly shopeeWebhookProcessor: ShopeeWebhookProcessor,
    private readonly promotionsWebhookProcessor: PromotionsWebhookProcessor,
    private readonly onboardingProcessor: MarketplaceOnboardingProcessor,
    private readonly adsBackfillProcessor: MarketplaceAdsBackfillProcessor,
    private readonly adsAuditProcessor: AdsAuditProcessor,
    private readonly adsLiveCostRefreshProcessor: AdsLiveCostRefreshProcessor,
    private readonly adsRefreshProcessor: AdsRefreshProcessor,
    private readonly shipmentsEnrichProcessor: ShipmentEnrichProcessor,
    private readonly shipmentsReconcileProcessor: ShipmentReconcileProcessor,
    private readonly salesDigestProcessor: SalesDigestProcessor,
    private readonly saleNotificationProcessor: SaleNotificationProcessor,
    private readonly adminBroadcastProcessor: AdminBroadcastProcessor,
    private readonly webPushProcessor: WebPushProcessor,
    private readonly schedulerProcessor: SchedulerProcessor,
    private readonly shopeeAdsReconcileProcessor: ShopeeAdsReconcileProcessor,
    private readonly shopeeAdsAuditProcessor: ShopeeAdsAuditProcessor,
    private readonly shopeeAdsLiveCostProcessor: ShopeeAdsLiveCostRefreshProcessor,
    private readonly shopeeAdsBackfillProcessor: ShopeeAdsBackfillProcessor,
  ) {}

  async onApplicationBootstrap() {
    await this.applyConfigsFromDb();
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: "config-sync" })
  async applyConfigsFromDb(): Promise<void> {
    if (resolveWorkerRole(process.env.WORKER_ROLE) === "heavy") {
      try {
        await this.loadAndApplyConfigs(false);
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
      return;
    }
    this.observationTicks += 1;
    const persistCheckpoint = this.observationTicks % 5 === 0;
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.runtime.config-sync" },
        () => this.loadAndApplyConfigs(),
        () => false,
        persistCheckpoint,
      );
    } catch (error) {
      Sentry.captureException(error);
      throw error;
    }
  }

  private async loadAndApplyConfigs(manageSchedulers = true) {
    const queueConfigs = await this.prisma.queueConfig.findMany();
    const schedulerConfigs = manageSchedulers
      ? await this.prisma.schedulerConfig.findMany()
      : [];
    const schedulerConfigMap = new Map(
      schedulerConfigs.map((config) => [config.schedulerName, config]),
    );

    for (const config of queueConfigs) {
      try {
        if (config.queueName === SYNC_QUEUES.SCHEDULER) {
          this.schedulerProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ORDERS_RECENT_RECONCILE) {
          this.ordersRecentProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ORDERS_AUDIT_RECONCILE) {
          this.ordersAuditProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ITEMS_RECONCILE) {
          this.itemsProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.VISITS_RECONCILE) {
          this.visitsProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ITEM_VISITS_REFRESH) {
          this.itemVisitsProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.PROMOTIONS_RECONCILE) {
          this.promotionsProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.POST_PURCHASE_RECONCILE) {
          this.postPurchaseProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.PROMOTION_MUTATIONS) {
          this.promotionMutationProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.WEBHOOK_INGEST) {
          const safeConcurrency = Math.min(
            config.concurrency,
            WEBHOOK_INGEST_MAX_CONCURRENCY,
          );
          if (safeConcurrency !== config.concurrency) {
            this.logger.warn(
              `Concurrency de ${config.queueName} limitada de ${config.concurrency} para ${safeConcurrency} para proteger o heap do worker`,
            );
          }
          this.webhookProcessor.updateConcurrency(safeConcurrency);
        } else if (
          config.queueName === SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST
        ) {
          this.mercadoLivreWebhookProcessor.updateConcurrency(
            config.concurrency,
          );
        } else if (config.queueName === SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST) {
          this.shopeeWebhookProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST) {
          this.promotionsWebhookProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ONBOARDING_CORE) {
          this.onboardingProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ONBOARDING_HISTORY_ADS) {
          this.adsBackfillProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ADS_LIVE_COST_REFRESH) {
          this.adsLiveCostRefreshProcessor.updateConcurrency(
            config.concurrency,
          );
        } else if (config.queueName === SYNC_QUEUES.ADS_AUDIT) {
          this.adsAuditProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ADS_RECONCILE) {
          this.adsRefreshProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.SALES_DIGEST) {
          this.salesDigestProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.SALE_NOTIFICATIONS) {
          this.saleNotificationProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.ADMIN_BROADCAST) {
          this.adminBroadcastProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.WEB_PUSH_DISPATCH) {
          this.webPushProcessor.updateConcurrency(config.concurrency);
        } else if (
          config.queueName === SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS
        ) {
          this.shipmentsEnrichProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SYNC_QUEUES.SHIPMENTS_RECONCILE) {
          this.shipmentsReconcileProcessor.updateConcurrency(
            config.concurrency,
          );
        } else if (config.queueName === SHOPEE_ADS_QUEUES.RECONCILE) {
          this.shopeeAdsReconcileProcessor.updateConcurrency(
            config.concurrency,
          );
        } else if (config.queueName === SHOPEE_ADS_QUEUES.AUDIT) {
          this.shopeeAdsAuditProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH) {
          this.shopeeAdsLiveCostProcessor.updateConcurrency(config.concurrency);
        } else if (config.queueName === SHOPEE_ADS_QUEUES.BACKFILL) {
          this.shopeeAdsBackfillProcessor.updateConcurrency(config.concurrency);
        }
      } catch (err) {
        this.logger.warn(
          `Erro ao aplicar concurrency para ${config.queueName}: ${String(err)}`,
        );
      }
    }

    if (manageSchedulers) {
      await this.syncSchedulerDefinitions(schedulerConfigMap);
    }
    return {
      status: "completed",
      jobsEnqueued: 0,
      message: `queues=${queueConfigs.length} schedulers=${schedulerConfigs.length}`,
      metadata: {
        queueConfigs: queueConfigs.length,
        schedulerConfigs: schedulerConfigs.length,
      },
    };
  }

  private async syncSchedulerDefinitions(
    schedulerConfigMap: Map<string, SchedulerRecord>,
  ): Promise<void> {
    const currentSchedulers = await this.schedulerQueue.getJobSchedulers(
      0,
      200,
      true,
    );
    const desiredSchedulerIds = new Set<string>();

    for (const definition of SCHEDULER_DEFINITIONS) {
      const config = schedulerConfigMap.get(definition.name);
      if (config?.enabled === false) {
        continue;
      }
      const patterns = this.normalizePatterns(
        config?.patterns ?? definition.defaultPatterns,
      );

      for (let index = 0; index < patterns.length; index++) {
        const schedulerId = this.buildSchedulerId(definition.name, index);
        desiredSchedulerIds.add(schedulerId);
        await this.upsertScheduler(
          schedulerId,
          definition.name as SchedulerJobName,
          patterns[index],
          definition.timezone,
        );
      }
    }

    for (const scheduler of currentSchedulers) {
      const schedulerId = this.getSchedulerIdentifier(scheduler);
      if (!schedulerId) continue;
      if (!this.isManagedSchedulerId(schedulerId)) continue;
      if (desiredSchedulerIds.has(schedulerId)) continue;

      await this.schedulerQueue.removeJobScheduler(schedulerId);
      this.appliedSchedules.delete(schedulerId);
      this.logger.log(`Scheduler removido: ${schedulerId}`);
    }
  }

  private normalizePatterns(patterns: string[]): string[] {
    return [
      ...new Set(
        patterns
          .map((pattern) => pattern.trim())
          .filter((pattern) => pattern.length > 0),
      ),
    ].sort((a, b) => a.localeCompare(b));
  }

  private buildSchedulerId(schedulerName: string, index: number): string {
    return `${schedulerName}::${index}`;
  }

  private getSchedulerIdentifier(
    scheduler: JobSchedulerJson<Record<string, unknown>>,
  ): string | null {
    const candidates = [scheduler.id, scheduler.key, scheduler.name];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate;
      }
    }
    return null;
  }

  private isManagedSchedulerId(schedulerId: string): boolean {
    if (LEGACY_SCHEDULER_IDS.includes(schedulerId)) {
      return true;
    }
    if (
      LEGACY_SCHEDULER_PREFIXES.some(
        (prefix) =>
          schedulerId === prefix || schedulerId.startsWith(`${prefix}::`),
      )
    ) {
      return true;
    }

    return SCHEDULER_DEFINITIONS.some(
      (definition) =>
        schedulerId === definition.name ||
        schedulerId.startsWith(`${definition.name}::`),
    );
  }

  private async upsertScheduler(
    schedulerId: string,
    schedulerName: SchedulerJobName,
    pattern: string,
    timezone?: string,
  ): Promise<void> {
    const previousExpression = this.appliedSchedules.get(schedulerId);
    const nextExpression = `${pattern}|${timezone ?? ""}`;
    if (previousExpression === nextExpression) {
      return;
    }

    await this.schedulerQueue.upsertJobScheduler(
      schedulerId,
      { pattern, ...(timezone ? { tz: timezone } : {}) },
      {
        name: schedulerId,
        data: { schedulerName },
        opts: {
          attempts: 2,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.scheduler,
          },
          removeOnComplete: 50,
          removeOnFail: 50,
        },
      },
    );
    this.appliedSchedules.set(schedulerId, nextExpression);
  }
}
