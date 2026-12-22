import { Module } from "@nestjs/common";
import { CacheModule } from "../cache/cache.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ShippingCostDetector } from "./shipping-cost-detector";
import { ShippingCostMonitoringRepository } from "./shipping-cost-monitoring.repository";
import { ShippingCostMonitoringService } from "./shipping-cost-monitoring.service";

@Module({
  imports: [PrismaModule, CacheModule],
  providers: [
    ShippingCostDetector,
    ShippingCostMonitoringRepository,
    ShippingCostMonitoringService,
  ],
  exports: [
    ShippingCostDetector,
    ShippingCostMonitoringRepository,
    ShippingCostMonitoringService,
  ],
})
export class ShippingCostMonitoringModule {}
