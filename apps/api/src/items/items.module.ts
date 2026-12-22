import { Module } from "@nestjs/common";
import {
  ItemsModule as ItemsCoreModule,
  MarketplaceAccountsModule,
  OrdersModule,
  SnapshotsModule,
} from "@orbmetrics/core";
import { ItemsController } from "./items.controller";
import { ItemAnalyticsQuery } from "./queries/item-analytics.query";
import { ItemDiagnosticsQuery } from "./queries/item-diagnostics.query";
import { DashboardModule } from "../dashboard/dashboard.module";

@Module({
  imports: [
    ItemsCoreModule,
    OrdersModule,
    SnapshotsModule,
    MarketplaceAccountsModule,
    DashboardModule,
  ],
  controllers: [ItemsController],
  providers: [ItemAnalyticsQuery, ItemDiagnosticsQuery],
})
export class ItemsModule {}
