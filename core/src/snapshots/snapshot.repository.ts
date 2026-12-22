import { Injectable } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import {
  differenceInDays,
  subDays,
} from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { PrismaService } from "../prisma/prisma.service";
import {
  ISnapshotRepository,
  SnapshotFilters,
  RevenueSnapshotRow,
  LifetimeRevenueByAccountRow,
  UpsertDailyRevenueData,
  UpsertDailyVisitsData,
  UpsertItemPerformanceData,
  UpsertItemSalesCostData,
  UpsertItemVisitsData,
  ItemPerformanceAggregate,
  ItemDiagnosticMetric,
  ItemCostAggregate,
  ItemSalesFinancialAggregate,
  MissingProductCostSalesAggregate,
  NO_VARIATION_SNAPSHOT_KEY,
  DailySalesByStateData,
  SalesByStateAggregate,
  SalesByStateCoverageAggregate,
} from "./interfaces/i-snapshot.repository";
import { AdsSnapshotRepository } from "./ads-snapshot.repository";
import { resolveRegisteredUnitCost, type ItemRegisteredCost } from "./item-unit-cost";
import type { DailyAdAccountRollup } from "./interfaces/i-ads-snapshot.repository";

export interface DashboardItemPerformanceRow extends ItemPerformanceAggregate {
  title: string;
  thumbnail: string;
  sku: string | null;
  price: number;
  cost: number | null;
  cmv: number;
  hasAllCostData: boolean;
  adSpend: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface DashboardItemPerformanceRangeSummary {
  cmv: number;
  visits: number;
  topItems: DashboardItemPerformanceRow[];
}

export interface DashboardItemPerformanceRangesSummary {
  current: DashboardItemPerformanceRangeSummary;
  previous: Pick<DashboardItemPerformanceRangeSummary, "cmv" | "visits">;
}

@Injectable()
export class SnapshotRepository implements ISnapshotRepository {
  constructor(
    protected readonly prisma: PrismaService,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
  ) {}

  /**
   * Retorna dados de receita resolvendo granularidade automaticamente:
   * ≤ 90 dias → diário | ≤ 365 dias → semanal | > 365 dias → mensal
   */
  async getRevenue(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<RevenueSnapshotRow[]> {
    const daysDiff = differenceInDays(filters.dateTo, filters.dateFrom);
    const accountScope = this.buildAccountScope(filters);

    if (daysDiff <= 90) {
      const rows = await this.prisma.dailyRevenueSnapshot.findMany({
        where: {
          userId,
          ...accountScope,
          date: {
            gte: filters.dateFrom,
            lte: filters.dateTo,
          },
        },
        orderBy: { date: "asc" },
      });

      return rows.map((r) => ({
        ...r,
        totalUnits: r.totalUnits ?? 0,
        returnedOrders: r.returnedOrders ?? 0,
        returnedRevenue: r.returnedRevenue ?? 0,
        visits: r.visits ?? 0,
        periodLabel: formatInTimeZone(r.date, "UTC", "dd/MM"),
      }));
    }

    if (daysDiff <= 365) {
      const rows = await this.prisma.weeklyRevenueSnapshot.findMany({
        where: {
          userId,
          ...accountScope,
          weekStart: { gte: filters.dateFrom, lte: filters.dateTo },
        },
        orderBy: { weekStart: "asc" },
      });
      return rows.map((r) => ({
        ...r,
        date: r.weekStart,
        totalUnits: r.totalUnits ?? 0,
        returnedOrders: r.returnedOrders ?? 0,
        returnedRevenue: r.returnedRevenue ?? 0,
        visits: r.visits ?? 0,
        periodLabel: formatInTimeZone(r.weekStart, "UTC", "dd/MM"),
      }));
    }

    const rows = await this.prisma.monthlyRevenueSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        monthStart: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      orderBy: { monthStart: "asc" },
    });
    return rows.map((r) => ({
      ...r,
      date: r.monthStart,
      totalUnits: r.totalUnits ?? 0,
      returnedOrders: r.returnedOrders ?? 0,
      returnedRevenue: r.returnedRevenue ?? 0,
      visits: r.visits ?? 0,
      periodLabel: formatInTimeZone(r.monthStart, "UTC", "MMM/yy"),
    }));
  }

  async getRevenueForRanges(
    userId: string,
    current: SnapshotFilters,
    previous: SnapshotFilters,
  ): Promise<{ current: RevenueSnapshotRow[]; previous: RevenueSnapshotRow[] }> {
    const daysDiff = differenceInDays(current.dateTo, current.dateFrom);
    const accountScope = this.buildAccountScope(current);
    const dateFrom = previous.dateFrom < current.dateFrom ? previous.dateFrom : current.dateFrom;
    const dateTo = previous.dateTo > current.dateTo ? previous.dateTo : current.dateTo;
    let rows: RevenueSnapshotRow[];

    if (daysDiff <= 90) {
      const data = await this.prisma.dailyRevenueSnapshot.findMany({
        where: { userId, ...accountScope, date: { gte: dateFrom, lte: dateTo } },
        orderBy: { date: "asc" },
      });
      rows = data.map((row) => ({
        ...row,
        totalUnits: row.totalUnits ?? 0,
        returnedOrders: row.returnedOrders ?? 0,
        returnedRevenue: row.returnedRevenue ?? 0,
        visits: row.visits ?? 0,
        periodLabel: formatInTimeZone(row.date, "UTC", "dd/MM"),
      }));
    } else if (daysDiff <= 365) {
      const data = await this.prisma.weeklyRevenueSnapshot.findMany({
        where: { userId, ...accountScope, weekStart: { gte: dateFrom, lte: dateTo } },
        orderBy: { weekStart: "asc" },
      });
      rows = data.map((row) => ({
        ...row,
        date: row.weekStart,
        totalUnits: row.totalUnits ?? 0,
        returnedOrders: row.returnedOrders ?? 0,
        returnedRevenue: row.returnedRevenue ?? 0,
        visits: row.visits ?? 0,
        periodLabel: formatInTimeZone(row.weekStart, "UTC", "dd/MM"),
      }));
    } else {
      const data = await this.prisma.monthlyRevenueSnapshot.findMany({
        where: { userId, ...accountScope, monthStart: { gte: dateFrom, lte: dateTo } },
        orderBy: { monthStart: "asc" },
      });
      rows = data.map((row) => ({
        ...row,
        date: row.monthStart,
        totalUnits: row.totalUnits ?? 0,
        returnedOrders: row.returnedOrders ?? 0,
        returnedRevenue: row.returnedRevenue ?? 0,
        visits: row.visits ?? 0,
        periodLabel: formatInTimeZone(row.monthStart, "UTC", "MMM/yy"),
      }));
    }
    const within = (row: RevenueSnapshotRow, range: SnapshotFilters) =>
      row.date >= range.dateFrom && row.date <= range.dateTo;
    return {
      current: rows.filter((row) => within(row, current)),
      previous: rows.filter((row) => within(row, previous)),
    };
  }

