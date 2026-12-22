import { Module } from "@nestjs/common";
import { IntegrationsModule } from "../integrations/integrations.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PostPurchaseRepository } from "./post-purchase.repository";
import { PostPurchaseService } from "./post-purchase.service";

@Module({
  imports: [PrismaModule, IntegrationsModule, MarketplaceAccountsModule],
  providers: [PostPurchaseRepository, PostPurchaseService],
  exports: [PostPurchaseRepository, PostPurchaseService],
})
export class PostPurchaseModule {}
