import { Module } from "@nestjs/common";
import { PromotionsService } from "./promotions.service";
import { PromotionsRepository } from "./promotions.repository";
import { PromotionMutationRepository } from "./promotion-mutation.repository";
import { PromotionAttributionRepository } from "./promotion-attribution.repository";
import { PromotionAttributionService } from "./promotion-attribution.service";
import { PromotionMutationQueryService } from "./promotion-mutation-query.service";
import { IntegrationsModule } from "../integrations/integrations.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { ItemsModule } from "../items/items.module";
import { OrdersModule } from "../orders/orders.module";

@Module({
  imports: [
    IntegrationsModule,
    MarketplaceAccountsModule,
    ItemsModule,
    OrdersModule,
  ],
  providers: [
    PromotionsService,
    PromotionsRepository,
    PromotionMutationRepository,
    PromotionAttributionRepository,
    PromotionAttributionService,
    PromotionMutationQueryService,
  ],
  exports: [
    PromotionsService,
    PromotionsRepository,
    PromotionMutationRepository,
    PromotionAttributionRepository,
    PromotionAttributionService,
    PromotionMutationQueryService,
  ],
})
export class PromotionsModule {}
