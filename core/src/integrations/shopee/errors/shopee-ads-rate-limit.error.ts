import { MarketplaceRateLimitError } from "../../base/marketplace-rate-limit.error";

export class ShopeeAdsRateLimitError extends MarketplaceRateLimitError {
  constructor(endpoint: string) {
    super("SHOPEE_ADS", endpoint, `Shopee Ads rate limit em ${endpoint}`);
    this.name = "ShopeeAdsRateLimitError";
  }
}
