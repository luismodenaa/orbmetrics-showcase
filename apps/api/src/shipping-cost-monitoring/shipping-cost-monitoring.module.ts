import { Module } from "@nestjs/common";
import {
  MarketplaceAccountsModule,
  ShippingCostMonitoringModule as CoreShippingCostMonitoringModule,
} from "@orbmetrics/core";
import { ShippingCostMonitoringController } from "./shipping-cost-monitoring.controller";
import { ShippingCostMonitoringQuery } from "./shipping-cost-monitoring.query";

@Module({
  imports: [MarketplaceAccountsModule, CoreShippingCostMonitoringModule],
  controllers: [ShippingCostMonitoringController],
  providers: [ShippingCostMonitoringQuery],
})
export class ShippingCostMonitoringModule {}
