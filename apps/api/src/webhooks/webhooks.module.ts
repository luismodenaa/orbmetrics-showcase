import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { WebhooksController } from "./webhooks.controller";
import { WebhooksService } from "./webhooks.service";
import {
  AuditLogsModule,
  CacheModule,
  MarketplaceAccountsModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";

@Module({
  imports: [
    BullModule.registerQueue(
      { name: SYNC_QUEUES.WEBHOOK_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST },
      { name: SYNC_QUEUES.PROMOTIONS_RECONCILE },
    ),
    MarketplaceAccountsModule,
    AuditLogsModule,
    CacheModule,
  ],
  controllers: [WebhooksController],
  providers: [WebhooksService],
})
export class WebhooksModule {}
