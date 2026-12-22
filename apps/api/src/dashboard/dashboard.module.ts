import { Module } from "@nestjs/common";
import { DashboardController } from "./dashboard.controller";
import { DashboardService } from "./dashboard.service";
import { MarketplaceBreakdownQuery } from "./queries/marketplace-breakdown.query";
import { SalesHeatmapQuery } from "./queries/sales-heatmap.query";
import { AccountAwardsQuery } from "./queries/account-awards.query";
import { MissingProductCostsNoticeQuery } from "./queries/missing-product-costs-notice.query";
import { ShippingCostAlertQuery } from "./queries/shipping-cost-alert.query";
import { SalesByStateQuery } from "./queries/sales-by-state.query";
import { RevenueForecastQuery } from "./queries/revenue-forecast.query";
import {
  DashboardAnalyticsModule,
  ItemsModule,
  MarketplaceAccountsModule,
  OrdersModule,
  SnapshotsModule,
  ShippingCostMonitoringModule,
} from "@orbmetrics/core";

@Module({
  imports: [
    SnapshotsModule,
    DashboardAnalyticsModule,
    MarketplaceAccountsModule,
    OrdersModule,
    ItemsModule,
    ShippingCostMonitoringModule,
  ],
  controllers: [DashboardController],
  providers: [
    DashboardService,
    MarketplaceBreakdownQuery,
    SalesHeatmapQuery,
    AccountAwardsQuery,
    MissingProductCostsNoticeQuery,
    ShippingCostAlertQuery,
    SalesByStateQuery,
    RevenueForecastQuery,
  ],
  exports: [DashboardAnalyticsModule],
})
export class DashboardModule {}
