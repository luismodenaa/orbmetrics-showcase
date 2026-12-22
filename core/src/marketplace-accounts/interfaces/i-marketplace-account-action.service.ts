import type {
  MarketplaceAccount,
  MarketplaceAccountActionRequiredReason,
} from "@prisma/client";

export const MARKETPLACE_ACCOUNT_ACTION_SERVICE = Symbol(
  "MARKETPLACE_ACCOUNT_ACTION_SERVICE",
);

export interface IMarketplaceAccountActionService {
  requireAction(
    marketplaceAccountId: string,
    reason: MarketplaceAccountActionRequiredReason,
  ): Promise<void>;
  validateAndRelease(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<MarketplaceAccount>;
}
