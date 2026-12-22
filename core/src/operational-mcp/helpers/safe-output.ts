import { OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS } from "../../operational-sync-failures/operational-sync-failure.types";

const credentialText =
  /(?:^|[_.:-])(?:bearer|token|secret|password|cookie|authorization|payload|email|phone)(?:$|[_.:-])/i;
const identifier = /^[A-Za-z0-9_.:-]{1,128}$/;
const states = new Set([
  "running",
  "completed",
  "failed",
  "stalled",
  "started",
  "finished",
  "idle",
  "active",
  "pending",
  "syncing",
  "error",
  "action_required",
  "skipped",
  "healthy",
  "invalid",
  "unknown",
  "stopping",
  "stopped",
  "resolved",
  "ignored",
  "discarded",
  "pending_manual",
  "retrying_manual",
  "open",
  "requeued",
  "partial",
]);
// Output vocabulary only: new domain phases/events remain suppressed until reviewed.
const phases = new Set([
  "orders",
  "items",
  "items_search",
  "items_multiget",
  "snapshots",
  "promotions",
  "ads_history",
  "shipments_history",
  "done",
  "account",
  "campaigns",
  "metrics",
  "post_purchase",
  "returns",
  "full_sync",
  "recent_orders",
  "recent_items",
  "visits_reconcile",
  "item_visits_refresh",
  "recent_promotions",
  "post_purchase_reconcile",
  "shipping_cost_monitoring",
  "promotion_mutation",
  "recent_refresh",
  "ads_audit",
  "live_cost_refresh",
  "ads_history_window",
]);
const events = new Set([
  "started",
  "finished",
  "completed",
  "failed",
  "job_started",
  "job_completed",
  "job_failed",
  "job_skipped",
  "job_requeued",
  "continuation_scheduled",
  "rate_limit_hit",
  "phase_started",
  "phase_completed",
  "checkpoint_saved",
  "resource_sync_started",
  "order_persisted",
  "resource_sync_completed",
]);
export function safeOperationalId(value: unknown): string | null {
  return typeof value === "string" &&
    identifier.test(value) &&
    !credentialText.test(value) &&
    !/^eyJ[A-Za-z0-9_-]*\./.test(value)
    ? value
    : null;
}
export function safeOperationalQueue(value: unknown): string | null {
  const text = safeOperationalId(value);
  return text &&
    /^(?:marketplace|notifications|system|marketing|observability|ads)\.[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(
      text,
    )
    ? text
    : null;
}
export function safeOperationalVersion(value: unknown): string | null {
  return typeof value === "string" &&
    /^(?:[a-f0-9]{7,64}|v?\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-z0-9.-]{1,40})?)$/.test(value) &&
    !credentialText.test(value)
    ? value
    : null;
}
export function safeOperationalState(value: unknown): string | null {
  return typeof value === "string" && states.has(value) ? value : null;
}
export function safeOperationalPhase(value: unknown): string | null {
  const text = safeOperationalId(value);
  return text && phases.has(text) ? text : null;
}
export function safeOperationalEvent(value: unknown): string | null {
  const text = safeOperationalId(value);
  return text && events.has(text) ? text : null;
}
export function safeOperationalService(value: unknown): string | null {
  return typeof value === "string" &&
    [
      "orbmetrics-api",
      "orbmetrics-workers",
      "orbmetrics-workers-heavy",
      "orbmetrics-workers-realtime",
      "orbmetrics-crawler",
      "api",
      "workers",
    ].includes(value)
    ? value
    : null;
}
export function safeOperationalTime(value: unknown): string | null {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

const failureClassifications = new Set<string>(
  Object.values(OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS),
);
export function safeOperationalClassification(value: unknown): string | null {
  return typeof value === "string" && failureClassifications.has(value) ? value : null;
}
