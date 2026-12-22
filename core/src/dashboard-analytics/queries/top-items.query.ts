import { Injectable } from "@nestjs/common";
import { OrderCostsQuery } from "../../orders/order-costs.query";
import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import {
  DashboardFilters,
  DashboardTopItem,
} from "../interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "../dashboard.helpers";
import { marginPercent, profitAfterAds } from "../profit.formulas";
import type { RevenueOverviewSharedData } from "./revenue-overview.query";

@Injectable()
export class TopItemsQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderCosts: OrderCostsQuery,
  ) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
    limit = 10,
    shared?: RevenueOverviewSharedData,
  ): Promise<DashboardTopItem[]> {
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    const tz = filters.timezone ?? "UTC";
    const mp = filters.marketplace as string | undefined;
    const accountIds = filters.accountIds;

    const fallbackItemPerformance = shared
      ? null
      : await this.snapshotRepository.getDashboardItemPerformanceForRanges(
          userId,
          {
            current: { marketplace: filters.marketplace, dateFrom, dateTo, accountIds },
            previous: { marketplace: filters.marketplace, dateFrom, dateTo, accountIds },
            limit,
          },
        );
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
    const aggregates = (
      shared?.itemPerformance.current.topItems ??
      fallbackItemPerformance!.current.topItems
    ).slice(0, limit);
    const itemBreakdown =
      shared?.costs.current.itemBreakdown ??
      fallbackCosts!.current.itemBreakdown;
    const feesByItem = itemBreakdown?.feesByItem ?? new Map<string, number>();
    const shippingByItem =
      itemBreakdown?.shippingByItem ?? new Map<string, number>();
    const accountTaxByItem =
      itemBreakdown?.accountTaxByItem ?? new Map<string, number>();

    if (aggregates.length === 0) return [];

    return aggregates.map((a) => {
      const key = `${a.externalId}:${a.marketplace}:${a.marketplaceAccountId}`;

      // CMV real — Σ(unidades vendidas × custo unitário)
      const cmv = a.cmv;
      // Taxas ML reais por item (sale_fee dos pedidos); fallback 14% apenas se sem dado real
      const fees = feesByItem.get(key) ?? a.revenue * 0.14;
      const shipping = shippingByItem.get(key) ?? 0;
      const accountTax = accountTaxByItem.get(key) ?? 0;
      const adSpend = a.adSpend ?? 0;

      const profit = profitAfterAds(a.revenue, fees, shipping, cmv, adSpend, accountTax);
      const profitMargin = marginPercent(profit, a.revenue);

      return {
        externalId: a.externalId,
        marketplace: a.marketplace,
        title: a.title,
        thumbnail: a.thumbnail,
        sku: a.sku,
        revenue: a.revenue,
        soldQty: a.soldQty,
        profit: Math.round(profit * 100) / 100,
        profitMargin: Math.round(profitMargin * 10) / 10,
      };
    });
  }
}
