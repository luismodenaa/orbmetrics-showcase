export class MarketplaceRateLimitError extends Error {
  constructor(
    readonly marketplace: string,
    readonly endpoint: string,
    message?: string,
  ) {
    super(message ?? `${marketplace} rate limit em ${endpoint}`);
    this.name = "MarketplaceRateLimitError";
  }
}
