import { Global, Module } from "@nestjs/common";
import { BillingRepository } from "./billing.repository";
import { BillingService } from "./billing.service";
import { CaktoBillingGateway } from "./cakto-billing.gateway";
import {
  BILLING_OPERATION_LOCK,
  BILLING_REPOSITORY,
  CAKTO_BILLING_GATEWAY,
} from "./billing.tokens";
import { CacheModule } from "../cache/cache.module";
import { BillingOperationLockService } from "./billing-operation-lock.service";
import { OrderQuotaModule } from "../order-quota/order-quota.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";

@Global()
@Module({
  imports: [CacheModule, MarketplaceAccountsModule, OrderQuotaModule],
  providers: [
    BillingRepository,
    CaktoBillingGateway,
    BillingOperationLockService,
    { provide: BILLING_REPOSITORY, useExisting: BillingRepository },
    { provide: CAKTO_BILLING_GATEWAY, useExisting: CaktoBillingGateway },
    { provide: BILLING_OPERATION_LOCK, useExisting: BillingOperationLockService },
    BillingService,
  ],
  exports: [BillingRepository, CaktoBillingGateway, BillingService],
})
export class BillingModule {}
