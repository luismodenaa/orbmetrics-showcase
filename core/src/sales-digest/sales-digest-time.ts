/** Horários permitidos para envio do resumo (apenas hora cheia, HH:00). */

export const SALES_DIGEST_MORNING_HOUR_MIN = 5;
export const SALES_DIGEST_MORNING_HOUR_MAX = 12;
export const SALES_DIGEST_EVENING_HOUR_MIN = 17;
export const SALES_DIGEST_EVENING_HOUR_MAX = 23;

export const SALES_DIGEST_MORNING_DEFAULT = "08:00";
export const SALES_DIGEST_EVENING_DEFAULT = "20:00";

const HM_REGEX = /^(\d{2}):(\d{2})$/;

export function formatSalesDigestLocalTime(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function salesDigestMorningHourOptions(): string[] {
  const out: string[] = [];
  for (let h = SALES_DIGEST_MORNING_HOUR_MIN; h <= SALES_DIGEST_MORNING_HOUR_MAX; h++) {
    out.push(formatSalesDigestLocalTime(h));
  }
  return out;
}

export function salesDigestEveningHourOptions(): string[] {
  const out: string[] = [];
  for (let h = SALES_DIGEST_EVENING_HOUR_MIN; h <= SALES_DIGEST_EVENING_HOUR_MAX; h++) {
    out.push(formatSalesDigestLocalTime(h));
  }
  return out;
}

function parseHourMinute(hm: string): { hour: number; minute: number } | null {
  const m = HM_REGEX.exec(hm);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (Number.isNaN(hour) || Number.isNaN(minute) || hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/** Aceita apenas HH:00 com hora entre 05 e 12. */
export function isValidSalesDigestMorningLocalTime(hm: string): boolean {
  const parsed = parseHourMinute(hm);
  if (!parsed || parsed.minute !== 0) return false;
  return (
    parsed.hour >= SALES_DIGEST_MORNING_HOUR_MIN &&
    parsed.hour <= SALES_DIGEST_MORNING_HOUR_MAX
  );
}

/** Aceita apenas HH:00 com hora entre 17 e 23. */
export function isValidSalesDigestEveningLocalTime(hm: string): boolean {
  const parsed = parseHourMinute(hm);
  if (!parsed || parsed.minute !== 0) return false;
  return (
    parsed.hour >= SALES_DIGEST_EVENING_HOUR_MIN &&
    parsed.hour <= SALES_DIGEST_EVENING_HOUR_MAX
  );
}

export function normalizeSalesDigestMorningLocalTime(
  hm: string | null | undefined,
): string {
  if (hm && isValidSalesDigestMorningLocalTime(hm)) return hm;
  return SALES_DIGEST_MORNING_DEFAULT;
}

export function normalizeSalesDigestEveningLocalTime(
  hm: string | null | undefined,
): string {
  if (hm && isValidSalesDigestEveningLocalTime(hm)) return hm;
  return SALES_DIGEST_EVENING_DEFAULT;
}
