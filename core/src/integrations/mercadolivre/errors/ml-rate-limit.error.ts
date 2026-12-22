import { MarketplaceRateLimitError } from "../../base/marketplace-rate-limit.error";

export class MlRateLimitError extends MarketplaceRateLimitError {
  constructor(endpoint: string) {
    super("MERCADO_LIVRE", endpoint, `ML rate limit em ${endpoint}`);
    this.name = 'MlRateLimitError';
  }
}
