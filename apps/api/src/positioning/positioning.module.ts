import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import {
  MarketplaceAccountsModule,
  PositioningAnalysisModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { PositioningController } from "./positioning.controller";
import { PositioningService } from "./positioning.service";

@Module({
  imports: [
    MarketplaceAccountsModule,
    PositioningAnalysisModule,
    BullModule.registerQueue({ name: SYNC_QUEUES.POSITIONING_ANALYSIS }),
  ],
  controllers: [PositioningController],
  providers: [PositioningService],
})
export class PositioningModule {}
