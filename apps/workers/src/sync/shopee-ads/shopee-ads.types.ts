import { SYNC_QUEUES } from "@orbmetrics/core";
export {
  SHOPEE_ADS_STAGES,
  type ShopeeAdsJobData,
  type ShopeeAdsRunIds,
  type ShopeeAdsStage,
  type ShopeeAdsStageResult,
} from "@orbmetrics/core";

export const SHOPEE_ADS_QUEUES = {
  RECONCILE: SYNC_QUEUES.SHOPEE_ADS_RECONCILE,
  AUDIT: SYNC_QUEUES.SHOPEE_ADS_AUDIT,
  LIVE_COST_REFRESH: SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH,
  BACKFILL: SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
} as const;

export type ShopeeAdsQueueName =
  (typeof SHOPEE_ADS_QUEUES)[keyof typeof SHOPEE_ADS_QUEUES];
