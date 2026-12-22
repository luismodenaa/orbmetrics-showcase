import { subDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { buildDateRanges, PERIOD_DAYS } from "../shared/utils/date.utils";
import {
  DashboardFilters,
  DashboardPeriod,
} from "./interfaces/i-dashboard.service";

/**
 * Converte um identificador de período para dateFrom/dateTo.
 * Usa timezone do usuário para calcular o início/fim corretos como UTC-midnight keys.
 */
export function periodToDateRange(
  period?: DashboardPeriod,
  timezone?: string,
): {
  dateFrom: Date;
  dateTo: Date;
} {
  if (timezone) {
    const { current } = buildDateRanges(period ?? "1d", timezone);
    return current;
  }

  // Fallback sem timezone — usa UTC para garantir consistência independente do servidor
  const now = new Date();
  if (period === "yesterday") {
    const yesterday = formatInTimeZone(subDays(now, 1), "UTC", "yyyy-MM-dd");
    return {
      dateFrom: new Date(yesterday + "T00:00:00.000Z"),
      dateTo: new Date(yesterday + "T23:59:59.999Z"),
    };
  }
  const days = PERIOD_DAYS[period ?? "1d"] ?? 1;
  return {
    dateFrom: new Date(
      formatInTimeZone(subDays(now, days - 1), "UTC", "yyyy-MM-dd") +
        "T00:00:00.000Z",
    ),
    dateTo: new Date(
      formatInTimeZone(now, "UTC", "yyyy-MM-dd") + "T23:59:59.999Z",
    ),
  };
}

/**
 * Resolve o range de datas a partir dos filtros.
 * Se dateFrom/dateTo estiverem presentes, usa-os diretamente.
 * Caso contrário, converte o period para datas com timezone.
 */
export function resolveFiltersDateRange(filters: DashboardFilters): {
  dateFrom: Date;
  dateTo: Date;
} {
  if (filters.dateFrom && filters.dateTo) {
    // ISO date-only strings (ex: "2025-01-01") são UTC midnight por spec ES2015
    const dateFrom = new Date(filters.dateFrom + "T00:00:00.000Z");
    const dateTo = new Date(filters.dateTo + "T23:59:59.999Z");
    return { dateFrom, dateTo };
  }
  return periodToDateRange(filters.period, filters.timezone);
}

/**
 * Converte as chaves civis do dashboard em instantes UTC reais para consultar
 * eventos transacionais. Não reutilize UTC-midnight de snapshots como bound.
 */
export function resolveEventFiltersDateRange(filters: DashboardFilters): {
  dateFrom: Date;
  dateTo: Date;
} {
  const timezone = filters.timezone ?? "America/Sao_Paulo";
  const snapshotRange = resolveFiltersDateRange(filters);
  const fromKey = snapshotRange.dateFrom.toISOString().slice(0, 10);
  const toKey = snapshotRange.dateTo.toISOString().slice(0, 10);
  return {
    dateFrom: fromZonedTime(`${fromKey}T00:00:00`, timezone),
    dateTo: fromZonedTime(`${toKey}T23:59:59.999`, timezone),
  };
}

/**
 * Retorna o range do período *anterior* de mesmo tamanho.
 * Ex: se dateFrom=20 dias atrás, retorna de 40 a 21 dias atrás.
 */
export function previousPeriodRange(
  dateFrom: Date,
  dateTo: Date,
): {
  dateFrom: Date;
  dateTo: Date;
} {
  const daysDiff = Math.round(
    (dateTo.getTime() - dateFrom.getTime()) / (1000 * 60 * 60 * 24),
  );
  return {
    dateFrom: subDays(dateFrom, daysDiff),
    dateTo: subDays(dateTo, daysDiff),
  };
}

/** Calcula variação percentual entre dois valores (evita divisão por zero). */
export function calcDelta(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
