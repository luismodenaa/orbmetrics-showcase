/** Espelha `core/src/sales-digest/sales-digest-time.ts` para o client web. */

export const SALES_DIGEST_MORNING_DEFAULT = "08:00";
export const SALES_DIGEST_EVENING_DEFAULT = "20:00";

const MORNING_HOURS = [5, 6, 7, 8, 9, 10, 11, 12] as const;
const EVENING_HOURS = [17, 18, 19, 20, 21, 22, 23] as const;

function formatHour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

export const SALES_DIGEST_MORNING_TIME_OPTIONS = MORNING_HOURS.map((h) => ({
  value: formatHour(h),
  label: `${h}h`,
}));

export const SALES_DIGEST_EVENING_TIME_OPTIONS = EVENING_HOURS.map((h) => ({
  value: formatHour(h),
  label: `${h}h`,
}));

const MORNING_SET = new Set(SALES_DIGEST_MORNING_TIME_OPTIONS.map((o) => o.value));
const EVENING_SET = new Set(SALES_DIGEST_EVENING_TIME_OPTIONS.map((o) => o.value));

export function normalizeMorningDigestTime(value: string | null | undefined): string {
  if (value && MORNING_SET.has(value)) return value;
  return SALES_DIGEST_MORNING_DEFAULT;
}

export function normalizeEveningDigestTime(value: string | null | undefined): string {
  if (value && EVENING_SET.has(value)) return value;
  return SALES_DIGEST_EVENING_DEFAULT;
}
