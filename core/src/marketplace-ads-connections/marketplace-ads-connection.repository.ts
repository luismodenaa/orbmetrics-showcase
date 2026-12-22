import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  IMarketplaceAdsConnectionRepository,
  MarketplaceAdsConnection,
  MarketplaceAdsConnectionUserStatusRecord,
  UpdateMarketplaceAdsConnectionData,
  UpsertMarketplaceAdsCredentialsData,
} from "./interfaces/i-marketplace-ads-connection.repository";
import { SHOPEE_ADS_REFRESH_CLAIM_TTL_MS } from "../integrations/shopee/shopee-ads.constants";

@Injectable()
export class MarketplaceAdsConnectionRepository implements IMarketplaceAdsConnectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnection | null> {
    return this.prisma.marketplaceAdsConnection.findUnique({
      where: { marketplaceAccountId },
    });
  }

  findActiveByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnection | null> {
    return this.prisma.marketplaceAdsConnection.findFirst({
      where: {
        marketplaceAccountId,
        isActive: true,
        tokenStatus: "healthy",
      },
    });
  }

  findAllOwnedByUserId(
    userId: string,
  ): Promise<MarketplaceAdsConnectionUserStatusRecord[]> {
    return this.prisma.marketplaceAdsConnection.findMany({
      where: {
        marketplaceAccount: {
          userId,
          marketplace: Marketplace.SHOPEE,
        },
      },
      orderBy: { createdAt: "asc" },
      select: {
        marketplaceAccountId: true,
        isActive: true,
        tokenStatus: true,
        lastSyncAt: true,
        lastErrorCode: true,
      },
    });
  }

  upsertCredentials(
    data: UpsertMarketplaceAdsCredentialsData,
  ): Promise<MarketplaceAdsConnection> {
    const credentials = {
      externalShopId: data.externalShopId,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      tokenExpiresAt: data.tokenExpiresAt,
      isRefreshing: false,
      refreshClaimedAt: null,
      isActive: true,
      tokenStatus: "healthy",
      permissionStatus: "verified",
      lastSyncAt: null,
      lastErrorCode: null,
    };

    return this.prisma.marketplaceAdsConnection.upsert({
      where: { marketplaceAccountId: data.marketplaceAccountId },
      create: {
        marketplaceAccountId: data.marketplaceAccountId,
        ...credentials,
      },
      update: credentials,
    });
  }

  update(
    marketplaceAccountId: string,
    data: UpdateMarketplaceAdsConnectionData,
  ): Promise<MarketplaceAdsConnection> {
    return this.prisma.marketplaceAdsConnection.update({
      where: { marketplaceAccountId },
      data,
    });
  }

  async tryClaimTokenRefresh(
    marketplaceAccountId: string,
    expectedRefreshToken: string,
    claimedAt: Date,
  ): Promise<boolean> {
    const result = await this.prisma.marketplaceAdsConnection.updateMany({
      where: {
        marketplaceAccountId,
        refreshToken: expectedRefreshToken,
        isActive: true,
        OR: [
          { isRefreshing: false },
          {
            isRefreshing: true,
            refreshClaimedAt: {
              lt: new Date(
                claimedAt.getTime() - SHOPEE_ADS_REFRESH_CLAIM_TTL_MS,
              ),
            },
          },
        ],
      },
      data: { isRefreshing: true, refreshClaimedAt: claimedAt },
    });
    return result.count === 1;
  }
}
