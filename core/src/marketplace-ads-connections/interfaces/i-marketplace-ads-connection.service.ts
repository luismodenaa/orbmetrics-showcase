export const MARKETPLACE_ADS_CONNECTION_SERVICE = Symbol(
  "MARKETPLACE_ADS_CONNECTION_SERVICE",
);

export type MarketplaceAdsConnectionSyncStatus =
  "IMPORTING" | "READY" | "RETRYING" | "RECONNECT_REQUIRED";

export interface MarketplaceAdsConnectionUserStatus {
  marketplaceAccountId: string;
  connected: boolean;
  syncStatus: MarketplaceAdsConnectionSyncStatus;
  lastSyncAt: Date | null;
}

export interface IMarketplaceAdsConnectionService {
  connectShopeeAds(
    marketplaceAccountId: string,
    code: string,
    callbackContext: { shopId: string },
  ): Promise<MarketplaceAdsConnectionUserStatus>;
  disconnect(userId: string, marketplaceAccountId: string): Promise<void>;
  getStatusForUser(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnectionUserStatus | null>;
  getStatusesForUser(
    userId: string,
  ): Promise<MarketplaceAdsConnectionUserStatus[]>;
  recordSyncFailure(
    marketplaceAccountId: string,
    errorCode: string,
  ): Promise<void>;
}
