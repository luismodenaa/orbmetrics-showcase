import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PromotionsController } from "./promotions.controller";
import {
  PromotionsModule as PromotionsCoreModule,
  ItemsModule,
  MarketplaceAccountsModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { PromotionMutationEnqueueService } from "./promotion-mutation-enqueue.service";

@Module({
  imports: [
    PromotionsCoreModule,
    ItemsModule,
    MarketplaceAccountsModule,
    BullModule.registerQueue({ name: SYNC_QUEUES.PROMOTION_MUTATIONS }),
  ],
  controllers: [PromotionsController],
  providers: [PromotionMutationEnqueueService],
})
export class PromotionsModule {}
