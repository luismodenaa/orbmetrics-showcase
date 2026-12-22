import type {
  SnapshotFilters,
  RevenueSnapshotRow,
  ItemPerformanceAggregate,
} from "./i-snapshot.repository";

export interface AnalyticsSummary {
  totalRevenue: number;
  totalOrders: number;
  avgTicket: number;
  cancelledOrders: number;
  returnedOrders: number;
  returnedRevenue: number;
}

export interface ChartDataPoint {
  date: string;
  revenue: number;
  orders: number;
  marketplace: string;
}

export interface AnalyticsResult {
  summary: AnalyticsSummary;
  chartData: ChartDataPoint[];
  topItems: ItemPerformanceAggregate[];
}

export interface ISnapshotService {
  buildSnapshotsForAccount(marketplaceAccountId: string): Promise<void>;
  refreshAdsDerivedSnapshots(input: {
    marketplaceAccountId: string;
    userId: string;
    dateFrom: Date;
    dateTo: Date;
  }): Promise<void>;
  getAnalytics(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<AnalyticsResult>;
  getRevenueRows(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<RevenueSnapshotRow[]>;
}
