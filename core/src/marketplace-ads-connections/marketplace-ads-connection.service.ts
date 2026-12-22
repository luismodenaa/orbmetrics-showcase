import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { MarketplaceAdsConnectionStatus } from "../integrations/base/marketplace-ads.interface";
import { IntegrationsService } from "../integrations/integrations.service";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import {
  IMarketplaceAdsConnectionService,
  MarketplaceAdsConnectionSyncStatus,
  MarketplaceAdsConnectionUserStatus,
} from "./interfaces/i-marketplace-ads-connection.service";
import { MarketplaceAdsConnectionRepository } from "./marketplace-ads-connection.repository";

export class MarketplaceAdsShopMismatchError extends BadRequestException {
  constructor() {
    super("A loja autorizada no Shopee Ads não corresponde à conta conectada");
  }
}

@Injectable()
export class MarketplaceAdsConnectionService implements IMarketplaceAdsConnectionService {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly adsConnectionRepository: MarketplaceAdsConnectionRepository,
  ) {}

  async connectShopeeAds(
    marketplaceAccountId: string,
    code: string,
    callbackContext: { shopId: string },
  ): Promise<MarketplaceAdsConnectionUserStatus> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account || account.marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Conta Shopee não encontrada");
    }
    if (!account.isActive) {
      throw new ForbiddenException("Conta Shopee base inativa");
    }
    if (account.externalId !== callbackContext.shopId) {
      throw new MarketplaceAdsShopMismatchError();
    }

    const integration = this.integrationsService.resolve(Marketplace.SHOPEE);
    if (!integration.ads) {
      throw new ServiceUnavailableException(
        "Integração Shopee Ads não configurada",
      );
    }
    const status = await integration.ads.exchangeCodeForTokens(code, {
      marketplaceAccountId,
      shopId: callbackContext.shopId,
    });
    this.assertStatusMatchesAccount(account.externalId, status);

    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection) {
      throw new ServiceUnavailableException(
        "Conexão Shopee Ads não foi persistida",
      );
    }
    return this.toUserStatus(connection);
  }

  async disconnect(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<void> {
    await this.requireOwnedAccount(userId, marketplaceAccountId);
    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection) return;
    await this.adsConnectionRepository.update(marketplaceAccountId, {
      isActive: false,
      isRefreshing: false,
      refreshClaimedAt: null,
      tokenStatus: "disconnected",
      lastErrorCode: null,
    });
  }

  async getStatusForUser(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsConnectionUserStatus | null> {
    await this.requireOwnedAccount(userId, marketplaceAccountId);
    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    return connection ? this.toUserStatus(connection) : null;
  }

  async getStatusesForUser(
    userId: string,
  ): Promise<MarketplaceAdsConnectionUserStatus[]> {
    const connections =
      await this.adsConnectionRepository.findAllOwnedByUserId(userId);
    return connections.map((connection) => this.toUserStatus(connection));
  }

  async recordSyncFailure(
    marketplaceAccountId: string,
    errorCode: string,
  ): Promise<void> {
    await this.adsConnectionRepository.update(marketplaceAccountId, {
      lastErrorCode: errorCode,
    });
  }

  private async requireOwnedAccount(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<void> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account)
      throw new NotFoundException("Conta de marketplace não encontrada");
    if (account.userId !== userId) {
      throw new ForbiddenException("Conta de marketplace fora do escopo");
    }
  }

  private assertStatusMatchesAccount(
    externalShopId: string,
    status: MarketplaceAdsConnectionStatus,
  ): void {
    if (status.externalShopId !== externalShopId) {
      throw new MarketplaceAdsShopMismatchError();
    }
  }

  private toUserStatus(connection: {
    marketplaceAccountId: string;
    isActive: boolean;
    tokenStatus: string;
    lastSyncAt: Date | null;
    lastErrorCode: string | null;
  }): MarketplaceAdsConnectionUserStatus {
    const connected =
      connection.isActive && connection.tokenStatus === "healthy";
    return {
      marketplaceAccountId: connection.marketplaceAccountId,
      connected,
      syncStatus: this.syncStatus(connection),
      lastSyncAt: connection.lastSyncAt,
    };
  }

  private syncStatus(connection: {
    isActive: boolean;
    tokenStatus: string;
    lastSyncAt: Date | null;
    lastErrorCode: string | null;
  }): MarketplaceAdsConnectionSyncStatus {
    if (
      !connection.isActive ||
      connection.tokenStatus === "invalid" ||
      connection.lastErrorCode === "error_auth" ||
      connection.lastErrorCode === "HTTP_401" ||
      connection.lastErrorCode === "error_api_permission" ||
      connection.lastErrorCode === "HTTP_403"
    ) {
      return "RECONNECT_REQUIRED";
    }
    if (connection.lastErrorCode) return "RETRYING";
    return connection.lastSyncAt ? "READY" : "IMPORTING";
  }
}
