import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { MarketplaceAccountRepository, SnapshotRepository } from "@orbmetrics/core";
import {
  DashboardFilters,
  MarketplaceRevenueGroup,
  MarketplaceRevenueSummary,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";

type RevenueRows = Awaited<ReturnType<SnapshotRepository["getRevenue"]>>;
type MarketplaceAccounts = Awaited<
  ReturnType<MarketplaceAccountRepository["findAllByUserId"]>
>;

@Injectable()
export class MarketplaceBreakdownQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
  ) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
    preloaded?: {
      revenueRows?: RevenueRows;
      accounts?: MarketplaceAccounts;
    },
  ): Promise<MarketplaceRevenueGroup[]> {
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);
    // Busca sem filtro de marketplace para obter todos (accountIds já faz a filtragem)
    const rows =
      preloaded?.revenueRows ??
      (await this.snapshotRepository.getRevenue(userId, {
        dateFrom,
        dateTo,
        accountIds: filters.accountIds,
      }));
    const accounts =
      preloaded?.accounts ??
      (await this.marketplaceAccountRepository.findAllByUserId(userId));
    const accountById = new Map(accounts.map((account) => [account.id, account]));

    // Agrega por marketplace e preserva o detalhe por conta/canal de venda.
    const marketplaceMap = new Map<
      Marketplace,
      {
        revenue: number;
        orders: number;
        cancelledOrders: number;
        accounts: Map<string, MarketplaceRevenueSummary>;
      }
    >();

    for (const row of rows) {
      const marketplace = row.marketplace;
      const marketplaceAccountId = row.marketplaceAccountId;
      const account = accountById.get(marketplaceAccountId);
      const existing = marketplaceMap.get(marketplace);
      if (existing) {
        existing.revenue += row.revenue;
        existing.orders += row.orders;
        existing.cancelledOrders += row.cancelledOrders;
      } else {
        marketplaceMap.set(marketplace, {
          revenue: row.revenue,
          orders: row.orders,
          cancelledOrders: row.cancelledOrders,
          accounts: new Map(),
        });
      }

      const group = marketplaceMap.get(marketplace)!;
      const existingAccount = group.accounts.get(marketplaceAccountId);
      if (existingAccount) {
        existingAccount.revenue += row.revenue;
        existingAccount.orders += row.orders;
        existingAccount.cancelledOrders += row.cancelledOrders;
        existingAccount.avgTicket =
          existingAccount.orders > 0
            ? existingAccount.revenue / existingAccount.orders
            : 0;
      } else {
        group.accounts.set(marketplaceAccountId, {
          marketplaceAccountId,
          marketplace,
          sellerName: account?.sellerName ?? null,
          externalId: account?.externalId ?? marketplaceAccountId,
          revenue: row.revenue,
          orders: row.orders,
          avgTicket: row.orders > 0 ? row.revenue / row.orders : 0,
          cancelledOrders: row.cancelledOrders,
        });
      }
    }

    return Array.from(marketplaceMap.entries())
      .map(([marketplace, data]) => ({
        marketplace,
        revenue: data.revenue,
        orders: data.orders,
        avgTicket: data.orders > 0 ? data.revenue / data.orders : 0,
        cancelledOrders: data.cancelledOrders,
        accounts: Array.from(data.accounts.values()).sort(
          (a, b) => b.revenue - a.revenue,
        ),
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }
}
