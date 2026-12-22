import { Module } from "@nestjs/common";
import { IntegrationsModule } from "../integrations/integrations.module";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { MARKETPLACE_ADS_CONNECTION_SERVICE } from "./interfaces/i-marketplace-ads-connection.service";
import { MarketplaceAdsConnectionRepository } from "./marketplace-ads-connection.repository";
import { MarketplaceAdsConnectionService } from "./marketplace-ads-connection.service";

const marketplaceAdsConnectionServiceProvider = {
  provide: MARKETPLACE_ADS_CONNECTION_SERVICE,
  useExisting: MarketplaceAdsConnectionService,
};

@Module({
  imports: [IntegrationsModule],
  providers: [
    MarketplaceAccountRepository,
    MarketplaceAdsConnectionRepository,
    MarketplaceAdsConnectionService,
    marketplaceAdsConnectionServiceProvider,
  ],
  exports: [
    MarketplaceAdsConnectionRepository,
    MarketplaceAdsConnectionService,
    MARKETPLACE_ADS_CONNECTION_SERVICE,
  ],
})
export class MarketplaceAdsConnectionsModule {}
