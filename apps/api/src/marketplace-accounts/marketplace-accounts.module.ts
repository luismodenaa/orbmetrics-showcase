import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import {
  MarketplaceAccountsModule as MarketplaceAccountsCoreModule,
  OperationalEventsModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { MarketplaceAccountsController } from "./marketplace-accounts.controller";
import { MarketplaceAccountSetupService } from "./marketplace-account-setup.service";
import { CompaniesController } from "./companies.controller";

@Module({
  imports: [
    MarketplaceAccountsCoreModule,
    OperationalEventsModule,
    BullModule.registerQueue({ name: SYNC_QUEUES.ONBOARDING_CORE }),
  ],
  controllers: [MarketplaceAccountsController, CompaniesController],
  providers: [MarketplaceAccountSetupService],
  exports: [MarketplaceAccountsCoreModule],
})
export class MarketplaceAccountsModule {}
