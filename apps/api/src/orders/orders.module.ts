import { Module } from "@nestjs/common";
import {
  MarketplaceAccountsModule,
  OrdersModule as OrdersCoreModule,
  SnapshotsModule,
} from "@orbmetrics/core";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";
import { OrdersSummaryQuery } from "./orders-summary.query";

@Module({
  imports: [OrdersCoreModule, SnapshotsModule, MarketplaceAccountsModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrdersSummaryQuery],
})
export class OrdersModule {}
