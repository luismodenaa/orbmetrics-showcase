import { MetaConversionsModule, META_CONVERSIONS_QUEUE } from "@orbmetrics/core";
import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ScheduleModule } from "@nestjs/schedule";
import { WorkerRuntimeConfigService } from "./schedulers/worker-runtime-config.service";
import { SyncDispatchService } from "./sync-dispatch.service";
import { SYNC_QUEUE_BACKOFF_MS } from "./sync-timing.config";
import { AdsSyncService } from "./services/ads-sync.service";
import { AdsRefreshQueueService } from "./services/ads-refresh-queue.service";
import { AdsLiveCostSyncService } from "./services/ads-live-cost-sync.service";
import { ItemsSyncService } from "./services/items-sync.service";
import { ItemVisitsQueueService } from "./services/item-visits-queue.service";
import { ItemVisitsSyncService } from "./services/item-visits-sync.service";
import { OnboardingAdsHandoff } from "./services/onboarding-handoffs/ads.handoff";
import { OnboardingShipmentsHandoff } from "./services/onboarding-handoffs/shipments.handoff";
import { OnboardingOrchestratorService } from "./services/onboarding-orchestrator.service";
import { OnboardingItemsMultigetPhase } from "./services/onboarding-phases/items-multiget.phase";
import { OnboardingItemsSearchPhase } from "./services/onboarding-phases/items-search.phase";
import { OnboardingOrdersPhase } from "./services/onboarding-phases/orders.phase";
import { OnboardingSnapshotsPhase } from "./services/onboarding-phases/snapshots.phase";
import { OrdersSyncService } from "./services/orders-sync.service";
import { SaleNotificationQueueService } from "./services/sale-notification-queue.service";
import { OperationalFailureReporterService } from "./services/operational-failure-reporter.service";
import { ShippingCostEnrichmentService } from "./services/shipping-cost-enrichment.service";
import { ShippingCostMonitoringQueueService } from "./services/shipping-cost-monitoring-queue.service";
import {
  AuditLogsModule,
  AuditEventsModule,
  CacheModule,
  IntegrationsModule,
  MarketplaceAccountsModule,
  MarketplaceAdsConnectionsModule,
  OperationalSyncFailuresModule,
  OperationalEventsModule,
  SchedulerExecutionsModule,
  SyncEventsModule,
  OrdersModule,
  ItemsModule,
  FinancialModule,
  SnapshotsModule,
  NotificationsModule,
  PrivacyAuditModule,
  PositioningAnalysisModule,
  PromotionsModule,
  PostPurchaseModule,
  UsersModule,
  UserPreferencesModule,
  SalesDigestModule,
  BillingModule,
  OrderQuotaModule,
  WorkerObservabilityModule,
  CustomerMcpModule,
  ShippingCostMonitoringModule,
  WebPushModule,
  SalesNotificationsModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { SyncCapacityService } from "./services/sync-capacity.service";
import { PromotionsWebhookService } from "./services/promotions-webhook.service";
import { WebPushQueueBridgeService } from "./services/web-push-queue-bridge.service";
import { WorkerMemoryMonitorService } from "./services/worker-memory-monitor.service";
import { SHOPEE_ADS_QUEUES } from "./shopee-ads/shopee-ads.types";
import { ShopeeAdsQueueService } from "./shopee-ads/shopee-ads-queue.service";
import { ShopeeAdsSyncService } from "./shopee-ads/shopee-ads-sync.service";
import { SHOPEE_ADS_QUEUE_OPTIONS } from "./shopee-ads/shopee-ads.config";
import {
  processorProvidersForWorkerRole,
  resolveWorkerRole,
  schedulerTypesForWorkerRole,
} from "./worker-role.config";

const WORKER_ROLE = resolveWorkerRole(process.env.WORKER_ROLE);

@Module({
  imports: [
    MetaConversionsModule,
    BullModule.registerQueue({ name: META_CONVERSIONS_QUEUE }),
    ScheduleModule.forRoot(),
    BullModule.registerQueue(
      {
        name: SYNC_QUEUES.SCHEDULER,
        defaultJobOptions: {
          attempts: 2,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.scheduler,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.WEBHOOK_INGEST,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.webhook,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      ...[
        SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
        SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
        SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
      ].map((name) => ({
        name,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential" as const,
            delay: SYNC_QUEUE_BACKOFF_MS.webhook,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      })),
      {
        name: SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
        defaultJobOptions: {
          attempts: 4,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.ordersRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
        defaultJobOptions: {
          attempts: 4,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.ordersRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ITEMS_RECONCILE,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.itemsRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.VISITS_RECONCILE,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ITEM_VISITS_REFRESH,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.promotionsRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.postPurchaseReconcile,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        defaultJobOptions: {
          attempts: 5,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.shipmentsReconcile,
          },
          removeOnComplete: {
            age: 2 * 24 * 60 * 60,
            count: 50_000,
          },
          removeOnFail: {
            age: 7 * 24 * 60 * 60,
            count: 10_000,
          },
        },
      },
      {
        name: SYNC_QUEUES.PROMOTION_MUTATIONS,
        defaultJobOptions: {
          attempts: 6,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.promotionMutations,
          },
          removeOnComplete: 50,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ONBOARDING_CORE,
        defaultJobOptions: {
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.adsBackfill,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.shipmentsEnrich,
          },
          removeOnComplete: 10,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ADS_RECONCILE,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.adsRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ADS_AUDIT,
        defaultJobOptions: {
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.adsLiveCostRefresh,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.POSITIONING_ANALYSIS,
        defaultJobOptions: {
          attempts: 2,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.positioningAnalysis,
          },
          removeOnComplete: 50,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.SALES_DIGEST,
        defaultJobOptions: {
          attempts: 4,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.salesDigest,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.SALE_NOTIFICATIONS,
        defaultJobOptions: {
          attempts: 6,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.saleNotifications,
          },
          removeOnComplete: { age: 3 * 60 * 60, count: 50_000 },
          removeOnFail: { age: 30 * 24 * 60 * 60, count: 10_000 },
        },
      },
      {
        name: SYNC_QUEUES.ADMIN_BROADCAST,
        defaultJobOptions: {
          attempts: 4,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.adminBroadcast,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
      {
        name: SYNC_QUEUES.WEB_PUSH_DISPATCH,
        defaultJobOptions: {
          attempts: 5,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.webPush,
          },
          removeOnComplete: {
            age: 24 * 60 * 60,
            count: 10_000,
          },
          removeOnFail: {
            age: 7 * 24 * 60 * 60,
            count: 10_000,
          },
        },
      },
      {
        name: SYNC_QUEUES.ADMIN_AUDIT,
        defaultJobOptions: {
          attempts: 10,
          backoff: { type: "exponential", delay: 1_000 },
          removeOnComplete: 1_000,
          removeOnFail: 10_000,
        },
      },
      ...Object.values(SHOPEE_ADS_QUEUES).map((name) => ({
        name,
        defaultJobOptions: {
          attempts: SHOPEE_ADS_QUEUE_OPTIONS.attempts,
          backoff: {
            type: "exponential" as const,
            delay: SHOPEE_ADS_QUEUE_OPTIONS.backoffMs,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      })),
    ),
    IntegrationsModule,
    AuditLogsModule,
    AuditEventsModule,
    CacheModule,
    MarketplaceAccountsModule,
    MarketplaceAdsConnectionsModule,
    OperationalSyncFailuresModule,
    OperationalEventsModule,
    SchedulerExecutionsModule,
    SyncEventsModule,
    OrdersModule,
    ItemsModule,
    FinancialModule,
    SnapshotsModule,
    NotificationsModule,
    PrivacyAuditModule,
    PositioningAnalysisModule,
    PromotionsModule,
    PostPurchaseModule,
    UsersModule,
    UserPreferencesModule,
    SalesDigestModule,
    BillingModule,
    OrderQuotaModule,
    WorkerObservabilityModule,
    CustomerMcpModule,
    ShippingCostMonitoringModule,
    WebPushModule,
    SalesNotificationsModule,
  ],
  providers: [
    SyncDispatchService,
    WorkerMemoryMonitorService,
    PromotionsWebhookService,
    OperationalFailureReporterService,
    AdsSyncService,
    AdsRefreshQueueService,
    AdsLiveCostSyncService,
    OrdersSyncService,
    SaleNotificationQueueService,
    ItemsSyncService,
    ItemVisitsSyncService,
    ItemVisitsQueueService,
    ShippingCostEnrichmentService,
    ShippingCostMonitoringQueueService,
    OnboardingOrchestratorService,
    // PromotionsService é provido pelo PromotionsModule (já importado acima)
    OnboardingOrdersPhase,
    OnboardingItemsSearchPhase,
    OnboardingItemsMultigetPhase,
    OnboardingSnapshotsPhase,
    OnboardingAdsHandoff,
    OnboardingShipmentsHandoff,
    SyncCapacityService,
    ...processorProvidersForWorkerRole(WORKER_ROLE),
    ...schedulerTypesForWorkerRole(WORKER_ROLE),
    WorkerRuntimeConfigService,
    WebPushQueueBridgeService,
    ShopeeAdsQueueService,
    ShopeeAdsSyncService,
  ],
})
export class SyncModule {}
