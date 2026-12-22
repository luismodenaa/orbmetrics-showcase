import { format, subDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";

export const SHOPEE_ADS_TIMEZONE = "America/Sao_Paulo";
export const SHOPEE_ADS_ONBOARDING_DAYS = 7;

export const SHOPEE_ADS_JOB_RETRY = {
  attempts: 4,
  backoffMs: 60_000,
} as const;

export const SHOPEE_ADS_STAGES = {
  ACCOUNT: "account",
  CAMPAIGNS: "campaigns",
  ITEMS: "items",
  LIVE_COST: "live_cost",
} as const;

export type ShopeeAdsStage =
  (typeof SHOPEE_ADS_STAGES)[keyof typeof SHOPEE_ADS_STAGES];

export interface ShopeeAdsRunIds {
  account?: string;
  campaigns?: string;
  items?: string;
}

export interface ShopeeAdsJobData {
  marketplaceAccountId: string;
  dateFromKey: string;
  dateToKey: string;
  stage: ShopeeAdsStage;
  cursor?: number;
  sourceDateKey?: string;
  runIds?: ShopeeAdsRunIds;
  /** Identidade opaca do workflow; nunca representa um AdsAuditRun persistido. */
  workflowId?: string;
  /** ID da família atualmente paginada; mantido para compatibilidade operacional. */
  runId?: string;
}

export interface ShopeeAdsStageResult {
  rows: number;
  nextStage?: ShopeeAdsStage;
  nextCursor?: number;
  sourceDateKey?: string;
  runIds?: ShopeeAdsRunIds;
  runId?: string;
}

export interface ShopeeAdsDateRange {
  dateFromKey: string;
  dateToKey: string;
}

export function resolveShopeeAdsOnboardingRange(
  nowUtc: Date = new Date(),
): ShopeeAdsDateRange {
  const localNow = toZonedTime(nowUtc, SHOPEE_ADS_TIMEZONE);
  return {
    dateFromKey: format(
      subDays(localNow, SHOPEE_ADS_ONBOARDING_DAYS),
      "yyyy-MM-dd",
    ),
    dateToKey: format(subDays(localNow, 1), "yyyy-MM-dd"),
  };
}

export function buildShopeeAdsJobId(
  queueName: string,
  data: ShopeeAdsJobData,
): string {
  return [
    "shopee",
    queueName.replace(/^marketplace\.shopee\.ads\./, ""),
    data.marketplaceAccountId,
    data.dateFromKey,
    data.dateToKey,
    data.stage,
    data.cursor ?? 0,
    data.sourceDateKey ?? "all-days",
    data.workflowId ?? data.runId ?? "scope",
    data.runIds?.account ?? "no-account-run",
    data.runIds?.campaigns ?? "no-campaign-run",
    data.runIds?.items ?? "no-item-run",
  ].join("-");
}
