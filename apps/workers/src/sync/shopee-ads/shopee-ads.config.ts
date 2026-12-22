import {
  SHOPEE_ADS_JOB_RETRY,
  SHOPEE_ADS_ONBOARDING_DAYS,
  SHOPEE_ADS_TIMEZONE,
} from "@orbmetrics/core";

export { SHOPEE_ADS_TIMEZONE };

export const SHOPEE_ADS_CRON = {
  reconcile: "15 11 * * *",
  audit: "40 22 * * *",
  liveCostRefresh: "10 * * * *",
} as const;

export const SHOPEE_ADS_WINDOWS = {
  reconcileFromDaysBack: 2,
  reconcileToDaysBack: 1,
  auditFromDaysBack: 8,
  auditToDaysBack: 1,
  onboardingDays: SHOPEE_ADS_ONBOARDING_DAYS,
  adminChunkDays: 30,
  adminMaxMonths: 6,
} as const;

export const SHOPEE_ADS_QUEUE_OPTIONS = {
  attempts: SHOPEE_ADS_JOB_RETRY.attempts,
  backoffMs: SHOPEE_ADS_JOB_RETRY.backoffMs,
  lockDurationMs: 15 * 60_000,
  liveCostTtlSeconds: 36 * 60 * 60,
  campaignMetricCacheTtlSeconds: 2 * 60 * 60,
  pageLimit: 100,
} as const;
