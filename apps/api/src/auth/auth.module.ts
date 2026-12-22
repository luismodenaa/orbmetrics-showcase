import { MetaConversionsModule } from "@orbmetrics/core";
import { MetaConversionsController } from "./meta-conversions.controller";
import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { AuthRepository } from "./auth.repository";
import { AUTH_REPOSITORY } from "./interfaces/i-auth.repository";
import { AUTH_SERVICE } from "./interfaces/i-auth.service";
import { OAuthProviderService } from "./oauth-provider.service";
import { AuthNoStoreInterceptor } from "./auth-no-store.interceptor";
import { JwtStrategy } from "./jwt.strategy";
import { JwtAuthGuard } from "./auth.guard";
import { UsersModule } from "../users/users.module";
import {
  IntegrationsModule,
  AuthSecurityModule,
  NotificationsModule,
  OperationalEventsModule,
  CacheModule,
  MarketplaceAdsConnectionsModule,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { TeamModule, RolesModule } from "@orbmetrics/core";
import { ShopeeAdsOnboardingQueueService } from "./shopee-ads-onboarding-queue.service";
import { SHOPEE_ADS_ONBOARDING_QUEUE } from "./interfaces/i-shopee-ads-onboarding-queue.service";

@Module({
  imports: [
    MetaConversionsModule,
    UsersModule,
    IntegrationsModule,
    MarketplaceAccountsModule,
    TeamModule,
    RolesModule,
    AuthSecurityModule,
    NotificationsModule,
    OperationalEventsModule,
    CacheModule,
    MarketplaceAdsConnectionsModule,
    BullModule.registerQueue({ name: SYNC_QUEUES.SHOPEE_ADS_AUDIT }),
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>("JWT_SECRET"),
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController, MetaConversionsController],
  providers: [
    AuthService,
    { provide: AUTH_SERVICE, useExisting: AuthService },
    { provide: AUTH_REPOSITORY, useClass: AuthRepository },
    OAuthProviderService,
    AuthNoStoreInterceptor,
    JwtStrategy,
    JwtAuthGuard,
    {
      provide: SHOPEE_ADS_ONBOARDING_QUEUE,
      useClass: ShopeeAdsOnboardingQueueService,
    },
  ],
  exports: [AUTH_SERVICE, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
