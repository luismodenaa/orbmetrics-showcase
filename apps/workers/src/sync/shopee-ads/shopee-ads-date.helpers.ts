import { format, subDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { SHOPEE_ADS_TIMEZONE, SHOPEE_ADS_WINDOWS } from "./shopee-ads.config";

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface ShopeeAdsDateRange {
  dateFromKey: string;
  dateToKey: string;
}

export function resolveShopeeAdsRange(
  fromDaysBack: number,
  toDaysBack: number,
  nowUtc: Date = new Date(),
): ShopeeAdsDateRange {
  const localNow = toZonedTime(nowUtc, SHOPEE_ADS_TIMEZONE);
  return {
    dateFromKey: format(subDays(localNow, fromDaysBack), "yyyy-MM-dd"),
    dateToKey: format(subDays(localNow, toDaysBack), "yyyy-MM-dd"),
  };
}

export function resolveShopeeAdsTodayKey(nowUtc: Date = new Date()): string {
  return format(toZonedTime(nowUtc, SHOPEE_ADS_TIMEZONE), "yyyy-MM-dd");
}

export function parseShopeeAdsDayKey(dayKey: string): Date {
  if (!DAY_KEY_PATTERN.test(dayKey)) {
    throw new Error(`Invalid Shopee Ads day key: ${dayKey}`);
  }
  const date = new Date(`${dayKey}T00:00:00.000Z`);
  if (date.toISOString().slice(0, 10) !== dayKey) {
    throw new Error(`Invalid Shopee Ads day key: ${dayKey}`);
  }
  return date;
}

export function validateShopeeAdsBackfillRange(
  range: ShopeeAdsDateRange,
  nowUtc: Date = new Date(),
): void {
  const dateFrom = parseShopeeAdsDayKey(range.dateFromKey);
  const dateTo = parseShopeeAdsDayKey(range.dateToKey);
  if (dateFrom > dateTo) {
    throw new Error(
      "Shopee Ads backfill dateFromKey must not exceed dateToKey",
    );
  }

  const inclusiveDays =
    Math.floor((dateTo.getTime() - dateFrom.getTime()) / 86_400_000) + 1;
  if (inclusiveDays > SHOPEE_ADS_WINDOWS.adminChunkDays) {
    throw new Error(
      `Shopee Ads backfill chunk exceeds ${SHOPEE_ADS_WINDOWS.adminChunkDays} days`,
    );
  }

  const today = parseShopeeAdsDayKey(resolveShopeeAdsTodayKey(nowUtc));
  const oldestAllowed = subtractUtcMonths(
    today,
    SHOPEE_ADS_WINDOWS.adminMaxMonths,
  );
  if (dateFrom < oldestAllowed || dateTo >= today) {
    throw new Error(
      "Shopee Ads backfill must be closed and limited to six months",
    );
  }
}

export function validateShopeeAdsBackfillRequestRange(
  range: ShopeeAdsDateRange,
  nowUtc: Date = new Date(),
): void {
  const dateFrom = parseShopeeAdsDayKey(range.dateFromKey);
  const dateTo = parseShopeeAdsDayKey(range.dateToKey);
  if (dateFrom > dateTo) {
    throw new Error(
      "Shopee Ads backfill dateFromKey must not exceed dateToKey",
    );
  }
  const today = parseShopeeAdsDayKey(resolveShopeeAdsTodayKey(nowUtc));
  const oldestAllowed = subtractUtcMonths(
    today,
    SHOPEE_ADS_WINDOWS.adminMaxMonths,
  );
  if (dateFrom < oldestAllowed || dateTo >= today) {
    throw new Error(
      "Shopee Ads backfill must be closed and limited to six months",
    );
  }
}

export function splitShopeeAdsBackfillRange(
  range: ShopeeAdsDateRange,
): ShopeeAdsDateRange[] {
  const dateFrom = parseShopeeAdsDayKey(range.dateFromKey);
  const dateTo = parseShopeeAdsDayKey(range.dateToKey);
  const chunks: ShopeeAdsDateRange[] = [];
  let cursor = dateFrom;

  while (cursor <= dateTo) {
    const chunkTo = [
      addUtcDays(cursor, SHOPEE_ADS_WINDOWS.adminChunkDays - 1),
      dateTo,
    ].sort((left, right) => left.getTime() - right.getTime())[0];
    chunks.push({
      dateFromKey: cursor.toISOString().slice(0, 10),
      dateToKey: chunkTo.toISOString().slice(0, 10),
    });
    cursor = addUtcDays(chunkTo, 1);
  }

  return chunks;
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function subtractUtcMonths(date: Date, months: number): Date {
  const absoluteMonth =
    date.getUTCFullYear() * 12 + date.getUTCMonth() - months;
  const year = Math.floor(absoluteMonth / 12);
  const month = absoluteMonth - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}
