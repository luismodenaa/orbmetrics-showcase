import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import type { ItemCostAggregate, SnapshotFilters } from "../../snapshots/interfaces/i-snapshot.repository";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";

/**
 * The SnapshotRepository the customer MCP process injects into the canonical Ads Query Objects. The
 * dashboard resolves CMV from the CURRENT Item cost at query time; the MCP must only serve what the
 * normal materialization persisted, so the two cost aggregates read `estimatedCmv` from
 * ItemSalesCostSnapshot instead. Everything else is inherited unchanged, and the dashboard keeps using
 * the base class.
 */
@Injectable()
export class McpSnapshotRepository extends SnapshotRepository {
  constructor(prisma: PrismaService, adsSnapshotRepository: AdsSnapshotRepository) {
    super(prisma, adsSnapshotRepository);
  }

  protected override async getItemCostAggregatesInternal(
    userId: string,
    filters: SnapshotFilters,
    byDate: boolean,
  ): Promise<Map<string, ItemCostAggregate>> {
    const rows = await this.prisma.itemSalesCostSnapshot.findMany({
      where: {
        userId,
        ...this.buildAccountScope(filters),
        date: { gte: filters.dateFrom, lte: filters.dateTo },
        soldQty: { gt: 0 },
      },
      select: {
        marketplaceAccountId: true,
        externalId: true,
        marketplace: true,
        date: true,
        revenue: true,
        soldQty: true,
        estimatedCmv: true,
      },
    });
    const result = new Map<string, ItemCostAggregate>();
    for (const row of rows) {
      const itemKey = this.itemKey(row);
      const key = byDate ? `${itemKey}:${row.date.toISOString()}` : itemKey;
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
      if (row.estimatedCmv === null) {
        // An estimate that does not exist is missing cost, never a zero cost.
        aggregate.missingSoldQty += row.soldQty;
        aggregate.missingRevenue += row.revenue;
        aggregate.hasAllCostData = false;
      } else {
        aggregate.cmv += row.estimatedCmv;
      }
      result.set(key, aggregate);
    }
    for (const aggregate of result.values()) {
      aggregate.cmv = Math.round(aggregate.cmv * 100) / 100;
      aggregate.weightedUnitCost =
        aggregate.hasAllCostData && aggregate.soldQty > 0 ? aggregate.cmv / aggregate.soldQty : null;
    }
    return result;
  }
}
