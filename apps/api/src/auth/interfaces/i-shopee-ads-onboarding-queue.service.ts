export const SHOPEE_ADS_ONBOARDING_QUEUE = Symbol(
  "SHOPEE_ADS_ONBOARDING_QUEUE",
);

export interface IShopeeAdsOnboardingQueueService {
  enqueue(marketplaceAccountId: string, now?: Date): Promise<void>;
}
