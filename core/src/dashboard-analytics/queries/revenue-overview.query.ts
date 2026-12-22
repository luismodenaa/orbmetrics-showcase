import { Injectable } from "@nestjs/common";
import { OrderCostsQuery } from "../../orders/order-costs.query";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import {
  DashboardFilters,
  DashboardSummary,
} from "../interfaces/i-dashboard.service";
import {
  resolveFiltersDateRange,
  previousPeriodRange,
  calcDelta,
} from "../dashboard.helpers";
import { contributionProfit as contributionProfitOf, marginPercent } from "../profit.formulas";

type RevenueRows = Awaited<ReturnType<SnapshotRepository["getRevenue"]>>;
type ItemPerformanceRanges = Awaited<
  ReturnType<SnapshotRepository["getDashboardItemPerformanceForRanges"]>
>;
type CostRanges = Awaited<
  ReturnType<OrderCostsQuery["getDashboardCostsForRanges"]>
>;
type AdRollupRanges = Awaited<
  ReturnType<SnapshotRepository["getAdRollupsForPeriods"]>
>;

export interface RevenueOverviewSharedData {
  dateFrom: Date;
  dateTo: Date;
  previous: { dateFrom: Date; dateTo: Date };
  currentRows: RevenueRows;
  previousRows: RevenueRows;
  itemPerformance: ItemPerformanceRanges;
  costs: CostRanges;
  adSpend: number;
  previousAdSpend: number;
  adRollups: AdRollupRanges[0];
}

export interface RevenueOverviewExecutionResult {
  summary: DashboardSummary;
  shared: RevenueOverviewSharedData;
}

