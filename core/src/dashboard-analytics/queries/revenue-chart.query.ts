import { Injectable } from "@nestjs/common";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { OrderCostsQuery } from "../../orders/order-costs.query";
import {
  DashboardFilters,
  DashboardChartPoint,
} from "../interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "../dashboard.helpers";
import type { RevenueOverviewSharedData } from "./revenue-overview.query";

type RevenueRows = Awaited<ReturnType<SnapshotRepository["getRevenue"]>>;
type AdRollups = Awaited<
  ReturnType<AdsSnapshotRepository["getDailyAccountRollupsByUserId"]>
>;

function aggregateRevenueByPeriod(rows: RevenueRows) {
  const byPeriod = new Map<
    string,
    { date: Date; periodLabel: string; revenue: number; adSpend: number }
  >();

  for (const row of rows) {
    const key = row.date.toISOString();
    const existing = byPeriod.get(key);

    if (existing) {
      existing.revenue += row.revenue;
      existing.adSpend += row.adSpend ?? 0;
      continue;
    }

    byPeriod.set(key, {
      date: row.date,
      periodLabel: row.periodLabel,
      revenue: row.revenue,
      adSpend: row.adSpend ?? 0,
    });
  }

  return Array.from(byPeriod.values()).sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
}

@Injectable()
export class RevenueChartQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly orderCosts: OrderCostsQuery,
  ) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
    shared?: RevenueOverviewSharedData,
  ): Promise<DashboardChartPoint[]> {
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    const tz = filters.timezone ?? "UTC";
    const mp = filters.marketplace as string | undefined;
    const accountIds = filters.accountIds;
    const snapshotFilters = { marketplace: filters.marketplace, dateFrom, dateTo, accountIds };

    const fallbackCosts = shared
      ? null
      : await this.orderCosts.getDashboardCostsForRanges(
          userId,
          { dateFrom, dateTo },
          { dateFrom, dateTo },
          tz,
          mp,
          accountIds,
        );
    const [rows, adRollups] = await Promise.all([
      shared?.currentRows ??
        this.snapshotRepository.getRevenue(userId, snapshotFilters),
      shared?.adRollups ??
        this.adsSnapshotRepository.getDailyAccountRollupsByUserId(
          userId,
          snapshotFilters,
        ),
    ]);
    const aggregatedRows = aggregateRevenueByPeriod(rows);
    const adSpendByPeriod = this.adSpendByPeriod(aggregatedRows, adRollups, dateTo);
    const totalCmv =
      shared?.itemPerformance.current.cmv ??
      (await this.snapshotRepository.getCmvAndTaxes(userId, snapshotFilters)).cmv;
    const totalFees = shared?.costs.current.fees ?? fallbackCosts!.current.fees;
    const totalShipping =
      shared?.costs.current.shipping ?? fallbackCosts!.current.shipping;
    const totalAccountTax =
      shared?.costs.current.accountTax ?? fallbackCosts!.current.accountTax;

    const totalRevenue = aggregatedRows.reduce((s, r) => s + r.revenue, 0);

    return aggregatedRows.map((r) => {
      // Custos distribuídos proporcionalmente à receita de cada dia/semana/mês.
      // Garante consistência: somando todos os pontos, chega-se ao mesmo total
      // do KPI de Lucro Bruto exibido nos cards.
      const ratio = totalRevenue > 0 ? r.revenue / totalRevenue : 0;

      const cmvForRow = totalCmv * ratio;
      const feesForRow = totalFees * ratio;
      const shippingForRow = totalShipping * ratio;
      const accountTaxForRow = totalAccountTax * ratio;

      const adSpendForRow = adSpendByPeriod.get(r.date.toISOString()) ?? 0;

      const profit =
        r.revenue -
        feesForRow -
        shippingForRow -
        cmvForRow -
        accountTaxForRow -
        adSpendForRow;

      return {
        date: r.periodLabel,
        revenue: r.revenue,
        profit: Math.round(Math.max(0, profit) * 100) / 100,
      };
    });
  }

  private adSpendByPeriod(
    periods: Array<{ date: Date }>,
    adRollups: AdRollups,
    dateTo: Date,
  ): Map<string, number> {
    const result = new Map<string, number>();
    if (periods.length === 0 || adRollups.length === 0) return result;

    for (let index = 0; index < periods.length; index++) {
      const current = periods[index];
      const next = periods[index + 1];
      const periodEnd = next
        ? new Date(next.date.getTime() - 1)
        : dateTo;
      const adSpend = adRollups
        .filter((rollup) => rollup.date >= current.date && rollup.date <= periodEnd)
        .reduce((sum, rollup) => sum + rollup.adSpend, 0);
      result.set(current.date.toISOString(), Math.round(adSpend * 100) / 100);
    }

    return result;
  }
}
