import { Module } from "@nestjs/common";
import { OrderQuotaRepository } from "./order-quota.repository";
import { OrderQuotaService } from "./order-quota.service";
import { ORDER_QUOTA_SERVICE } from "./interfaces/i-order-quota.service";
import { ORDER_QUOTA_REPOSITORY } from "./order-quota.tokens";

@Module({
  providers: [
    OrderQuotaRepository,
    { provide: ORDER_QUOTA_REPOSITORY, useExisting: OrderQuotaRepository },
    OrderQuotaService,
    { provide: ORDER_QUOTA_SERVICE, useExisting: OrderQuotaService },
  ],
  exports: [OrderQuotaRepository, OrderQuotaService, ORDER_QUOTA_SERVICE],
})
export class OrderQuotaModule {}
