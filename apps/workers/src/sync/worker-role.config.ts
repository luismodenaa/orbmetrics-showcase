import { MetaConversionsProcessor } from "./processors/meta-conversions.processor";
import { MetaConversionsScheduler } from "./schedulers/meta-conversions.scheduler";
import type { Provider, Type } from "@nestjs/common";
import { AdminAuditProcessor } from "./processors/admin-audit.processor";
import { AdminBroadcastProcessor } from "./processors/admin-broadcast.processor";
import { AdsAuditProcessor } from "./processors/ads-audit.processor";
import { AdsLiveCostRefreshProcessor } from "./processors/ads-live-cost-refresh.processor";
import { AdsRefreshProcessor } from "./processors/ads-refresh.processor";
import { ItemVisitsRefreshProcessor } from "./processors/item-visits-refresh.processor";
import { ItemsRefreshProcessor } from "./processors/items-refresh.processor";
import { MarketplaceAdsBackfillProcessor } from "./processors/marketplace-ads-backfill.processor";
import {
  MarketplaceWebhookProcessor,
  MercadoLivreWebhookProcessor,
  PromotionsWebhookProcessor,
  ShopeeWebhookProcessor,
} from "./processors/marketplace-webhook.processor";
import { MarketplaceOnboardingProcessor } from "./processors/marketplace-onboarding.processor";
import {
  OrdersAuditReconcileProcessor,
  OrdersRecentReconcileProcessor,
} from "./processors/orders-refresh.processor";
import { PositioningAnalysisProcessor } from "./processors/positioning-analysis.processor";
import { PostPurchaseReconcileProcessor } from "./processors/post-purchase-reconcile.processor";
import { PromotionMutationProcessor } from "./processors/promotion-mutation.processor";
import { PromotionsRefreshProcessor } from "./processors/promotions-refresh.processor";
import { SaleNotificationProcessor } from "./processors/sale-notification.processor";
import { SalesDigestProcessor } from "./processors/sales-digest.processor";
import { SchedulerProcessor } from "./processors/scheduler.processor";
import { ShipmentEnrichProcessor } from "./processors/shipment-enrich.processor";
import { ShipmentReconcileProcessor } from "./processors/shipment-reconcile.processor";
import { VisitsReconcileProcessor } from "./processors/visits-reconcile.processor";
import { WebPushProcessor } from "./processors/web-push.processor";
import { BillingAccessScheduler } from "./schedulers/billing-access.scheduler";
import { OrderQuotaScheduler } from "./schedulers/order-quota.scheduler";
import { BillingProviderSyncScheduler } from "./schedulers/billing-provider-sync.scheduler";
import { BillingRefundScheduler } from "./schedulers/billing-refund.scheduler";
import { CaktoWebhookScheduler } from "./schedulers/cakto-webhook.scheduler";
import { MaintenanceScheduler } from "./schedulers/maintenance.scheduler";
import { OnboardingRecoveryScheduler } from "./schedulers/onboarding-recovery.scheduler";
import { ReconcileScheduler } from "./schedulers/reconcile.scheduler";
import { SalesDigestDispatcherService } from "./schedulers/sales-digest-dispatcher.service";
import { WebPushRecoveryScheduler } from "./schedulers/web-push-recovery.scheduler";
import {
  ShopeeAdsAuditProcessor,
  ShopeeAdsBackfillProcessor,
  ShopeeAdsLiveCostRefreshProcessor,
  ShopeeAdsReconcileProcessor,
} from "./shopee-ads/shopee-ads.processors";
import { ShopeeAdsScheduler } from "./shopee-ads/shopee-ads.scheduler";

export type WorkerRole = "all" | "realtime" | "heavy";

const REALTIME_PROCESSORS: Type<unknown>[] = [
  MetaConversionsProcessor,
  MercadoLivreWebhookProcessor,
  ShopeeWebhookProcessor,
  SchedulerProcessor,
  OrdersRecentReconcileProcessor,
  PostPurchaseReconcileProcessor,
  PromotionMutationProcessor,
  AdsLiveCostRefreshProcessor,
  ShipmentReconcileProcessor,
  ShopeeAdsLiveCostRefreshProcessor,
  SalesDigestProcessor,
  SaleNotificationProcessor,
  AdminBroadcastProcessor,
  AdminAuditProcessor,
  WebPushProcessor,
];

const HEAVY_PROCESSORS: Type<unknown>[] = [
  MarketplaceWebhookProcessor,
  PromotionsWebhookProcessor,
  OrdersAuditReconcileProcessor,
  ItemsRefreshProcessor,
  VisitsReconcileProcessor,
  ItemVisitsRefreshProcessor,
  PromotionsRefreshProcessor,
  MarketplaceOnboardingProcessor,
  MarketplaceAdsBackfillProcessor,
  AdsAuditProcessor,
  AdsRefreshProcessor,
  ShipmentEnrichProcessor,
  ShopeeAdsReconcileProcessor,
  ShopeeAdsAuditProcessor,
  ShopeeAdsBackfillProcessor,
  PositioningAnalysisProcessor,
];
const ALL_PROCESSORS = [...REALTIME_PROCESSORS, ...HEAVY_PROCESSORS];
const DISABLED_PROCESSOR = Object.freeze({
  updateConcurrency: () => undefined,
});

const REALTIME_SCHEDULERS: Type<unknown>[] = [
  MetaConversionsScheduler,
  ReconcileScheduler,
  OnboardingRecoveryScheduler,
  WebPushRecoveryScheduler,
  MaintenanceScheduler,
  SalesDigestDispatcherService,
  BillingRefundScheduler,
  BillingAccessScheduler,
  OrderQuotaScheduler,
  BillingProviderSyncScheduler,
  CaktoWebhookScheduler,
  ShopeeAdsScheduler,
];

export function resolveWorkerRole(value: string | undefined): WorkerRole {
  const normalized = value?.trim().toLowerCase() || "all";
  if (
    normalized === "all" ||
    normalized === "realtime" ||
    normalized === "heavy"
  ) {
    return normalized;
  }
  throw new Error(`WORKER_ROLE inválido: ${value}`);
}

export function processorTypesForWorkerRole(role: WorkerRole): Type<unknown>[] {
  if (role === "realtime") return [...REALTIME_PROCESSORS];
  if (role === "heavy") return [...HEAVY_PROCESSORS];
  return [...ALL_PROCESSORS];
}

export function processorProvidersForWorkerRole(role: WorkerRole): Provider[] {
  const enabled = new Set(processorTypesForWorkerRole(role));
  return ALL_PROCESSORS.map((processor) =>
    enabled.has(processor)
      ? processor
      : { provide: processor, useValue: DISABLED_PROCESSOR },
  );
}

export function schedulerTypesForWorkerRole(role: WorkerRole): Type<unknown>[] {
  return role === "heavy" ? [] : [...REALTIME_SCHEDULERS];
}
