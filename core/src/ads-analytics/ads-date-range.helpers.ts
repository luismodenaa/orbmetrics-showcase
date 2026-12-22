import { BadRequestException } from "@nestjs/common";
import { subDays, format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import type { AdsFilters } from "./interfaces/i-ads.service";
import type { DashboardPeriod } from "../dashboard-analytics/interfaces/i-dashboard.service";

const ADS_PERIOD_DAYS: Record<DashboardPeriod, number> = {
  "1d": 1,
  yesterday: 1,
  "7d": 7,
  "14d": 14,
  "30d": 30,
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export function resolveAdsFiltersDateRange(filters: AdsFilters): {
  dateFrom: Date;
  dateTo: Date;
} {
  const timezone = filters.timezone ?? "America/Sao_Paulo";
  const maxDateKey = resolveYesterdayKey(timezone);

  if (filters.dateFrom || filters.dateTo) {
    if (!filters.dateFrom || !filters.dateTo) {
      throw new BadRequestException("Informe dateFrom e dateTo para filtrar publicidade.");
    }
    if (!isDateOnly(filters.dateFrom) || !isDateOnly(filters.dateTo)) {
      throw new BadRequestException("Datas de publicidade devem usar o formato YYYY-MM-DD.");
    }
    if (filters.dateFrom > filters.dateTo) {
      throw new BadRequestException("dateFrom deve ser anterior ou igual a dateTo.");
    }
    if (filters.dateTo > maxDateKey) {
      throw new BadRequestException("Publicidade mostra dados consolidados até ontem.");
    }

    const dateFrom = toStartKey(filters.dateFrom);
    const dateTo = toEndKey(filters.dateTo);
    // Ads usa UTC-midnight keys como rótulos de dias civis. Calcular a
    // distância pelos timestamps dessas keys evita depender do timezone do
    // host (differenceInCalendarDays reinterpretaria as keys como datas locais).
    const dateToStart = toStartKey(filters.dateTo);
    const inclusiveDays =
      (dateToStart.getTime() - dateFrom.getTime()) / MILLISECONDS_PER_DAY + 1;
    if (inclusiveDays > 90) {
      throw new BadRequestException("O período máximo para publicidade é de 90 dias.");
    }

    return { dateFrom, dateTo };
  }

  const period = filters.period ?? "30d";
  const days = ADS_PERIOD_DAYS[period] ?? 30;
  const dateTo = toDateOnly(resolveYesterdayInTimezone(timezone));
  const dateFrom = toDateOnly(subDays(resolveYesterdayInTimezone(timezone), days - 1));

  return {
    dateFrom: toStartKey(dateFrom),
    dateTo: toEndKey(dateTo),
  };
}

function resolveYesterdayInTimezone(timezone: string): Date {
  return subDays(toZonedTime(new Date(), timezone), 1);
}

function resolveYesterdayKey(timezone: string): string {
  return toDateOnly(resolveYesterdayInTimezone(timezone));
}

function toDateOnly(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function toStartKey(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function toEndKey(date: string): Date {
  return new Date(`${date}T23:59:59.999Z`);
}

function isDateOnly(value: string): boolean {
  return DATE_ONLY_PATTERN.test(value);
}
