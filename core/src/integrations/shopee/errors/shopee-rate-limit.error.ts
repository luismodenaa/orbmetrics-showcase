import { MarketplaceRateLimitError } from "../../base/marketplace-rate-limit.error";

export class ShopeeRateLimitError extends MarketplaceRateLimitError {
  constructor(endpoint: string) {
    super("SHOPEE", endpoint, `Shopee rate limit em ${endpoint}`);
    this.name = "ShopeeRateLimitError";
  }
}
