import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import {
  CacheModule,
  PrismaModule,
  PrivacyAuditModule,
  StorageModule,
  SYNC_QUEUES,
  AuthSecurityModule,
  NotificationsModule,
} from "@orbmetrics/core";
import { PrivacyController } from "./privacy.controller";
import { PrivacyRepository } from "./privacy.repository";
import { PrivacyService } from "./privacy.service";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt-auth.guard";
import { CookieConsentController } from "./cookies/cookie-consent.controller";
import { CookieConsentRepository } from "./cookies/cookie-consent.repository";
import { CookieConsentService } from "./cookies/cookie-consent.service";

@Module({
  imports: [
    PrismaModule,
    CacheModule,
    PrivacyAuditModule,
    StorageModule,
    AuthSecurityModule,
    NotificationsModule,
    BullModule.registerQueue(
      { name: SYNC_QUEUES.WEBHOOK_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST },
      { name: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST },
      { name: SYNC_QUEUES.ORDERS_RECENT_RECONCILE },
      { name: SYNC_QUEUES.ORDERS_AUDIT_RECONCILE },
      { name: SYNC_QUEUES.ITEMS_RECONCILE },
      { name: SYNC_QUEUES.VISITS_RECONCILE },
      { name: SYNC_QUEUES.ITEM_VISITS_REFRESH },
      { name: SYNC_QUEUES.PROMOTIONS_RECONCILE },
      { name: SYNC_QUEUES.PROMOTION_MUTATIONS },
      { name: SYNC_QUEUES.ONBOARDING_CORE },
      { name: SYNC_QUEUES.ONBOARDING_HISTORY_ADS },
      { name: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS },
      { name: SYNC_QUEUES.SHIPMENTS_RECONCILE },
      { name: SYNC_QUEUES.ADS_RECONCILE },
      { name: SYNC_QUEUES.ADS_AUDIT },
      { name: SYNC_QUEUES.ADS_LIVE_COST_REFRESH },
      { name: SYNC_QUEUES.SHOPEE_ADS_RECONCILE },
      { name: SYNC_QUEUES.SHOPEE_ADS_AUDIT },
      { name: SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH },
      { name: SYNC_QUEUES.SHOPEE_ADS_BACKFILL },
    ),
  ],
  controllers: [PrivacyController, CookieConsentController],
  providers: [
    PrivacyService,
    PrivacyRepository,
    CookieConsentService,
    CookieConsentRepository,
    OptionalJwtAuthGuard,
  ],
})
export class PrivacyModule {}
