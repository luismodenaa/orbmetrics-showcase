import { format, subDays } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

/** Dispara quando o slot local do usuário (múltiplos de 15 min) coincide com o horário configurado. */
export function digestTimeSlotMatches(
  nowUtc: Date,
  timezone: string,
  scheduledHm: string,
): boolean {
  if (!/^\d{2}:\d{2}$/.test(scheduledHm)) return false;
  const sh = Number(scheduledHm.slice(0, 2));
  const sm = Number(scheduledHm.slice(3, 5));
  if (Number.isNaN(sh) || Number.isNaN(sm) || sh > 23 || sm > 59) return false;
  const local = toZonedTime(nowUtc, timezone);
  const slotSched = Math.floor((sh * 60 + sm) / 15);
  const slotNow = Math.floor((local.getHours() * 60 + local.getMinutes()) / 15);
  return slotSched === slotNow;
}

export function localCalendarDateKey(nowUtc: Date, timezone: string): string {
  return format(toZonedTime(nowUtc, timezone), "yyyy-MM-dd");
}

export function yesterdayLocalDateKey(nowUtc: Date, timezone: string): string {
  const localNow = toZonedTime(nowUtc, timezone);
  return format(subDays(localNow, 1), "yyyy-MM-dd");
}

export function snapshotUtcMidnightFromDayKey(dayKey: string): Date {
  return new Date(`${dayKey}T00:00:00.000Z`);
}

export function localDayUtcBounds(
  dayKey: string,
  timezone: string,
): { from: Date; to: Date } {
  return {
    from: fromZonedTime(`${dayKey}T00:00:00`, timezone),
    to: fromZonedTime(`${dayKey}T23:59:59.999`, timezone),
  };
}

/** Altera uma chave yyyy-MM-dd como data civil (UTC anchor). */
export function shiftCalendarDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
