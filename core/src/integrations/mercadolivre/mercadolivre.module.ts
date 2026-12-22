import { Module } from "@nestjs/common";
import { MercadoLivreOAuthService } from "./mercadolivre-oauth.service";
import { MercadoLivreApiService } from "./mercadolivre-api.service";
import { MercadoLivreIntegration } from "./mercadolivre.integration";
import { MlRateLimiter } from "./ml-rate-limiter";
import { MercadoLivreTransportService } from "./mercadolivre-transport.service";
import { AuditLogsModule } from "../../audit-logs/audit-logs.module";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import { CacheModule } from "../../cache/cache.module";

@Module({
  imports: [AuditLogsModule, CacheModule],
  providers: [
    MlRateLimiter,
    MercadoLivreTransportService,
    MarketplaceAccountRepository,
    MercadoLivreOAuthService,
    MercadoLivreApiService,
    MercadoLivreIntegration,
  ],
  exports: [
    MercadoLivreIntegration,
    MercadoLivreOAuthService,
    MercadoLivreApiService,
  ],
})
export class MercadoLivreModule {}
