import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../../audit-logs/audit-logs.module";
import { CacheModule } from "../../cache/cache.module";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import { ShopeeApiService } from "./shopee-api.service";
import { ShopeeIntegration } from "./shopee.integration";
import { ShopeeOAuthService } from "./shopee-oauth.service";
import { ShopeeProxyService } from "./shopee-proxy.service";
import { ShopeeRateLimiter } from "./shopee-rate-limiter";
import { MarketplaceAdsConnectionRepository } from "../../marketplace-ads-connections/marketplace-ads-connection.repository";
import { ShopeeAdsApiService } from "./shopee-ads-api.service";
import { ShopeeAdsIntegration } from "./shopee-ads.integration";
import { ShopeeAdsOAuthService } from "./shopee-ads-oauth.service";
import { ShopeeAdsRateLimiter } from "./shopee-ads-rate-limiter";

@Module({
  imports: [AuditLogsModule, CacheModule],
  providers: [
    MarketplaceAccountRepository,
    MarketplaceAdsConnectionRepository,
    ShopeeApiService,
    ShopeeIntegration,
    ShopeeOAuthService,
    ShopeeProxyService,
    ShopeeRateLimiter,
    ShopeeAdsApiService,
    ShopeeAdsIntegration,
    ShopeeAdsOAuthService,
    ShopeeAdsRateLimiter,
  ],
  exports: [ShopeeApiService, ShopeeIntegration, ShopeeAdsIntegration],
})
export class ShopeeModule {}
