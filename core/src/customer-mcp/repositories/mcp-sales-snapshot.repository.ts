import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  IMcpSalesSnapshotRepository,
  McpDailySalesRow,
  McpItemIdentity,
  McpCostEstimateWindow,
  McpCostUniverse,
  McpItemProfitRow,
  McpItemQuantityRow,
  McpItemRevenueRow,
  McpItemSnapshotCoverage,
  McpSalesSnapshotScope,
} from "../interfaces/i-mcp-sales-snapshot.repository";

/** Upper bound of days x accounts the tools can request (90 days x 20 accounts). */
const MAX_DAILY_ROWS = 1_800;

/** Snapshot-only sales reads: no Order, Item-price or cost table is a metric source here. */
@Injectable()
export class McpSalesSnapshotRepository implements IMcpSalesSnapshotRepository {
  constructor(private readonly prisma: PrismaService) {}

  private where(scope: McpSalesSnapshotScope) {
    return {
      userId: scope.ownerId,
      marketplaceAccountId: { in: scope.accountIds },
      date: { gte: scope.dateFrom, lte: scope.dateTo },
    };
  }

  findDailyRows(scope: McpSalesSnapshotScope): Promise<McpDailySalesRow[]> {
    return this.prisma.dailyRevenueSnapshot.findMany({
      where: this.where(scope),
      select: {
        marketplaceAccountId: true,
        date: true,
        revenue: true,
        returnedRevenue: true,
        orders: true,
        totalUnits: true,
        cancelledOrders: true,
        returnedOrders: true,
        updatedAt: true,
      },
      orderBy: [{ date: "asc" }, { marketplaceAccountId: "asc" }],
      take: MAX_DAILY_ROWS,
    });
  }

