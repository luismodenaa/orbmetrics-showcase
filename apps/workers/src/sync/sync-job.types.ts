import type { Marketplace, Prisma } from "@prisma/client";

export interface OrdersRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  daysBack?: number;
  mode?: "recent" | "audit";
  dateFilter?: "date_closed" | "date_last_updated";
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "order";
    orderId: string;
  };
}

export const SCHEDULER_JOB_NAMES = {
  ONBOARDING_RECOVERY: "scheduler.onboarding.recovery",
  ORDERS_RECENT_RECONCILE: "scheduler.orders.recent.reconcile",
  ORDERS_AUDIT_RECONCILE: "scheduler.orders.audit.reconcile",
  ITEMS_RECONCILE: "scheduler.items.reconcile",
  VISITS_RECONCILE: "scheduler.visits.reconcile",
  ITEM_VISITS_REFRESH: "scheduler.item-visits.refresh",
  PROMOTIONS_RECONCILE: "scheduler.promotions.reconcile",
  POST_PURCHASE_RECONCILE: "scheduler.post-purchase.reconcile",
  ADS_REFRESH: "scheduler.ads.refresh",
  ADS_AUDIT: "scheduler.ads.audit",
  ADS_LIVE_COST_REFRESH: "scheduler.ads.live-cost.refresh",
  SHOPEE_ADS_RECONCILE: "scheduler.shopee.ads.reconcile",
  SHOPEE_ADS_AUDIT: "scheduler.shopee.ads.audit",
  SHOPEE_ADS_LIVE_COST_REFRESH:
    "scheduler.shopee.ads.live-cost.refresh",
  TOKEN_REFRESH: "scheduler.token.refresh",
  AUDIT_LOGS_CLEANUP: "scheduler.audit.logs.cleanup",
  OBSERVABILITY_RETENTION_BACKFILL:
    "scheduler.observability.retention-backfill",
  SNAPSHOT_COMPACTION: "scheduler.snapshots.compaction",
  REPUTATION_REFRESH: "scheduler.reputation.refresh",
  REVENUE_AWARDS_REFRESH: "scheduler.revenue-awards.refresh",
  SALES_DIGEST_DISPATCH: "scheduler.sales-digest.dispatch",
  WEB_PUSH_RECOVERY: "scheduler.web-push.recovery",
} as const;

export type SchedulerJobName =
  (typeof SCHEDULER_JOB_NAMES)[keyof typeof SCHEDULER_JOB_NAMES];

export interface SchedulerJobData {
  schedulerName: SchedulerJobName;
  /** Execução manual do admin: digest ignora janela de horário e dedupe do dia. */
  force?: boolean;
}

export interface SchedulerRunResult {
  status: "completed" | "skipped";
  jobsEnqueued: number;
  message?: string;
  metadata?: Prisma.InputJsonValue;
}

export interface ItemsRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "item";
    itemId: string;
  };
}

export interface VisitsReconcileJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  mode?: "closed_day" | "today" | "range" | "recent_days";
  targetDateKey?: string;
  dateFromKey?: string;
  dateToKey?: string;
  daysBack?: number;
  includeToday?: boolean;
  triggerSource?:
    "scheduler" | "admin_backfill" | "onboarding" | "manual_retry";
  manualFailureId?: string;
}

export interface ItemVisitsRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  mode?: "closed_day" | "today_hot";
  itemIds?: string[];
  limit?: number;
  targetDateKey?: string;
  scanCursor?: string;
  scanRunKey?: string;
  scanDayKey?: string;
  scanBatchIndex?: number;
  scanRemainingBudget?: number;
  scanDailyLimit?: number;
  triggerSource?:
    "top_items" | "item_detail" | "manual" | "webhook_hint" | "manual_retry" | "diagnostics";
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "item_visit";
    itemId: string;
    mode: "closed_day" | "today_hot";
    targetDateKey?: string;
  };
}

export interface PromotionsRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "promotion";
    promotionId: string;
    promotionType?: string | null;
  };
}

export interface PostPurchaseReconcileJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  daysBack?: number;
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "post_purchase_claim";
    claimId: string;
  };
}

export interface AdsRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  manualFailureId?: string;
  manualRetry?: {
    resourceType: "ads_item";
    itemId: string;
    campaignId?: string | null;
    dateFrom: string;
    dateTo: string;
  };
}

export type AdsAuditStage = "checksum" | "campaign_repair" | "item_repair";

export interface AdsAuditJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  targetDateKey: string;
  stage: AdsAuditStage;
  campaignOffset?: number;
  itemOffset?: number;
  auditRunId?: string;
  transientRetries?: number;
  databaseRetries?: number;
  requeueSequence?: number;
  manualFailureId?: string;
}

export interface AdsLiveCostRefreshJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  manualFailureId?: string;
}

export interface SalesDigestJobData {
  userId: string;
  slot: "morning" | "evening";
  runKey?: string;
}

export interface SaleNotificationJobData {
  userId: string;
  marketplaceAccountId: string;
  externalOrderId: string;
}

export interface WebPushDispatchJobData {
  dispatchId: string;
}

export interface MarketplaceWebhookJobData {
  marketplace: Marketplace;
  externalUserId: string;
  topic: string;
  resource: string;
  providerDeliveryId?: string;
  manualFailureId?: string;
}

export interface ShipmentReconcileJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  shipmentExternalId: string;
  source: "webhook" | "orders_reconcile" | "audit" | "seed";
  providerDeliveryId?: string;
  providerRevision?: string;
  plannedAt?: string;
  profileHint?: string;
  profileSampleOrdinal?: number;
  probeReason?:
    | "suspected_confirmation"
    | "cold_sample"
    | "cold_retry"
    | "package_changed"
    | "ttl_expired";
  allowLocalItems?: boolean;
  manualFailureId?: string;
  pendingOrderExternalId?: string;
  pendingFirstSeenAt?: string;
  pendingCheckCount?: number;
}

export interface MarketplaceOnboardingJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  strategy: "full" | "incremental";
  rateLimitRetries?: number;
  transientRetries?: number;
  manualFailureId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface MarketplaceAdsBackfillJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  manualFailureId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface ShipmentEnrichJobData {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  passesRemaining: number;
  manualFailureId?: string;
  dateFrom?: string;
  dateTo?: string;
}
