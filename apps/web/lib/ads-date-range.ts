import {
  addDaysLocal,
  diffDateOnlyCalendarDays,
  formatDateOnlyLocal,
} from "@/lib/date.utils";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import { toZonedTime } from "date-fns-tz";

const ADS_TIMEZONE = "America/Sao_Paulo";
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const PERIOD_DAYS: Record<DashboardPeriod, number> = {
  "1d": 1,
  "yesterday": 1,
  "7d": 7,
  "14d": 14,
  "30d": 30,
};

export function isDashboardPeriod(value: string | undefined): value is DashboardPeriod {
  return value === "1d" || value === "yesterday" || value === "7d" || value === "14d" || value === "30d";
}

function nowInAdsTimezone(): Date {
  return toZonedTime(new Date(), ADS_TIMEZONE);
}

export function getAdsMaxDate(): string {
  return formatDateOnlyLocal(addDaysLocal(nowInAdsTimezone(), -1));
}

export function getAdsPresetRange(period: DashboardPeriod): {
  dateFrom: string;
  dateTo: string;
} {
  const dateTo = addDaysLocal(nowInAdsTimezone(), -1);
  const dateFrom = addDaysLocal(dateTo, -(PERIOD_DAYS[period] - 1));

  return {
    dateFrom: formatDateOnlyLocal(dateFrom),
    dateTo: formatDateOnlyLocal(dateTo),
  };
}

export function normalizePersistedAdsPeriod(
  period: DashboardPeriod,
): DashboardPeriod {
  return period === "1d" ? "yesterday" : period;
}

export function resolveAdsDateRange(
  period?: string,
  dateFrom?: string,
  dateTo?: string,
): {
  dateFrom: string;
  dateTo: string;
} | null {
  if (dateFrom && dateTo) {
    if (!isValidAdsCustomRange(dateFrom, dateTo)) return null;
    return { dateFrom, dateTo };
  }

  if (!isDashboardPeriod(period)) {
    return null;
  }

  return getAdsPresetRange(period);
}

export function isValidAdsCustomRange(
  dateFrom: string | undefined,
  dateTo: string | undefined,
): dateFrom is string {
  if (!dateFrom || !dateTo) return false;
  if (!DATE_ONLY_PATTERN.test(dateFrom) || !DATE_ONLY_PATTERN.test(dateTo)) {
    return false;
  }

  const diffDays = diffDateOnlyCalendarDays(dateFrom, dateTo);
  if (Number.isNaN(diffDays) || diffDays < 0 || diffDays > 90) return false;

  return dateTo <= getAdsMaxDate();
}
