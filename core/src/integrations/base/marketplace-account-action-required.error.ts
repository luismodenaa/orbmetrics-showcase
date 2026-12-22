import { MarketplaceAccountActionRequiredReason } from "@prisma/client";

export const MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS = {
  SHOPEE_SELLER_REGISTRATION_REQUIRED:
    MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED,
} as const;

export type { MarketplaceAccountActionRequiredReason };

export class MarketplaceAccountActionRequiredError extends Error {
  constructor(
    readonly reason: MarketplaceAccountActionRequiredReason,
    readonly providerCode: string,
    message: string,
  ) {
    super(message);
    this.name = "MarketplaceAccountActionRequiredError";
  }
}
