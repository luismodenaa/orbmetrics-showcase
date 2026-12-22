import { Prisma } from "@prisma/client";
import { ONBOARDING_PHASES } from "@orbmetrics/core";

export const SYNC_EVENT_TYPES = {
  JOB_STARTED: "job_started",
  JOB_COMPLETED: "job_completed",
  JOB_FAILED: "job_failed",
  JOB_SKIPPED: "job_skipped",
  JOB_REQUEUED: "job_requeued",
  CONTINUATION_SCHEDULED: "continuation_scheduled",
  RATE_LIMIT_HIT: "rate_limit_hit",
  PHASE_STARTED: "phase_started",
  PHASE_COMPLETED: "phase_completed",
  CHECKPOINT_SAVED: "checkpoint_saved",
  RESOURCE_SYNC_STARTED: "resource_sync_started",
  ORDER_PERSISTED: "order_persisted",
  RESOURCE_SYNC_COMPLETED: "resource_sync_completed",
} as const;

export const SYNC_EVENT_STATUSES = {
  RUNNING: "running",
  COMPLETED: "completed",
  REQUEUED: "requeued",
  FAILED: "failed",
  SKIPPED: "skipped",
  PARTIAL: "partial",
} as const;

export const SYNC_PHASES = {
  FULL_SYNC: "full_sync",
  RECENT_ORDERS: "recent_orders",
  RECENT_ITEMS: "recent_items",
  VISITS_RECONCILE: "visits_reconcile",
  ITEM_VISITS_REFRESH: "item_visits_refresh",
  RECENT_PROMOTIONS: "recent_promotions",
  POST_PURCHASE_RECONCILE: "post_purchase_reconcile",
  SHIPPING_COST_MONITORING: "shipping_cost_monitoring",
  PROMOTION_MUTATION: "promotion_mutation",
  RECENT_REFRESH: "recent_refresh",
  ADS_AUDIT: "ads_audit",
  LIVE_COST_REFRESH: "live_cost_refresh",
  ADS_HISTORY_WINDOW: "ads_history_window",
  SHIPMENTS_HISTORY: ONBOARDING_PHASES.SHIPMENTS_HISTORY,
} as const;

export function buildSyncMetadata(
  metadata: Record<string, unknown>,
): Prisma.InputJsonValue | undefined {
  const compactEntries = Object.entries(metadata).filter(
    ([, value]) => value !== undefined,
  );
  return compactEntries.length > 0
    ? (Object.fromEntries(compactEntries) as Prisma.InputJsonValue)
    : undefined;
}
