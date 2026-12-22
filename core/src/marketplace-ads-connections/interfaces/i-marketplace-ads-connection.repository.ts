import type { MarketplaceAdsConnection, Prisma } from "@prisma/client";
import type { MarketplaceAdsPermissionStatus } from "../../integrations/base/marketplace-ads.interface";

export type { MarketplaceAdsConnection };

export type MarketplaceAdsConnectionUserStatusRecord = Pick<
  MarketplaceAdsConnection,
  | "marketplaceAccountId"
  | "isActive"
  | "tokenStatus"
  | "lastSyncAt"
  | "lastErrorCode"
>;

export interface UpsertMarketplaceAdsCredentialsData {
  marketplaceAccountId: string;
  externalShopId: string;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date;
}

export interface UpdateMarketplaceAdsConnectionData {
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: Date;
  isRefreshing?: boolean;
  refreshClaimedAt?: Date | null;
  isActive?: boolean;
  tokenStatus?: string;
  permissionStatus?: MarketplaceAdsPermissionStatus;
  coverage?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  lastSyncAt?: Date | null;
  lastErrorCode?: string | null;
}

export interface IMarketplaceAdsConnectionRepository {
  findByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnection | null>;
  findActiveByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnection | null>;
  findAllOwnedByUserId(
    userId: string,
  ): Promise<MarketplaceAdsConnectionUserStatusRecord[]>;
  upsertCredentials(
    data: UpsertMarketplaceAdsCredentialsData,
  ): Promise<MarketplaceAdsConnection>;
  update(
    marketplaceAccountId: string,
    data: UpdateMarketplaceAdsConnectionData,
  ): Promise<MarketplaceAdsConnection>;
  tryClaimTokenRefresh(
    marketplaceAccountId: string,
    expectedRefreshToken: string,
    claimedAt: Date,
  ): Promise<boolean>;
}
