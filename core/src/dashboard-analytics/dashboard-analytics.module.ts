import { Module } from "@nestjs/common";
import { OrdersModule } from "../orders/orders.module";
import { SnapshotsModule } from "../snapshots/snapshots.module";
import { RevenueChartQuery } from "./queries/revenue-chart.query";
import { RevenueOverviewQuery } from "./queries/revenue-overview.query";
import { TopItemsQuery } from "./queries/top-items.query";

/** Read-only sales Query Objects over daily snapshots; shared by the API and the customer MCP. */
@Module({
  imports: [SnapshotsModule, OrdersModule],
  providers: [RevenueOverviewQuery, RevenueChartQuery, TopItemsQuery],
  exports: [RevenueOverviewQuery, RevenueChartQuery, TopItemsQuery],
})
export class DashboardAnalyticsModule {}
