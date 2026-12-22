import { Module } from "@nestjs/common";
import { MarketplaceAccountRepository } from "./marketplace-account.repository";
import { MarketplaceAccountService } from "./marketplace-account.service";
import { MarketplaceAccountScopeService } from "./marketplace-account-scope.service";
import { MarketplaceAccountTaxService } from "./marketplace-account-tax.service";
import { TokenHealthService } from "./token-health.service";
import { MarketplaceOnboardingStateRepository } from "./marketplace-onboarding-state.repository";
import { MarketplaceOnboardingStateService } from "./marketplace-onboarding-state.service";
import { IntegrationsModule } from "../integrations/integrations.module";
import { UsersModule } from "../users/users.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { MarketplaceAccountActionService } from "./marketplace-account-action.service";
import { MARKETPLACE_ACCOUNT_ACTION_SERVICE } from "./interfaces/i-marketplace-account-action.service";
import { CompanyRepository } from "./company.repository";
import { CompanyService } from "./company.service";

const marketplaceAccountActionServiceProvider = {
  provide: MARKETPLACE_ACCOUNT_ACTION_SERVICE,
  useExisting: MarketplaceAccountActionService,
};

@Module({
  imports: [IntegrationsModule, UsersModule, NotificationsModule],
  providers: [
    MarketplaceAccountRepository,
    MarketplaceOnboardingStateRepository,
    MarketplaceOnboardingStateService,
    MarketplaceAccountService,
    MarketplaceAccountScopeService,
    MarketplaceAccountTaxService,
    TokenHealthService,
    MarketplaceAccountActionService,
    CompanyRepository,
    CompanyService,
    marketplaceAccountActionServiceProvider,
  ],
  exports: [
    MarketplaceAccountService,
    MarketplaceAccountScopeService,
    MarketplaceAccountTaxService,
    MarketplaceAccountRepository,
    MarketplaceOnboardingStateRepository,
    MarketplaceOnboardingStateService,
    TokenHealthService,
    MARKETPLACE_ACCOUNT_ACTION_SERVICE,
    CompanyRepository,
    CompanyService,
  ],
})
export class MarketplaceAccountsModule {}
