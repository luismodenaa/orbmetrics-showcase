import { subDays, parseISO, format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

export const PERIOD_DAYS: Record<string, number> = {
  "1d": 1,
  "7d": 7,
  "14d": 14,
  "30d": 30,
};

export interface DateRange {
  dateFrom: Date;
  dateTo: Date;
}

/**
 * Calcula o período atual e anterior com base no timezone do usuário.
 * Retorna datas como UTC-midnight date keys — convenção dos snapshots:
 *   "2026-03-15" no timezone do usuário → 2026-03-15T00:00:00.000Z (dateFrom)
 *   "2026-03-15" no timezone do usuário → 2026-03-15T23:59:59.999Z (dateTo)
 *
 * Exemplo para filtro '7d' com 'America/Sao_Paulo' (hoje = 2026-03-15):
 *   atual:    2026-03-09T00:00:00Z → 2026-03-15T23:59:59.999Z
 *   anterior: 2026-03-02T00:00:00Z → 2026-03-08T23:59:59.999Z
 */
export function buildDateRanges(
  period: string,
  userTimezone: string,
): { current: DateRange; previous: DateRange } {
  const days = PERIOD_DAYS[period] ?? 30;

  // Data/hora atual no timezone do usuário
  const nowInUserTz = toZonedTime(new Date(), userTimezone);

  // Converte uma data (no tz do usuário) para chave UTC-midnight do snapshot
  // Ex: "2026-03-09" em BRT → 2026-03-09T00:00:00.000Z
  const toStartKey = (d: Date): Date =>
    new Date(format(d, "yyyy-MM-dd") + "T00:00:00.000Z");

  // Converte uma data para o fim do dia UTC do mesmo key
  // Ex: "2026-03-15" em BRT → 2026-03-15T23:59:59.999Z
  const toEndKey = (d: Date): Date =>
    new Date(format(d, "yyyy-MM-dd") + "T23:59:59.999Z");

  if (period === "yesterday") {
    const yesterday = subDays(nowInUserTz, 1);
    const dayBefore = subDays(nowInUserTz, 2);
    return {
      current: { dateFrom: toStartKey(yesterday), dateTo: toEndKey(yesterday) },
      previous: { dateFrom: toStartKey(dayBefore), dateTo: toEndKey(dayBefore) },
    };
  }

  return {
    current: {
      dateFrom: toStartKey(subDays(nowInUserTz, days - 1)),
      dateTo: toEndKey(nowInUserTz),
    },
    previous: {
      dateFrom: toStartKey(subDays(nowInUserTz, days * 2 - 1)),
      dateTo: toEndKey(subDays(nowInUserTz, days)),
    },
  };
}

/**
 * Parseia uma data da API do ML (com offset local) para UTC.
 * "2026-03-15T17:00:48.000-0300" → Date UTC
 */
export function parseMLDate(mlDateString: string): Date {
  return parseISO(mlDateString); // date-fns parseISO respeita o offset
}
