import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { BullModule } from "@nestjs/bullmq";
import { JwtModule } from "@nestjs/jwt";
import {
  PrismaModule,
  CacheModule,
  MarketplaceAccountsModule,
  MarketplaceAdsConnectionsModule,
  AdminBroadcastModule,
  OperationalSyncFailuresModule,
  PresenceModule,
  SchedulerExecutionsModule,
  SyncEventsModule,
  SupportModule,
  SYNC_QUEUES,
  BillingModule,
  AuditEventsModule,
  WorkerObservabilityModule,
  WebPushModule,
  InAppAnnouncementsModule,
} from "@orbmetrics/core";
import { UsersModule } from "../users/users.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";
import { AdminSupportController } from "./admin-support.controller";
import { AdminBillingController } from "./admin-billing.controller";
import { AdminBillingOverviewController } from "./admin-billing-overview.controller";
import { AdminAuditInterceptor } from "./admin-audit.interceptor";
import { AdminWebPushController } from "./admin-web-push.controller";
import { AdminInAppAnnouncementController } from "./admin-in-app-announcement.controller";
import { AdminSupportAccessService } from "./admin-support-access.service";

@Module({
  imports: [
    PrismaModule,
    CacheModule,
    MarketplaceAccountsModule,
    MarketplaceAdsConnectionsModule,
    AdminBroadcastModule,
    OperationalSyncFailuresModule,
    PresenceModule,
    SchedulerExecutionsModule,
    SyncEventsModule,
    SupportModule,
    UsersModule,
    BillingModule,
    AuditEventsModule,
    WorkerObservabilityModule,
    WebPushModule,
    InAppAnnouncementsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>("JWT_SECRET"),
      }),
      inject: [ConfigService],
    }),
    BullModule.registerQueue(
      { name: SYNC_QUEUES.SCHEDULER },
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
      { name: SYNC_QUEUES.POST_PURCHASE_RECONCILE },
      { name: SYNC_QUEUES.SHIPMENTS_RECONCILE },
      { name: SYNC_QUEUES.PROMOTION_MUTATIONS },
      { name: SYNC_QUEUES.ONBOARDING_CORE },
      { name: SYNC_QUEUES.ONBOARDING_HISTORY_ADS },
      { name: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS },
      { name: SYNC_QUEUES.ADS_RECONCILE },
      { name: SYNC_QUEUES.ADS_AUDIT },
      { name: SYNC_QUEUES.ADS_LIVE_COST_REFRESH },
      { name: SYNC_QUEUES.SHOPEE_ADS_RECONCILE },
      { name: SYNC_QUEUES.SHOPEE_ADS_AUDIT },
      { name: SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH },
      { name: SYNC_QUEUES.SHOPEE_ADS_BACKFILL },
      { name: SYNC_QUEUES.POSITIONING_ANALYSIS },
      { name: SYNC_QUEUES.SALES_DIGEST },
      { name: SYNC_QUEUES.SALE_NOTIFICATIONS },
      { name: SYNC_QUEUES.ADMIN_BROADCAST },
      { name: SYNC_QUEUES.WEB_PUSH_DISPATCH },
      { name: SYNC_QUEUES.ADMIN_AUDIT },
    ),
  ],
  controllers: [
    AdminController,
    AdminSupportController,
    AdminBillingController,
    AdminBillingOverviewController,
    AdminWebPushController,
    AdminInAppAnnouncementController,
  ],
  providers: [
    AdminService,
    AdminSupportAccessService,
    {
      provide: APP_INTERCEPTOR,
      useClass: AdminAuditInterceptor,
    },
  ],
})
export class AdminModule {}
