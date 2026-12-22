import { Module } from "@nestjs/common";
import { AdsController } from "./ads.controller";
import { AdsService } from "./ads.service";
import {
  AdsAnalyticsModule,
  AdsGoalsModule,
  ItemsModule,
  MarketplaceAccountsModule,
  OrdersModule,
  SnapshotsModule,
  IntegrationsModule,
  MarketplaceAdsConnectionsModule,
  CacheModule,
} from "@orbmetrics/core";
import { ShopeeAdsReadController } from "./shopee-ads-read.controller";
import { ShopeeAdsReadService } from "./shopee-ads-read.service";

@Module({
  imports: [
    SnapshotsModule,
    AdsAnalyticsModule,
    AdsGoalsModule,
    ItemsModule,
    OrdersModule,
    MarketplaceAccountsModule,
    IntegrationsModule,
    MarketplaceAdsConnectionsModule,
    CacheModule,
  ],
  controllers: [AdsController, ShopeeAdsReadController],
  providers: [
    AdsService,
    ShopeeAdsReadService,
  ],
})
export class AdsModule {}
