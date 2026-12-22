import { Module } from "@nestjs/common";
import { OrderCostsQuery } from "./order-costs.query";
import { OrderRepository } from "./order.repository";
import { OrderService } from "./order.service";
import { ItemsModule } from "../items/items.module";
import { OrderQuotaModule } from "../order-quota/order-quota.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";

@Module({
  imports: [ItemsModule, MarketplaceAccountsModule, OrderQuotaModule],
  providers: [OrderRepository, OrderService, OrderCostsQuery],
  exports: [OrderRepository, OrderService, OrderCostsQuery],
})
export class OrdersModule {}