@Injectable()
export class RevenueOverviewQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderCosts: OrderCostsQuery,
  ) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardSummary> {
    const result = await this.executeWithSharedData(userId, filters);
    return result.summary;
  }

  async executeWithSharedData(
    userId: string,
    filters: DashboardFilters,
  ): Promise<RevenueOverviewExecutionResult> {
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    const prev = previousPeriodRange(dateFrom, dateTo);
    const tz = filters.timezone ?? "UTC";
    const mp = filters.marketplace as string | undefined;

    const accountIds = filters.accountIds;
    const baseFilter = { marketplace: filters.marketplace, dateFrom, dateTo, accountIds };
    const prevFilter = { marketplace: filters.marketplace, ...prev, accountIds };

    const [revenueRanges, itemPerformance, costs, adRollupRanges] = await Promise.all([
      this.snapshotRepository.getRevenueForRanges(userId, baseFilter, prevFilter),
      this.snapshotRepository.getDashboardItemPerformanceForRanges(userId, {
        current: baseFilter,
        previous: prevFilter,
        limit: 100,
      }),
      this.orderCosts.getDashboardCostsForRanges(
        userId,
        { dateFrom, dateTo },
        prev,
        tz,
        mp,
        accountIds,
      ),
      this.snapshotRepository.getAdRollupsForPeriods(
        userId,
        { marketplace: filters.marketplace, accountIds },
        [
          { dateFrom, dateTo },
          prev,
        ],
      ),
    ]);
    const currentRows = revenueRanges.current;
    const prevRows = revenueRanges.previous;
    const [adRollups, previousAdRollups] = adRollupRanges;
    const adSpend = Math.round(
      adRollups.reduce((sum, row) => sum + row.adSpend, 0) * 100,
    ) / 100;
    const prevAdSpend = Math.round(
      previousAdRollups.reduce((sum, row) => sum + row.adSpend, 0) * 100,
    ) / 100;

    // ── Agrega período atual (snapshots) ─────────────────────────────────────
    const totalRevenue = currentRows.reduce((s, r) => s + r.revenue, 0);
    const totalOrders = currentRows.reduce((s, r) => s + r.orders, 0);
    const cancelledOrders = currentRows.reduce((s, r) => s + r.cancelledOrders, 0);
    const returnedOrders = currentRows.reduce((s, r) => s + r.returnedOrders, 0);
    const returnedRevenue = currentRows.reduce((s, r) => s + r.returnedRevenue, 0);
    const totalUnits = currentRows.reduce((s, r) => s + (r.totalUnits ?? 0), 0);
    const avgTicket = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    // ── Agrega período anterior (snapshots) ───────────────────────────────────
    const prevRevenue = prevRows.reduce((s, r) => s + r.revenue, 0);
    const prevOrders = prevRows.reduce((s, r) => s + r.orders, 0);
    const prevUnits = prevRows.reduce((s, r) => s + (r.totalUnits ?? 0), 0);
    const prevAvgTicket = prevOrders > 0 ? prevRevenue / prevOrders : 0;

    // ── CMV real — resolvido pelo snapshot diário de vendas por variação ──
    const { cmv } = itemPerformance.current;
    const { cmv: prevCmv } = itemPerformance.previous;
    const totalVisits = currentRows.reduce((s, r) => s + (r.visits ?? 0), 0);
    const prevVisits = prevRows.reduce((s, r) => s + (r.visits ?? 0), 0);
    const {
      fees,
      shipping: shippingCosts,
      accountTax,
    } = costs.current;
    const {
      fees: prevFees,
      shipping: prevShippingCosts,
      accountTax: prevAccountTax,
    } = costs.previous;

    // ── Resultado ─────────────────────────────────────────────────────────────
    const contributionProfit = contributionProfitOf(
      totalRevenue,
      fees,
      shippingCosts,
      cmv,
      accountTax,
    );
    const contributionMargin = marginPercent(contributionProfit, totalRevenue);
    const netProfitAfterAds = contributionProfit - adSpend;
    const netMarginAfterAds =
      totalRevenue > 0 ? (netProfitAfterAds / totalRevenue) * 100 : 0;
    const grossProfit = netProfitAfterAds;
    const profitMargin = netMarginAfterAds;
    const conversionRate = totalVisits > 0 ? (totalOrders / totalVisits) * 100 : 0;

    const prevContributionProfit = contributionProfitOf(
      prevRevenue,
      prevFees,
      prevShippingCosts,
      prevCmv,
      prevAccountTax,
    );
    const prevContributionMargin =
      prevRevenue > 0 ? (prevContributionProfit / prevRevenue) * 100 : 0;
    const prevNetProfitAfterAds = prevContributionProfit - prevAdSpend;
    const prevNetMarginAfterAds =
      prevRevenue > 0 ? (prevNetProfitAfterAds / prevRevenue) * 100 : 0;
    const prevGrossProfit = prevNetProfitAfterAds;
    const prevProfitMargin = prevNetMarginAfterAds;
    const prevConversionRate = prevVisits > 0 ? (prevOrders / prevVisits) * 100 : 0;

    const summary = {
      totalRevenue,
      totalRevenueDelta: calcDelta(totalRevenue, prevRevenue),
      totalOrders,
      totalOrdersDelta: calcDelta(totalOrders, prevOrders),
      cancelledOrders,
      returnedOrders,
      returnedRevenue,
      refundedOrders: returnedOrders,
      totalUnits,
      totalUnitsDelta: calcDelta(totalUnits, prevUnits),
      avgTicket,
      avgTicketDelta: calcDelta(avgTicket, prevAvgTicket),
      taxes: accountTax,
      taxesDelta: calcDelta(accountTax, prevAccountTax),
      fees,
      feesDelta: calcDelta(fees, prevFees),
      shippingCosts,
      shippingCostsDelta: calcDelta(shippingCosts, prevShippingCosts),
      adSpend,
      adSpendDelta: calcDelta(adSpend, prevAdSpend),
      cmv,
      cmvDelta: calcDelta(cmv, prevCmv),
      contributionProfit,
      contributionProfitDelta: calcDelta(
        contributionProfit,
        prevContributionProfit,
      ),
      contributionMargin,
      contributionMarginDelta: calcDelta(
        contributionMargin,
        prevContributionMargin,
      ),
      netProfitAfterAds,
      netProfitAfterAdsDelta: calcDelta(
        netProfitAfterAds,
        prevNetProfitAfterAds,
      ),
      netMarginAfterAds,
      netMarginAfterAdsDelta: calcDelta(
        netMarginAfterAds,
        prevNetMarginAfterAds,
      ),
      grossProfit,
      grossProfitDelta: calcDelta(grossProfit, prevGrossProfit),
      profitMargin,
      profitMarginDelta: calcDelta(profitMargin, prevProfitMargin),
      conversionRate,
      conversionRateDelta: calcDelta(conversionRate, prevConversionRate),
      totalVisits,
      totalVisitsDelta: calcDelta(totalVisits, prevVisits),
    };

    return {
      summary,
      shared: {
        dateFrom,
        dateTo,
        previous: prev,
        currentRows,
        previousRows: prevRows,
        itemPerformance,
        costs,
        adSpend,
        previousAdSpend: prevAdSpend,
        adRollups,
      },
    };
  }
}