  async topItemsByQuantity(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemQuantityRow[]> {
    const groups = await this.prisma.itemPerformanceSnapshot.groupBy({
      by: ["marketplaceAccountId", "externalId", "marketplace"],
      where: this.where(scope),
      _sum: { soldQty: true },
      having: { soldQty: { _sum: { gt: 0 } } },
      orderBy: [{ _sum: { soldQty: "desc" } }, { externalId: "asc" }, { marketplaceAccountId: "asc" }],
      take: limit,
    });
    return groups.map((group) => ({
      marketplaceAccountId: group.marketplaceAccountId,
      externalId: group.externalId,
      marketplace: group.marketplace,
      soldQty: group._sum.soldQty ?? 0,
    }));
  }

  async topItemsByRevenue(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemRevenueRow[]> {
    const groups = await this.prisma.itemPerformanceSnapshot.groupBy({
      by: ["marketplaceAccountId", "externalId", "marketplace"],
      where: this.where(scope),
      _sum: { revenue: true, soldQty: true },
      having: { revenue: { _sum: { gt: 0 } } },
      orderBy: [{ _sum: { revenue: "desc" } }, { externalId: "asc" }, { marketplaceAccountId: "asc" }],
      take: limit,
    });
    return groups.map((group) => ({
      marketplaceAccountId: group.marketplaceAccountId,
      externalId: group.externalId,
      marketplace: group.marketplace,
      soldQty: group._sum.soldQty ?? 0,
      revenue: group._sum.revenue ?? 0,
    }));
  }

  private costWhere(scope: McpSalesSnapshotScope) {
    // A row where nothing was sold is neutral for every cost component.
    return { ...this.where(scope), NOT: { revenue: 0, soldQty: 0 } };
  }

  async costUniverse(scope: McpSalesSnapshotScope): Promise<McpCostUniverse> {
    const universe = this.costWhere(scope);
    const [totals, bases, accounts] = await Promise.all([
      this.prisma.itemSalesCostSnapshot.aggregate({
        where: universe,
        _count: { _all: true, marketplaceFees: true, shippingCost: true, accountTax: true, estimatedCmv: true, contributionProfit: true },
        _sum: { revenue: true, marketplaceFees: true, shippingCost: true, accountTax: true, estimatedCmv: true, contributionProfit: true },
        _min: { cmvComputedAt: true },
        _max: { cmvComputedAt: true, date: true, updatedAt: true },
      }),
      this.prisma.itemSalesCostSnapshot.groupBy({ by: ["cmvBasis"], where: { ...universe, cmvBasis: { not: null } } }),
      this.prisma.itemSalesCostSnapshot.groupBy({ by: ["marketplaceAccountId"], where: universe }),
    ]);
    return {
      rows: totals._count._all,
      accountsWithData: accounts.length,
      sums: {
        revenue: totals._sum.revenue ?? 0,
        fees: totals._sum.marketplaceFees ?? 0,
        shipping: totals._sum.shippingCost ?? 0,
        accountTax: totals._sum.accountTax ?? 0,
        estimatedCmv: totals._sum.estimatedCmv ?? 0,
        contributionProfit: totals._sum.contributionProfit ?? 0,
      },
      known: {
        fees: totals._count.marketplaceFees,
        shipping: totals._count.shippingCost,
        accountTax: totals._count.accountTax,
        estimatedCmv: totals._count.estimatedCmv,
        contributionProfit: totals._count.contributionProfit,
      },
      cmvBases: bases.flatMap((group) => (group.cmvBasis ? [group.cmvBasis] : [])),
      cmvComputedAtFrom: totals._min.cmvComputedAt,
      cmvComputedAtTo: totals._max.cmvComputedAt,
      dataThrough: totals._max.date,
      updatedAt: totals._max.updatedAt,
    };
  }

  async costEstimateWindow(scope: McpSalesSnapshotScope): Promise<McpCostEstimateWindow> {
    const universe = this.costWhere(scope);
    const [totals, bases] = await Promise.all([
      this.prisma.itemSalesCostSnapshot.aggregate({
        where: universe,
        _count: { _all: true, estimatedCmv: true, cmvBasis: true, cmvComputedAt: true },
        _min: { cmvComputedAt: true },
        _max: { cmvComputedAt: true },
      }),
      this.prisma.itemSalesCostSnapshot.groupBy({ by: ["cmvBasis"], where: { ...universe, cmvBasis: { not: null } } }),
    ]);
    return {
      rows: totals._count._all,
      withEstimate: totals._count.estimatedCmv,
      withBasis: totals._count.cmvBasis,
      withComputedAt: totals._count.cmvComputedAt,
      bases: bases.flatMap((group) => (group.cmvBasis ? [group.cmvBasis] : [])),
      computedAtFrom: totals._min.cmvComputedAt,
      computedAtTo: totals._max.cmvComputedAt,
    };
  }

  async topItemsByProfit(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemProfitRow[]> {
    const groups = await this.prisma.itemSalesCostSnapshot.groupBy({
      by: ["marketplaceAccountId", "externalId", "marketplace"],
      where: this.costWhere(scope),
      _sum: { contributionProfit: true, revenue: true, soldQty: true },
      orderBy: [{ _sum: { contributionProfit: "desc" } }, { externalId: "asc" }, { marketplaceAccountId: "asc" }],
      take: limit,
    });
    return groups.map((group) => ({
      marketplaceAccountId: group.marketplaceAccountId,
      externalId: group.externalId,
      marketplace: group.marketplace,
      soldQty: group._sum.soldQty ?? 0,
      revenue: group._sum.revenue ?? 0,
      contributionProfit: group._sum.contributionProfit ?? 0,
    }));
  }

  async itemSnapshotCoverage(scope: McpSalesSnapshotScope): Promise<McpItemSnapshotCoverage> {
    const groups = await this.prisma.itemPerformanceSnapshot.groupBy({
      by: ["marketplaceAccountId"],
      where: this.where(scope),
      _max: { date: true, updatedAt: true },
    });
    const dates = groups.flatMap((group) => (group._max.date ? [group._max.date] : []));
    const updates = groups.flatMap((group) => (group._max.updatedAt ? [group._max.updatedAt] : []));
    const latest = (values: Date[]) => (values.length > 0 ? new Date(Math.max(...values.map((v) => v.getTime()))) : null);
    return { accountsWithData: groups.length, dataThrough: latest(dates), updatedAt: latest(updates) };
  }

  findItemIdentities(
    ownerId: string,
    items: Array<{ marketplaceAccountId: string; externalId: string }>,
  ): Promise<McpItemIdentity[]> {
    if (items.length === 0) {
      return Promise.resolve([]);
    }
    return this.prisma.item.findMany({
      where: {
        userId: ownerId,
        OR: items.map((item) => ({ marketplaceAccountId: item.marketplaceAccountId, externalId: item.externalId })),
      },
      select: { marketplaceAccountId: true, externalId: true, title: true, sku: true },
    });
  }
}
