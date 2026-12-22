import { Injectable } from "@nestjs/common";
import { SnapshotRepository } from "@orbmetrics/core";
import { formatInTimeZone } from "date-fns-tz";
import { DashboardFilters, RevenueForecastResult } from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";

type ForecastAccount = {
  id: string;
  marketplace: string;
  sellerName: string | null;
  externalId: string;
};

const dayKey = (date: Date): string => date.toISOString().slice(0, 10);
const keyDate = (key: string): Date => new Date(`${key}T00:00:00.000Z`);
const addDaysKey = (key: string, amount: number): string =>
  dayKey(new Date(keyDate(key).getTime() + amount * 86_400_000));
const daysBetweenKeys = (from: string, to: string): number =>
  Math.round((keyDate(to).getTime() - keyDate(from).getTime()) / 86_400_000);
const roundMoney = (value: number): number => Math.round(value * 100) / 100;

@Injectable()
export class RevenueForecastQuery {
  constructor(private readonly snapshots: SnapshotRepository) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
    accounts: ForecastAccount[],
    now = new Date(),
  ): Promise<RevenueForecastResult> {
    const timezone = filters.timezone ?? "America/Sao_Paulo";
    const today = formatInTimeZone(now, timezone, "yyyy-MM-dd");
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthEnd = dayKey(new Date(Date.UTC(
      Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0,
    )));
    const remainingDays = daysBetweenKeys(today, monthEnd);
    const sampleTo = addDaysKey(today, -1);
    const sampleFrom = addDaysKey(sampleTo, -6);
    const sampleDays = 7;
    const accountIds = accounts.map((account) => account.id);

    const empty = (status: RevenueForecastResult["status"]): RevenueForecastResult => ({
      status,
      asOfDate: today,
      monthStart,
      monthEnd,
      sampleFrom,
      sampleTo,
      sampleDays,
      remainingDays,
      realized: 0,
      sampleRevenue: 0,
      dailyAverage: 0,
      projectedRemaining: 0,
      projectedTotal: 0,
      channels: [],
      chart: [],
    });

    if (accountIds.length === 0) return empty("no_accounts");
    const from = sampleFrom < monthStart ? sampleFrom : monthStart;
    const rows = await this.snapshots.getDailyRevenue(userId, {
      dateFrom: keyDate(from),
      dateTo: new Date(`${today}T23:59:59.999Z`),
      accountIds,
    });
    const sampleByAccount = new Map<string, number>();
    const monthByAccount = new Map<string, number>();
    const monthByDay = new Map<string, number>();

    for (const row of rows) {
      const date = dayKey(row.date);
      if (date >= sampleFrom && date <= sampleTo) {
        sampleByAccount.set(row.marketplaceAccountId,
          (sampleByAccount.get(row.marketplaceAccountId) ?? 0) + row.revenue);
      }
      if (date >= monthStart) {
        monthByAccount.set(row.marketplaceAccountId,
          (monthByAccount.get(row.marketplaceAccountId) ?? 0) + row.revenue);
        monthByDay.set(date, (monthByDay.get(date) ?? 0) + row.revenue);
      }
    }

    const sampleRevenue = Array.from(sampleByAccount.values()).reduce((sum, value) => sum + value, 0);
    const realized = Array.from(monthByAccount.values()).reduce((sum, value) => sum + value, 0);
    const dailyAverage = sampleRevenue / sampleDays;
    const channels = accounts.map((account) => {
      const accountRealized = monthByAccount.get(account.id) ?? 0;
      const accountAverage = (sampleByAccount.get(account.id) ?? 0) / sampleDays;
      return {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        label: account.sellerName?.trim() || `Conta ${account.externalId}`,
        realized: roundMoney(accountRealized),
        projectedTotal: roundMoney(accountRealized + accountAverage * remainingDays),
      };
    }).sort((a, b) => b.projectedTotal - a.projectedTotal);
    const projectedTotal = roundMoney(channels.reduce((sum, channel) => sum + channel.projectedTotal, 0));
    const realizedAmount = roundMoney(realized);

    const chart: RevenueForecastResult["chart"] = [];
    let cumulative = 0;
    for (let key = monthStart; key <= monthEnd; key = addDaysKey(key, 1)) {
      if (key <= today) {
        cumulative += monthByDay.get(key) ?? 0;
        chart.push({ date: key, actual: roundMoney(cumulative), projected: key === today ? roundMoney(realized) : null });
      } else {
        const daysAhead = daysBetweenKeys(today, key);
        const projected = accounts.reduce((sum, account) => {
          const accountRevenue = monthByAccount.get(account.id) ?? 0;
          const accountAverage = (sampleByAccount.get(account.id) ?? 0) / sampleDays;
          return sum + roundMoney(accountRevenue + accountAverage * daysAhead);
        }, 0);
        chart.push({ date: key, actual: null, projected: roundMoney(projected) });
      }
    }

    return {
      status: sampleRevenue > 0 || remainingDays === 0 ? "ready" : "no_sales",
      asOfDate: today,
      monthStart,
      monthEnd,
      sampleFrom,
      sampleTo,
      sampleDays,
      remainingDays,
      realized: realizedAmount,
      sampleRevenue: roundMoney(sampleRevenue),
      dailyAverage: roundMoney(dailyAverage),
      projectedRemaining: roundMoney(projectedTotal - realizedAmount),
      projectedTotal,
      channels,
      chart,
    };
  }
}