  async getDailyRevenue(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<RevenueSnapshotRow[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyRevenueSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        date: {
          gte: filters.dateFrom,
          lte: filters.dateTo,
        },
      },
      orderBy: { date: "asc" },
    });

    return rows.map((r) => ({
      ...r,
      totalUnits: r.totalUnits ?? 0,
      returnedOrders: r.returnedOrders ?? 0,
      returnedRevenue: r.returnedRevenue ?? 0,
      visits: r.visits ?? 0,
      periodLabel: formatInTimeZone(r.date, "UTC", "dd/MM"),
    }));
  }

  async getDailyRevenueForPeriods(
    userId: string,
    filters: Pick<SnapshotFilters, "marketplace" | "accountIds">,
    periods: Array<{ dateFrom: Date; dateTo: Date }>,
  ): Promise<RevenueSnapshotRow[][]> {
    if (periods.length === 0) return [];
    const dateFrom = periods.reduce(
      (earliest, period) => period.dateFrom < earliest ? period.dateFrom : earliest,
      periods[0].dateFrom,
    );
    const dateTo = periods.reduce(
      (latest, period) => period.dateTo > latest ? period.dateTo : latest,
      periods[0].dateTo,
    );
    const rows = await this.getDailyRevenue(userId, {
      ...filters,
      dateFrom,
      dateTo,
    });
    return periods.map((period) =>
      rows.filter((row) => row.date >= period.dateFrom && row.date <= period.dateTo),
    );
  }

  async getAdSpendForPeriods(
    userId: string,
    filters: Pick<SnapshotFilters, "marketplace" | "accountIds">,
    periods: Array<{ dateFrom: Date; dateTo: Date }>,
  ): Promise<number[]> {
    if (periods.length === 0) return [];
    if (filters.accountIds?.length === 0) return periods.map(() => 0);
    const dateFrom = periods.reduce(
      (earliest, period) => period.dateFrom < earliest ? period.dateFrom : earliest,
      periods[0].dateFrom,
    );
    const dateTo = periods.reduce(
      (latest, period) => period.dateTo > latest ? period.dateTo : latest,
      periods[0].dateTo,
    );
    const rows = await this.adsSnapshotRepository.getDailyAccountRollupsByUserId(
      userId,
      { ...filters, dateFrom, dateTo },
    );
    return periods.map((period) =>
      Math.round(
        rows.reduce(
          (total, row) =>
            row.date >= period.dateFrom && row.date <= period.dateTo
              ? total + row.adSpend
              : total,
          0,
        ) * 100,
      ) / 100,
    );
  }

  async getAdRollupsForPeriods(
    userId: string,
    filters: Pick<SnapshotFilters, "marketplace" | "accountIds">,
    periods: Array<{ dateFrom: Date; dateTo: Date }>,
  ): Promise<DailyAdAccountRollup[][]> {
    if (periods.length === 0) return [];
    if (filters.accountIds?.length === 0) return periods.map(() => []);
    const dateFrom = periods.reduce(
      (earliest, period) => period.dateFrom < earliest ? period.dateFrom : earliest,
      periods[0].dateFrom,
    );
    const dateTo = periods.reduce(
      (latest, period) => period.dateTo > latest ? period.dateTo : latest,
      periods[0].dateTo,
    );
    const rows = await this.adsSnapshotRepository.getDailyAccountRollupsByUserId(
      userId,
      { ...filters, dateFrom, dateTo },
    );
    return periods.map((period) =>
      rows.filter((row) => row.date >= period.dateFrom && row.date <= period.dateTo),
    );
  }

  async findLatestStatementSourceUpdatedAt(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<Date | null> {
    const accountScope = this.buildAccountScope(filters);
    const dateFilter = { gte: filters.dateFrom, lte: filters.dateTo };

    const [revenue, itemPerformance, ads, campaignAds] = await Promise.all([
      this.prisma.dailyRevenueSnapshot.aggregate({
        _max: { updatedAt: true },
        where: { userId, ...accountScope, date: dateFilter },
      }),
      this.prisma.itemPerformanceSnapshot.aggregate({
        _max: { updatedAt: true },
        where: { userId, ...accountScope, date: dateFilter },
      }),
      this.prisma.dailyAdSnapshot.aggregate({
        _max: { updatedAt: true },
        where: { userId, ...accountScope, date: dateFilter },
      }),
      this.prisma.dailyAdCampaignSnapshot.aggregate({
        _max: { updatedAt: true },
        where: { userId, ...accountScope, date: dateFilter },
      }),
    ]);

    const updatedAtValues = [
      revenue._max.updatedAt,
      itemPerformance._max.updatedAt,
      ads._max.updatedAt,
      campaignAds._max.updatedAt,
    ].filter((value): value is Date => value !== null);

    return updatedAtValues.reduce<Date | null>(
      (latest, value) =>
        latest === null || value > latest ? value : latest,
      null,
    );
  }

  async getLifetimeRevenueByAccount(
    userId: string,
    filters: Pick<SnapshotFilters, "marketplace" | "accountIds">,
  ): Promise<LifetimeRevenueByAccountRow[]> {
    const accountScope = this.buildAccountScope(filters);

    const ninetyDaysAgo = subDays(new Date(), 90);
    const oneYearAgo = subDays(new Date(), 365);

    const [dailyRows, weeklyRows, monthlyRows] = await Promise.all([
      this.prisma.dailyRevenueSnapshot.groupBy({
        by: ["marketplaceAccountId", "marketplace"],
        where: {
          userId,
          ...accountScope,
          date: { gt: ninetyDaysAgo },
        },
        _sum: { revenue: true },
      }),
      this.prisma.weeklyRevenueSnapshot.groupBy({
        by: ["marketplaceAccountId", "marketplace"],
        where: {
          userId,
          ...accountScope,
          weekStart: {
            gt: oneYearAgo,
            lte: ninetyDaysAgo,
          },
        },
        _sum: { revenue: true },
      }),
      this.prisma.monthlyRevenueSnapshot.groupBy({
        by: ["marketplaceAccountId", "marketplace"],
        where: {
          userId,
          ...accountScope,
          monthStart: { lte: oneYearAgo },
        },
        _sum: { revenue: true },
      }),
    ]);

    const totals = new Map<string, LifetimeRevenueByAccountRow>();

    for (const row of [...dailyRows, ...weeklyRows, ...monthlyRows]) {
      const revenue = row._sum.revenue ?? 0;
      const current = totals.get(row.marketplaceAccountId);
      if (current) {
        current.revenue += revenue;
      } else {
        totals.set(row.marketplaceAccountId, {
          marketplaceAccountId: row.marketplaceAccountId,
          marketplace: row.marketplace,
          revenue,
        });
      }
    }

    return Array.from(totals.values()).map((row) => ({
      ...row,
      revenue: Math.round(row.revenue * 100) / 100,
    }));
  }

  async upsertDailyRevenue(data: UpsertDailyRevenueData[]): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.dailyRevenueSnapshot.upsert({
          where: {
            marketplaceAccountId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              date: d.date,
            },
          },
          create: d,
          update: {
            revenue: d.revenue,
            orders: d.orders,
            totalUnits: d.totalUnits,
            avgTicket: d.avgTicket,
            cancelledOrders: d.cancelledOrders,
            returnedOrders: d.returnedOrders,
            returnedRevenue: d.returnedRevenue,
          },
        }),
      ),
    );
  }

  async replaceDailySalesByState(
    marketplaceAccountId: string,
    data: DailySalesByStateData[],
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.dailySalesByStateSnapshot.deleteMany({
        where: { marketplaceAccountId },
      }),
      ...(data.length > 0
        ? [this.prisma.dailySalesByStateSnapshot.createMany({ data })]
        : []),
    ]);
  }

  async getSalesByState(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<SalesByStateAggregate[]> {
    const rows = await this.prisma.dailySalesByStateSnapshot.groupBy({
      by: ["stateCode"],
      where: {
        userId,
        ...this.buildAccountScope(filters),
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      _sum: { revenue: true, orders: true, totalUnits: true },
      orderBy: { stateCode: "asc" },
    });

    return rows.map((row) => ({
      stateCode: row.stateCode,
      revenue: roundMoney(row._sum.revenue ?? 0),
      orders: row._sum.orders ?? 0,
      totalUnits: row._sum.totalUnits ?? 0,
    }));
  }

  async getSalesByStateCoverage(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<SalesByStateCoverageAggregate[]> {
    const where = {
      userId,
      ...this.buildAccountScope(filters),
      date: { gte: filters.dateFrom, lte: filters.dateTo },
    };
    const [totalRows, identifiedRows] = await Promise.all([
      this.prisma.dailyRevenueSnapshot.groupBy({
        by: ["marketplace"],
        where,
        _sum: { orders: true },
        orderBy: { marketplace: "asc" },
      }),
      this.prisma.dailySalesByStateSnapshot.groupBy({
        by: ["marketplace"],
        where,
        _sum: { orders: true },
        orderBy: { marketplace: "asc" },
      }),
    ]);
    const identifiedByMarketplace = new Map(
      identifiedRows.map((row) => [row.marketplace, row._sum.orders ?? 0]),
    );

    return totalRows.map((row) => ({
      marketplace: row.marketplace,
      totalOrders: row._sum.orders ?? 0,
      identifiedOrders: identifiedByMarketplace.get(row.marketplace) ?? 0,
    }));
  }

  async upsertDailyVisits(data: UpsertDailyVisitsData[]): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.dailyRevenueSnapshot.upsert({
          where: {
            marketplaceAccountId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              date: d.date,
            },
          },
          create: {
            marketplaceAccountId: d.marketplaceAccountId,
            userId: d.userId,
            marketplace: d.marketplace,
            date: d.date,
            revenue: 0,
            orders: 0,
            totalUnits: 0,
            avgTicket: 0,
            cancelledOrders: 0,
            returnedOrders: 0,
            returnedRevenue: 0,
            visits: d.visits,
          },
          update: {
            visits: d.visits,
          },
        }),
      ),
    );
  }

  async replaceItemPerformanceSales(
    marketplaceAccountId: string,
    data: UpsertItemPerformanceData[],
  ): Promise<void> {
    const batchSize = 250;
    await this.prisma.$transaction(
      async (tx) => {
        // Uma venda cancelada/devolvida deixa de aparecer em `data`. Sem este
        // reset, o upsert mantém para sempre a última métrica confirmada.
        await tx.itemPerformanceSnapshot.updateMany({
          where: { marketplaceAccountId },
          data: { revenue: 0, soldQty: 0 },
        });
        await tx.itemPerformanceSnapshot.updateMany({
          where: { marketplaceAccountId, ordersCount: { not: null } },
          data: { ordersCount: 0 },
        });

        for (let offset = 0; offset < data.length; offset += batchSize) {
          const batch = data.slice(offset, offset + batchSize);
          await Promise.all(
            batch.map((d) =>
              tx.itemPerformanceSnapshot.upsert({
                where: {
                  marketplaceAccountId_externalId_date: {
                    marketplaceAccountId: d.marketplaceAccountId,
                    externalId: d.externalId,
                    date: d.date,
                  },
                },
                create: d,
                update: {
                  revenue: d.revenue,
                  soldQty: d.soldQty,
                  ordersCount: d.ordersCount,
                  // Visitas possuem sync próprio e não devem ser zeradas pelo
                  // rebuild das vendas.
                },
              }),
            ),
          );
        }
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
  }

  async replaceItemSalesCosts(
    marketplaceAccountId: string,
    data: UpsertItemSalesCostData[],
  ): Promise<void> {
    const batchSize = 1_000;
    await this.prisma.$transaction(
      async (tx) => {
        await tx.itemSalesCostSnapshot.deleteMany({
          where: { marketplaceAccountId },
        });
        for (let offset = 0; offset < data.length; offset += batchSize) {
          await tx.itemSalesCostSnapshot.createMany({
            data: data.slice(offset, offset + batchSize),
            skipDuplicates: true,
          });
        }
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
  }

  /** Registered unit costs of the account's items, read at materialization time to estimate CMV. */
  async findItemRegisteredCosts(marketplaceAccountId: string): Promise<Map<string, ItemRegisteredCost>> {
    const items = await this.prisma.item.findMany({
      where: { marketplaceAccountId },
      select: { externalId: true, cost: true, variations: { select: { externalVariationId: true, cost: true } } },
    });
    return new Map(items.map((item) => [item.externalId, { cost: item.cost, variations: item.variations }]));
  }

  async getItemCostAggregates(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<Map<string, ItemCostAggregate>> {
    return this.getItemCostAggregatesInternal(userId, filters, false);
  }

  async getDailyItemCostAggregates(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<Map<string, ItemCostAggregate>> {
    return this.getItemCostAggregatesInternal(userId, filters, true);
  }

  async getItemSalesFinancialAggregates(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<Map<string, ItemSalesFinancialAggregate>> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.itemSalesCostSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      select: {
        marketplaceAccountId: true,
        externalId: true,
        marketplace: true,
        revenue: true,
        marketplaceFees: true,
        shippingCost: true,
        accountTax: true,
      },
    });

    type MutableAggregate = ItemSalesFinancialAggregate & {
      feesComplete: boolean;
      shippingComplete: boolean;
      taxComplete: boolean;
    };
    const aggregates = new Map<string, MutableAggregate>();

    for (const row of rows) {
      const key = this.itemKey(row);
      const aggregate = aggregates.get(key) ?? {
        marketplaceAccountId: row.marketplaceAccountId,
        externalId: row.externalId,
        marketplace: row.marketplace,
        revenue: 0,
        marketplaceFees: 0,
        shippingCost: 0,
        accountTax: 0,
        feesComplete: true,
        shippingComplete: true,
        taxComplete: true,
      };
      aggregate.revenue += row.revenue;
      aggregate.feesComplete &&= row.marketplaceFees !== null;
      aggregate.shippingComplete &&= row.shippingCost !== null;
      aggregate.taxComplete &&= row.accountTax !== null;
      aggregate.marketplaceFees =
        (aggregate.marketplaceFees ?? 0) + (row.marketplaceFees ?? 0);
      aggregate.shippingCost =
        (aggregate.shippingCost ?? 0) + (row.shippingCost ?? 0);
      aggregate.accountTax =
        (aggregate.accountTax ?? 0) + (row.accountTax ?? 0);
      aggregates.set(key, aggregate);
    }

    return new Map(
      [...aggregates].map(([key, aggregate]) => [
        key,
        {
          marketplaceAccountId: aggregate.marketplaceAccountId,
          externalId: aggregate.externalId,
          marketplace: aggregate.marketplace,
          revenue: roundMoney(aggregate.revenue),
          marketplaceFees: aggregate.feesComplete
            ? roundMoney(aggregate.marketplaceFees ?? 0)
            : null,
          shippingCost: aggregate.shippingComplete
            ? roundMoney(aggregate.shippingCost ?? 0)
            : null,
          accountTax: aggregate.taxComplete
            ? roundMoney(aggregate.accountTax ?? 0)
            : null,
        },
      ]),
    );
  }

  /** Protected so the customer MCP can read persisted cost estimates instead of the current Item cost. */
  protected async getItemCostAggregatesInternal(
    userId: string,
    filters: SnapshotFilters,
    byDate: boolean,
  ): Promise<Map<string, ItemCostAggregate>> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.itemSalesCostSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        date: { gte: filters.dateFrom, lte: filters.dateTo },
        soldQty: { gt: 0 },
      },
      select: {
        marketplaceAccountId: true,
        externalId: true,
        marketplace: true,
        variationKey: true,
        date: true,
        revenue: true,
        soldQty: true,
      },
    });
    if (rows.length === 0) return new Map();

    const items = await this.prisma.item.findMany({
      where: {
        userId,
        ...accountScope,
        externalId: { in: [...new Set(rows.map((row) => row.externalId))] },
      },
      select: {
        marketplaceAccountId: true,
        externalId: true,
        marketplace: true,
        cost: true,
        variations: {
          select: { externalVariationId: true, cost: true },
        },
      },
    });
    const itemByKey = new Map(items.map((item) => [this.itemKey(item), item]));
    const result = new Map<string, ItemCostAggregate>();

    for (const row of rows) {
      const itemKey = this.itemKey(row);
      const key = byDate ? `${itemKey}:${row.date.toISOString()}` : itemKey;
      const item = itemByKey.get(itemKey);
      const resolvedUnitCost = resolveRegisteredUnitCost(item, row.variationKey);
      const aggregate = result.get(key) ?? {
        marketplaceAccountId: row.marketplaceAccountId,
        externalId: row.externalId,
        marketplace: row.marketplace,
        revenue: 0,
        soldQty: 0,
        cmv: 0,
        missingSoldQty: 0,
        missingRevenue: 0,
        hasAllCostData: true,
        weightedUnitCost: null,
        date: byDate ? row.date : null,
      };
      aggregate.revenue += row.revenue;
      aggregate.soldQty += row.soldQty;
      if (resolvedUnitCost == null) {
        aggregate.missingSoldQty += row.soldQty;
        aggregate.missingRevenue += row.revenue;
        aggregate.hasAllCostData = false;
      } else {
        aggregate.cmv += resolvedUnitCost * row.soldQty;
      }
      result.set(key, aggregate);
    }

    for (const aggregate of result.values()) {
      aggregate.cmv = Math.round(aggregate.cmv * 100) / 100;
      aggregate.weightedUnitCost = aggregate.hasAllCostData && aggregate.soldQty > 0
        ? aggregate.cmv / aggregate.soldQty
        : null;
    }
    return result;
  }

  async upsertItemVisits(data: UpsertItemVisitsData[]): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.itemPerformanceSnapshot.upsert({
          where: {
            marketplaceAccountId_externalId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              externalId: d.externalId,
              date: d.date,
            },
          },
          create: {
            marketplaceAccountId: d.marketplaceAccountId,
            userId: d.userId,
            externalId: d.externalId,
            marketplace: d.marketplace,
            date: d.date,
            revenue: 0,
            soldQty: 0,
            ordersCount: 0,
            visits: d.visits,
            visitsMeasuredAt: d.measuredAt,
          },
          update: {
            visits: d.visits,
            visitsMeasuredAt: d.measuredAt,
          },
        }),
      ),
    );
    // Linhas legadas sem vendas precisam de contagem zero para compor a taxa.
    // O próximo rebuild de vendas sobrescreve esse valor se houver pedidos.
    await this.prisma.itemPerformanceSnapshot.updateMany({
      where: {
        soldQty: 0,
        ordersCount: null,
        OR: data.map((d) => ({
          marketplaceAccountId: d.marketplaceAccountId,
          externalId: d.externalId,
          date: d.date,
        })),
      },
      data: { ordersCount: 0 },
    });
  }

  async findMeasuredItemVisitDates(
    marketplaceAccountId: string,
    externalId: string,
    dateFrom: Date,
    dateTo: Date,
  ): Promise<Date[]> {
    const rows = await this.prisma.itemPerformanceSnapshot.findMany({
      where: {
        marketplaceAccountId,
        externalId,
        date: { gte: dateFrom, lte: dateTo },
        visitsMeasuredAt: { not: null },
      },
      select: { date: true },
      orderBy: { date: "asc" },
    });
    return rows.map((row) => row.date);
  }

  async getItemDiagnosticMetrics(
    userId: string,
    accountRanges: Array<{ marketplaceAccountId: string; dateFrom: Date }>,
    dateTo: Date,
  ): Promise<ItemDiagnosticMetric[]> {
    if (accountRanges.length === 0) return [];
    const cohorts = new Map<string, string[]>();
    for (const range of accountRanges) {
      const day = range.dateFrom.toISOString();
      const accounts = cohorts.get(day) ?? [];
      accounts.push(range.marketplaceAccountId);
      cohorts.set(day, accounts);
    }
    const where: Prisma.ItemPerformanceSnapshotWhereInput = {
      userId,
      marketplace: Marketplace.MERCADO_LIVRE,
      date: { lte: dateTo },
      OR: [...cohorts].map(([day, accounts]) => ({
        marketplaceAccountId: { in: accounts },
        date: { gte: new Date(day) },
      })),
    };
    const salesQuery = this.prisma.itemPerformanceSnapshot.groupBy({
      by: ["marketplaceAccountId", "externalId"],
      where,
      _sum: { soldQty: true, ordersCount: true },
      _count: { ordersCount: true },
    });
    const visitsQuery = this.prisma.itemPerformanceSnapshot.groupBy({
      by: ["marketplaceAccountId", "externalId"],
      where: { ...where, visitsMeasuredAt: { not: null } },
      _sum: { visits: true },
      _count: { visitsMeasuredAt: true },
      _max: { visitsMeasuredAt: true },
    });
    const [rows, confirmedVisits] = await this.prisma.$transaction(
      [salesQuery, visitsQuery],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const keyFor = (row: { marketplaceAccountId: string; externalId: string }) =>
      this.itemKey({ ...row, marketplace: Marketplace.MERCADO_LIVRE });
    const visitsByItem = new Map(confirmedVisits.map((row) => [keyFor(row), row]));
    return rows.map((row) => {
      const visits = visitsByItem.get(keyFor(row));
      return {
        marketplaceAccountId: row.marketplaceAccountId,
        externalId: row.externalId,
        visits: visits?._sum.visits ?? 0,
        soldQty: row._sum.soldQty ?? 0,
        ordersCount: row._sum.ordersCount,
        measuredDays: visits?._count.visitsMeasuredAt ?? 0,
        ordersMeasuredDays: row._count.ordersCount,
        measuredAt: visits?._max.visitsMeasuredAt ?? null,
      };
    });
  }

  async getTopItems(
    userId: string,
    filters: SnapshotFilters,
    limit = 10,
  ): Promise<ItemPerformanceAggregate[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.itemPerformanceSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        date: {
          gte: filters.dateFrom,
          lte: filters.dateTo,
        },
      },
    });

    // Agrupa por conta + externalId + marketplace para evitar colisões entre contas
    const map = new Map<string, ItemPerformanceAggregate>();
    for (const row of rows) {
      const key = `${row.externalId}:${row.marketplace}:${row.marketplaceAccountId}`;
      const existing = map.get(key);
      if (existing) {
        existing.revenue += row.revenue;
        existing.soldQty += row.soldQty;
        existing.visits += row.visits;
      } else {
        map.set(key, {
          userId: row.userId,
          marketplaceAccountId: row.marketplaceAccountId,
          externalId: row.externalId,
          marketplace: row.marketplace as Marketplace,
          revenue: row.revenue,
          soldQty: row.soldQty,
          visits: row.visits,
        });
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, limit);
  }

  async getAdSpendByItem(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<Map<string, number>> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyAdItemSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        // Shopee Shop GMV Max is shop-level spend. Its item report can expose
        // attributed amounts, but those must not become product-level Ads costs.
        OR: [
          { marketplace: { not: Marketplace.SHOPEE } },
          { campaignType: { not: "SHOP_GMV_MAX" } },
          { campaignType: null },
        ],
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      select: {
        itemId: true,
        marketplaceAccountId: true,
        marketplace: true,
        adSpend: true,
      },
    });

    const result = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.itemId}:${row.marketplace}:${row.marketplaceAccountId}`;
      result.set(key, Math.round(((result.get(key) ?? 0) + row.adSpend) * 100) / 100);
    }

    return result;
  }

  async getDashboardItemPerformanceForRanges(
    userId: string,
    input: {
      current: SnapshotFilters;
      previous: SnapshotFilters;
      limit: number;
    },
  ): Promise<DashboardItemPerformanceRangesSummary> {
    const rangeFrom =
      input.previous.dateFrom < input.current.dateFrom
        ? input.previous.dateFrom
        : input.current.dateFrom;
    const rangeTo =
      input.previous.dateTo > input.current.dateTo
        ? input.previous.dateTo
        : input.current.dateTo;
    const [performanceRows, adSpendByItem, currentCosts, previousCosts] = await Promise.all([
      this.prisma.itemPerformanceSnapshot.findMany({
        where: {
          userId,
          ...this.buildAccountScope(input.current),
          date: { gte: rangeFrom, lte: rangeTo },
        },
        select: {
          userId: true,
          marketplaceAccountId: true,
          externalId: true,
          marketplace: true,
          revenue: true,
          soldQty: true,
          visits: true,
          date: true,
        },
      }),
      this.getAdSpendByItem(userId, input.current),
      this.getItemCostAggregates(userId, input.current),
      this.getItemCostAggregates(userId, input.previous),
    ]);
    const currentRows = performanceRows.filter(
      (row) => row.date >= input.current.dateFrom && row.date <= input.current.dateTo,
    );
    const previousRows = performanceRows.filter(
      (row) => row.date >= input.previous.dateFrom && row.date <= input.previous.dateTo,
    );

    const externalIds = [
      ...new Set(
        [...currentRows, ...previousRows].map((row) => row.externalId),
      ),
    ];
    const items =
      externalIds.length === 0
        ? []
        : await this.prisma.item.findMany({
            where: {
              userId,
              externalId: { in: externalIds },
              ...this.buildAccountScope(input.current),
            },
            select: {
              marketplaceAccountId: true,
              externalId: true,
              marketplace: true,
              title: true,
              thumbnail: true,
              sku: true,
              price: true,
            },
          });

    const itemMap = new Map<
      string,
      {
        title: string;
        thumbnail: string | null;
        sku: string | null;
        price: number;
      }
    >();
    for (const item of items) {
      itemMap.set(
        `${item.externalId}:${item.marketplace}:${item.marketplaceAccountId}`,
        item,
      );
    }

    const current = this.summarizeDashboardItemPerformance(
      currentRows,
      itemMap,
      currentCosts,
      adSpendByItem,
      input.limit,
      true,
    );
    const previous = this.summarizeDashboardItemPerformance(
      previousRows,
      itemMap,
      previousCosts,
      new Map(),
      0,
      false,
    );

    return {
      current,
      previous: {
        cmv: previous.cmv,
        visits: previous.visits,
      },
    };
  }

  async getMissingProductCostSales(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<MissingProductCostSalesAggregate> {
    const aggregates = await this.getItemCostAggregates(userId, filters);
    let count = 0;
    let soldQty = 0;
    let revenue = 0;
    for (const aggregate of aggregates.values()) {
      if (aggregate.hasAllCostData) continue;
      count += 1;
      soldQty += aggregate.missingSoldQty;
      revenue += aggregate.missingRevenue;
    }

    return {
      count,
      soldQty,
      revenue: Math.round(revenue * 100) / 100,
    };
  }

  async sumVisits(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<number> {
    const rows = await this.getRevenue(userId, filters);
    return rows.reduce((sum, row) => sum + (row.visits ?? 0), 0);
  }

  async sumAdSpend(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<number> {
    const rows = await this.adsSnapshotRepository.getDailyAccountRollupsByUserId(
      userId,
      filters,
    );
    const total = rows.reduce((sum, row) => sum + row.adSpend, 0);
    return Math.round(total * 100) / 100;
  }

  /**
   * Migra registros diários no range `from..to` para snapshot semanal.
   * Agrega por userId + marketplace + início da semana (segunda-feira).
   */
  async migrateDailyToWeekly(from: Date, to: Date): Promise<void> {
    const rows = await this.prisma.dailyRevenueSnapshot.findMany({
      where: { date: { gte: from, lte: to } },
    });
    if (rows.length === 0) return;

    // Agrupa por marketplaceAccountId + weekStart
    const map = new Map<
      string,
      {
        marketplaceAccountId: string;
        userId: string;
        marketplace: Marketplace;
        weekStart: Date;
        revenue: number;
        orders: number;
        totalUnits: number;
        cancelledOrders: number;
        returnedOrders: number;
        returnedRevenue: number;
        visits: number;
        ids: string[];
      }
    >();

    for (const row of rows) {
      const weekStart = this.startOfUtcWeek(row.date);
      const key = `${row.marketplaceAccountId}:${weekStart.toISOString()}`;
      const existing = map.get(key);
      if (existing) {
        existing.revenue += row.revenue;
        existing.orders += row.orders;
        existing.totalUnits += row.totalUnits ?? 0;
        existing.cancelledOrders += row.cancelledOrders;
        existing.returnedOrders += row.returnedOrders ?? 0;
        existing.returnedRevenue += row.returnedRevenue ?? 0;
        existing.visits += row.visits ?? 0;
        existing.ids.push(row.id);
      } else {
        map.set(key, {
          marketplaceAccountId: row.marketplaceAccountId,
          userId: row.userId,
          marketplace: row.marketplace as Marketplace,
          weekStart,
          revenue: row.revenue,
          orders: row.orders,
          totalUnits: row.totalUnits ?? 0,
          cancelledOrders: row.cancelledOrders,
          returnedOrders: row.returnedOrders ?? 0,
          returnedRevenue: row.returnedRevenue ?? 0,
          visits: row.visits ?? 0,
          ids: [row.id],
        });
      }
    }

    // Upsert nas tabelas semanais
    await Promise.all(
      Array.from(map.values()).map(async (entry) => {
        const avgTicket = entry.orders > 0 ? entry.revenue / entry.orders : 0;
        await this.prisma.weeklyRevenueSnapshot.upsert({
          where: {
            marketplaceAccountId_weekStart: {
              marketplaceAccountId: entry.marketplaceAccountId,
              weekStart: entry.weekStart,
            },
          },
          create: {
            marketplaceAccountId: entry.marketplaceAccountId,
            userId: entry.userId,
            marketplace: entry.marketplace,
            weekStart: entry.weekStart,
            revenue: entry.revenue,
            orders: entry.orders,
            totalUnits: entry.totalUnits,
            avgTicket,
            cancelledOrders: entry.cancelledOrders,
            returnedOrders: entry.returnedOrders,
            returnedRevenue: entry.returnedRevenue,
            visits: entry.visits,
          },
          update: {
            revenue: entry.revenue,
            orders: entry.orders,
            totalUnits: entry.totalUnits,
            avgTicket,
            cancelledOrders: entry.cancelledOrders,
            returnedOrders: entry.returnedOrders,
            returnedRevenue: entry.returnedRevenue,
            visits: entry.visits,
          },
        });
      }),
    );

    // Remove diários migrados
    const allIds = Array.from(map.values()).flatMap((e) => e.ids);
    await this.prisma.dailyRevenueSnapshot.deleteMany({
      where: { id: { in: allIds } },
    });
  }

  /**
   * Migra registros semanais no range `from..to` para snapshot mensal.
   */
  async migrateWeeklyToMonthly(from: Date, to: Date): Promise<void> {
    const rows = await this.prisma.weeklyRevenueSnapshot.findMany({
      where: { weekStart: { gte: from, lte: to } },
    });
    if (rows.length === 0) return;

    const map = new Map<
      string,
      {
        marketplaceAccountId: string;
        userId: string;
        marketplace: Marketplace;
        monthStart: Date;
        revenue: number;
        orders: number;
        totalUnits: number;
        cancelledOrders: number;
        returnedOrders: number;
        returnedRevenue: number;
        visits: number;
        ids: string[];
      }
    >();

    for (const row of rows) {
      const monthStart = this.startOfUtcMonth(row.weekStart);
      const key = `${row.marketplaceAccountId}:${monthStart.toISOString()}`;
      const existing = map.get(key);
      if (existing) {
        existing.revenue += row.revenue;
        existing.orders += row.orders;
        existing.totalUnits += row.totalUnits ?? 0;
        existing.cancelledOrders += row.cancelledOrders;
        existing.returnedOrders += row.returnedOrders ?? 0;
        existing.returnedRevenue += row.returnedRevenue ?? 0;
        existing.visits += row.visits ?? 0;
        existing.ids.push(row.id);
      } else {
        map.set(key, {
          marketplaceAccountId: row.marketplaceAccountId,
          userId: row.userId,
          marketplace: row.marketplace as Marketplace,
          monthStart,
          revenue: row.revenue,
          orders: row.orders,
          totalUnits: row.totalUnits ?? 0,
          cancelledOrders: row.cancelledOrders,
          returnedOrders: row.returnedOrders ?? 0,
          returnedRevenue: row.returnedRevenue ?? 0,
          visits: row.visits ?? 0,
          ids: [row.id],
        });
      }
    }

    await Promise.all(
      Array.from(map.values()).map(async (entry) => {
        const avgTicket = entry.orders > 0 ? entry.revenue / entry.orders : 0;
        await this.prisma.monthlyRevenueSnapshot.upsert({
          where: {
            marketplaceAccountId_monthStart: {
              marketplaceAccountId: entry.marketplaceAccountId,
              monthStart: entry.monthStart,
            },
          },
          create: {
            marketplaceAccountId: entry.marketplaceAccountId,
            userId: entry.userId,
            marketplace: entry.marketplace,
            monthStart: entry.monthStart,
            revenue: entry.revenue,
            orders: entry.orders,
            totalUnits: entry.totalUnits,
            avgTicket,
            cancelledOrders: entry.cancelledOrders,
            returnedOrders: entry.returnedOrders,
            returnedRevenue: entry.returnedRevenue,
            visits: entry.visits,
          },
          update: {
            revenue: entry.revenue,
            orders: entry.orders,
            totalUnits: entry.totalUnits,
            avgTicket,
            cancelledOrders: entry.cancelledOrders,
            returnedOrders: entry.returnedOrders,
            returnedRevenue: entry.returnedRevenue,
            visits: entry.visits,
          },
        });
      }),
    );

    const allIds = Array.from(map.values()).flatMap((e) => e.ids);
    await this.prisma.weeklyRevenueSnapshot.deleteMany({
      where: { id: { in: allIds } },
    });
  }

  async deleteMonthlyOlderThan(date: Date): Promise<void> {
    await this.prisma.monthlyRevenueSnapshot.deleteMany({
      where: { monthStart: { lt: date } },
    });
  }

  /** Calcula CMV pela variação efetivamente vendida. */
  async getCmvAndTaxes(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<{
    cmv: number;
    taxes: number;
    hasAllCostData: boolean;
    missingSoldQty: number;
    missingRevenue: number;
  }> {
    const aggregates = await this.getItemCostAggregates(userId, filters);
    const cmv = Array.from(aggregates.values()).reduce(
      (total, aggregate) => total + aggregate.cmv,
      0,
    );

    return {
      cmv: Math.round(cmv * 100) / 100,
      taxes: 0,
      hasAllCostData: Array.from(aggregates.values()).every(
        (aggregate) => aggregate.hasAllCostData,
      ),
      missingSoldQty: Array.from(aggregates.values()).reduce(
        (total, aggregate) => total + aggregate.missingSoldQty,
        0,
      ),
      missingRevenue:
        Math.round(
          Array.from(aggregates.values()).reduce(
            (total, aggregate) => total + aggregate.missingRevenue,
            0,
          ) * 100,
        ) / 100,
    };
  }

  async getCmvAndTaxesForPeriods(
    userId: string,
    filters: Pick<SnapshotFilters, "marketplace" | "accountIds">,
    periods: Array<{ dateFrom: Date; dateTo: Date }>,
  ): Promise<
    Array<{
      cmv: number;
      taxes: number;
      hasAllCostData: boolean;
      missingSoldQty: number;
      missingRevenue: number;
    }>
  > {
    if (periods.length === 0) return [];
    const dateFrom = periods.reduce(
      (earliest, period) => period.dateFrom < earliest ? period.dateFrom : earliest,
      periods[0].dateFrom,
    );
    const dateTo = periods.reduce(
      (latest, period) => period.dateTo > latest ? period.dateTo : latest,
      periods[0].dateTo,
    );
    const daily = await this.getDailyItemCostAggregates(userId, {
      ...filters,
      dateFrom,
      dateTo,
    });
    const rows = Array.from(daily.values());
    return periods.map((period) => {
      const periodRows = rows.filter(
        (row) =>
          row.date && row.date >= period.dateFrom && row.date <= period.dateTo,
      );
      return {
        cmv:
          Math.round(
            periodRows.reduce((total, row) => total + row.cmv, 0) * 100,
          ) / 100,
        taxes: 0,
        hasAllCostData: periodRows.every((row) => row.hasAllCostData),
        missingSoldQty: periodRows.reduce(
          (total, row) => total + row.missingSoldQty,
          0,
        ),
        missingRevenue:
          Math.round(
            periodRows.reduce(
              (total, row) => total + row.missingRevenue,
              0,
            ) * 100,
          ) / 100,
      };
    });
  }

  private summarizeDashboardItemPerformance(
    rows: Array<{
      userId: string;
      marketplaceAccountId: string;
      externalId: string;
      marketplace: Marketplace;
      revenue: number;
      soldQty: number;
      visits: number;
    }>,
    itemMap: Map<
      string,
      {
        title: string;
        thumbnail: string | null;
        sku: string | null;
        price: number;
      }
    >,
    costMap: Map<string, ItemCostAggregate>,
    adSpendByItem: Map<string, number>,
    limit: number,
    includeTopItems: boolean,
  ): DashboardItemPerformanceRangeSummary {
    let visits = 0;
    const cmv = Array.from(costMap.values()).reduce(
      (total, aggregate) => total + aggregate.cmv,
      0,
    );
    const aggregates = new Map<string, ItemPerformanceAggregate>();

    for (const row of rows) {
      const key = `${row.externalId}:${row.marketplace}:${row.marketplaceAccountId}`;
      visits += row.visits;

      if (!includeTopItems) continue;

      const existing = aggregates.get(key);
      if (existing) {
        existing.revenue += row.revenue;
        existing.soldQty += row.soldQty;
        existing.visits += row.visits;
      } else {
        aggregates.set(key, {
          userId: row.userId,
          marketplaceAccountId: row.marketplaceAccountId,
          externalId: row.externalId,
          marketplace: row.marketplace,
          revenue: row.revenue,
          soldQty: row.soldQty,
          visits: row.visits,
        });
      }
    }

    const topItems = includeTopItems
      ? Array.from(aggregates.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, limit)
          .map((row) => {
            const key = `${row.externalId}:${row.marketplace}:${row.marketplaceAccountId}`;
            const item = itemMap.get(key);
            return {
              ...row,
              title: item?.title ?? row.externalId,
              thumbnail: item?.thumbnail ?? "",
              sku: item?.sku ?? null,
              price: item?.price ?? 0,
              cost: costMap.get(key)?.weightedUnitCost ?? null,
              cmv: costMap.get(key)?.cmv ?? 0,
              hasAllCostData: costMap.get(key)?.hasAllCostData ?? false,
              adSpend: adSpendByItem.get(key) ?? 0,
            };
          })
      : [];

    return {
      cmv: Math.round(cmv * 100) / 100,
      visits,
      topItems,
    };
  }

  protected buildAccountScope(
    filters: Pick<SnapshotFilters, "accountIds" | "marketplace">,
  ): { marketplaceAccountId?: { in: string[] }; marketplace?: Marketplace } {
    if (filters.accountIds !== undefined) {
      return { marketplaceAccountId: { in: filters.accountIds } };
    }
    if (filters.marketplace) return { marketplace: filters.marketplace };
    return {};
  }

  protected itemKey(input: {
    marketplaceAccountId: string;
    externalId: string;
    marketplace: string;
  }): string {
    return `${input.externalId}:${input.marketplace}:${input.marketplaceAccountId}`;
  }

  private startOfUtcWeek(date: Date): Date {
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    return new Date(
      Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() - daysSinceMonday,
      ),
    );
  }

  private startOfUtcMonth(date: Date): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  }

  async getRevenueForDay(
    marketplaceAccountId: string,
    date: Date,
  ): Promise<{ revenue: number; fees?: number; taxes?: number } | null> {
    const row = await this.prisma.dailyRevenueSnapshot.findUnique({
      where: {
        marketplaceAccountId_date: {
          marketplaceAccountId,
          date,
        },
      },
      select: { revenue: true },
    });
    return row ? { revenue: row.revenue } : null;
  }

  async updateDailyRevenueAds(
    marketplaceAccountId: string,
    date: Date,
    data: { adSpend: number; grossProfit: number; profitMargin: number },
  ): Promise<void> {
    await this.prisma.dailyRevenueSnapshot.update({
      where: {
        marketplaceAccountId_date: {
          marketplaceAccountId,
          date,
        },
      },
      data: {
        adSpend: data.adSpend,
        grossProfit: data.grossProfit,
        profitMargin: data.profitMargin,
      },
    });
  }
}
