import { format, subDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";

export const ADS_OPERATIONAL_TIMEZONE = "America/Sao_Paulo";

export function resolveAdsClosedDayKey(
  daysBack: number,
  nowUtc: Date = new Date(),
  timezone: string = ADS_OPERATIONAL_TIMEZONE,
): string {
  const localNow = toZonedTime(nowUtc, timezone);
  return format(subDays(localNow, daysBack), "yyyy-MM-dd");
}

export function adsSnapshotDateFromKey(dateKey: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error(`Invalid ads snapshot date key: ${dateKey}`);
  }
  return new Date(`${dateKey}T00:00:00.000Z`);
}
