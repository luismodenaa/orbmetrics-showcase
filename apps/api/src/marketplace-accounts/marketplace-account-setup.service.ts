import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Queue } from "bullmq";
import {
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  OperationalEventsService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { UpdateMarketplaceAccountTaxConfigDto } from "./dto/update-marketplace-account-tax-config.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";

@Injectable()
export class MarketplaceAccountSetupService {
  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly operationalEventsService: OperationalEventsService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_CORE)
    private readonly onboardingQueue: Queue,
    private readonly posthogService: PosthogService,
  ) {}

  async updateTaxConfiguration(
    userId: string,
    accountId: string,
    input: UpdateMarketplaceAccountTaxConfigDto,
  ) {
    const account = await this.marketplaceAccountService.updateTaxConfiguration(
      userId,
      accountId,
      input,
    );

    const onboardingState =
      await this.onboardingStateService.findByMarketplaceAccountId(account.id);
    const shouldStartInitialOnboarding =
      account.isActive &&
      !account.lastSyncAt &&
      account.taxConfiguredAt !== null &&
      account.syncStatus === "pending" &&
      onboardingState === null;

    if (shouldStartInitialOnboarding) {
      await this.onboardingQueue.add(
        SYNC_QUEUES.ONBOARDING_CORE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          strategy: "full",
        },
        {
          jobId: `onboarding-${account.id}`,
          attempts: 1,
          removeOnComplete: 10,
          removeOnFail: 5,
        },
      );

      await this.operationalEventsService.onboardingCoreRequested({
        userId,
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        sellerName: account.sellerName ?? null,
      });
    }

    this.posthogService.capture({
      distinctId: userId,
      event: POSTHOG_API_EVENTS.marketplaceTaxConfigured,
      properties: {
        owner_id: userId,
        marketplace_account_id: account.id,
        marketplace: account.marketplace,
        triggered_onboarding: shouldStartInitialOnboarding,
      },
      groups: {
        owner: userId,
        marketplace_account: account.id,
      },
    });

    return account;
  }
}
