import { Module } from "@nestjs/common";
import { CaktoBillingGateway } from "../billing/cakto-billing.gateway";
import { MetaConversionsRepository } from "./meta-conversions.repository";
import { MetaConversionsGateway } from "./meta-conversions.gateway";
import { MetaConversionsService } from "./meta-conversions.service";

@Module({
  providers: [
    MetaConversionsRepository,
    MetaConversionsGateway,
    MetaConversionsService,
    CaktoBillingGateway,
  ],
  exports: [MetaConversionsRepository, MetaConversionsService],
})
export class MetaConversionsModule {}
