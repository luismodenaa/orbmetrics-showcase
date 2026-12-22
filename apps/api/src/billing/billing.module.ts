import { Module } from "@nestjs/common";
import { BillingModule as CoreBillingModule } from "@orbmetrics/core";
import { BillingController } from "./billing.controller";

@Module({
  imports: [CoreBillingModule],
  controllers: [BillingController],
})
export class ApiBillingModule {}
