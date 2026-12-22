import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_INTERCEPTOR, APP_GUARD, APP_FILTER } from "@nestjs/core";
import { SentryModule } from "@sentry/nestjs/setup";
import { ConfigModule } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";
import { ThrottlerModule } from "@nestjs/throttler";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { IdempotencyInterceptor } from "./common/idempotency.interceptor";
import { AppThrottlerGuard } from "./common/throttler.guard";
import {
  PrismaModule,
  CacheModule,
  IntegrationsModule,
  SnapshotsModule,
  BillingModule,
  ObservabilityModule,
} from "@orbmetrics/core";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { MarketplaceAccountsModule } from "./marketplace-accounts/marketplace-accounts.module";
import { OrdersModule } from "./orders/orders.module";
import { ItemsModule } from "./items/items.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { AdsModule } from "./ads/ads.module";
import { WebhooksModule } from "./webhooks/webhooks.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { AdminModule } from "./admin/admin.module";
import { ApiTeamModule } from "./team/team.module";
import { WaitlistModule } from "./waitlist/waitlist.module";
import { PromotionsModule } from "./promotions/promotions.module";
import { SupportModule } from "./support/support.module";
import { ApiFinancialModule } from "./financial/financial.module";
import { ApiMcpConnectionsModule } from "./mcp-connections/mcp-connections.module";
import { PrivacyModule } from "./privacy/privacy.module";
import { HealthController } from "./health.controller";
import { QueryThresholdAlertMiddleware } from "./common/query-threshold-alert.middleware";
import { PosthogModule } from "./posthog/posthog.module";
import { PosthogExceptionInterceptor } from "./posthog/posthog-exception.interceptor";
import { ApiBillingModule } from "./billing/billing.module";
import { ShippingCostMonitoringModule } from "./shipping-cost-monitoring/shipping-cost-monitoring.module";
import { SalesDigestModule } from "./sales-digest/sales-digest.module";
import { InAppAnnouncementsModule } from "./in-app-announcements/in-app-announcements.module";
import { SupportAccessReadonlyInterceptor } from "./auth/support-access-readonly.interceptor";
import { OperationalTelemetryModule } from "@orbmetrics/core/operational-mcp/operational-telemetry.module";

@Module({
  imports: [
    SentryModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"],
    }),
    ThrottlerModule.forRoot([
      // Cotas por rota + usuario com JWT verificado; fallback por IP sem JWT valido.
      // Nível 1 — curto prazo: 60 req/min (1 req/seg em média)
      { name: "short", ttl: 60_000, limit: 60 },
      // Nível 2 — médio prazo: 300 req/15min
      { name: "medium", ttl: 900_000, limit: 300 },
      // Nível 3 — longo prazo: 1000 req/hora — bloqueio mais severo para flood
      { name: "long", ttl: 3_600_000, limit: 1000 },
    ]),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? "localhost",
        port: parseInt(process.env.REDIS_PORT ?? "6380", 10),
      },
    }),
    // ─── Analytics ───────────────────────────────────────────────────────────
    PosthogModule,
    // ─── Core (infrastructure + domain) ─────────────────────────────────────
    PrismaModule,
    OperationalTelemetryModule.forService("orbmetrics-api"),
    CacheModule,
    IntegrationsModule,
    SnapshotsModule,
    BillingModule,
    ObservabilityModule,
    // ─── API HTTP layer ───────────────────────────────────────────────────────
    AuthModule,
    UsersModule,
    MarketplaceAccountsModule,
    OrdersModule,
    ItemsModule,
    DashboardModule,
    AdsModule,
    WebhooksModule,
    NotificationsModule,
    AdminModule,
    ApiTeamModule,
    WaitlistModule,
    PromotionsModule,
    SupportModule,
    ApiFinancialModule,
    ApiMcpConnectionsModule,
    PrivacyModule,
    ApiBillingModule,
    ShippingCostMonitoringModule,
    SalesDigestModule,
    InAppAnnouncementsModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: PosthogExceptionInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: SupportAccessReadonlyInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(QueryThresholdAlertMiddleware).forRoutes("*");
  }
}
