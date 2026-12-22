"use client";

import { addDaysLocal, formatDateOnlyLocal } from "@/lib/date.utils";
import type { DashboardPeriod } from "@/lib/types/dashboard";

const STORAGE_KEY = "orbmetrics:last-date-filter";
const VALID_PERIODS: DashboardPeriod[] = ["1d", "yesterday", "7d", "14d", "30d"];

type StoredDateFilter =
  | {
      type: "preset";
      period: DashboardPeriod;
    }
  | {
      type: "custom";
      dateFrom: string;
      dateTo: string;
    };

function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function getPresetRange(period: DashboardPeriod): {
  dateFrom: string;
  dateTo: string;
} {
  if (period === "yesterday") {
    const yesterday = addDaysLocal(new Date(), -1);
    const s = formatDateOnlyLocal(yesterday);
    return { dateFrom: s, dateTo: s };
  }
  const today = new Date();
  const days =
    period === "1d" ? 1 : period === "7d" ? 7 : period === "14d" ? 14 : 30;
  const from = addDaysLocal(today, -(days - 1));

  return {
    dateFrom: formatDateOnlyLocal(from),
    dateTo: formatDateOnlyLocal(today),
  };
}

function inferPresetFromRange(
  dateFrom: string,
  dateTo: string,
): DashboardPeriod | null {
  for (const period of VALID_PERIODS) {
    const preset = getPresetRange(period);
    if (preset.dateFrom === dateFrom && preset.dateTo === dateTo) {
      return period;
    }
  }

  return null;
}

export function readLastDateFilter(): StoredDateFilter | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredDateFilter;
    if (parsed.type === "preset" && VALID_PERIODS.includes(parsed.period)) {
      return parsed;
    }

    if (
      parsed.type === "custom" &&
      isValidDateString(parsed.dateFrom) &&
      isValidDateString(parsed.dateTo)
    ) {
      return parsed;
    }

    return null;
  } catch {
    return null;
  }
}

export function persistLastDateFilter(params: {
  period?: DashboardPeriod;
  dateFrom?: string;
  dateTo?: string;
}): void {
  if (typeof window === "undefined") return;

  try {
    if (params.dateFrom && params.dateTo) {
      const inferredPreset = inferPresetFromRange(
        params.dateFrom,
        params.dateTo,
      );

      if (inferredPreset) {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            type: "preset",
            period: inferredPreset,
          } satisfies StoredDateFilter),
        );
        return;
      }

      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          type: "custom",
          dateFrom: params.dateFrom,
          dateTo: params.dateTo,
        } satisfies StoredDateFilter),
      );
      return;
    }

    if (params.period && VALID_PERIODS.includes(params.period)) {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          type: "preset",
          period: params.period,
        } satisfies StoredDateFilter),
      );
    }
  } catch {
    // Ignore persistence failures in private mode / blocked storage
  }
}

export function resolveDateFilterRange(filter: StoredDateFilter): {
  dateFrom: string;
  dateTo: string;
} {
  if (filter.type === "custom") {
    return {
      dateFrom: filter.dateFrom,
      dateTo: filter.dateTo,
    };
  }

  return getPresetRange(filter.period);
}

export function applyLastDateFilterToParams(
  searchParams: URLSearchParams,
  stored: StoredDateFilter,
): URLSearchParams {
  const next = new URLSearchParams(searchParams.toString());

  if (stored.type === "custom") {
    next.set("dateFrom", stored.dateFrom);
    next.set("dateTo", stored.dateTo);
    next.delete("period");
    return next;
  }

  next.set("period", stored.period);
  next.delete("dateFrom");
  next.delete("dateTo");
  return next;
}

export function hasExplicitDateFilter(params: URLSearchParams): boolean {
  const period = params.get("period");
  const dateFrom = params.get("dateFrom");
  const dateTo = params.get("dateTo");

  return (
    (!!period && (VALID_PERIODS as string[]).includes(period)) ||
    (!!dateFrom && !!dateTo)
  );
}
