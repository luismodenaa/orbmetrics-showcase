import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  IntegrationsService,
  MarketplaceAccountScopeService,
  MarketplaceAdsConnectionService,
  type IMarketplaceAdsIntegration,
} from "@orbmetrics/core";
import { createHash } from "node:crypto";
import type {
  ShopeeAdsBudgetQueryDto,
  ShopeeAdsDeletedItemsQueryDto,
  ShopeeAdsKeywordQueryDto,
  ShopeeAdsRoiQueryDto,
} from "./dto/shopee-ads-read.dto";

const ACCOUNT_STATE_TTL_SECONDS = 60;
const RECOMMENDATION_TTL_SECONDS = 15 * 60;

@Injectable()
export class ShopeeAdsReadService {
  constructor(
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly integrationsService: IntegrationsService,
    private readonly connectionService: MarketplaceAdsConnectionService,
    private readonly cacheService: CacheService,
  ) {}

  async getAccountState(userId: string, marketplaceAccountId: string) {
    const ads = await this.resolve(userId, marketplaceAccountId);
    return this.cached(
      "account-state",
      marketplaceAccountId,
      {},
      ACCOUNT_STATE_TTL_SECONDS,
      async () => {
        const [balance, toggles, facilShopRate] = await Promise.all([
          ads.getBalance(marketplaceAccountId),
          ads.getShopToggleInfo(marketplaceAccountId),
          ads.getAdsFacilShopRate(marketplaceAccountId),
        ]);
        return { balance, toggles, facilShopRate };
      },
    );
  }

  async getEligibility(userId: string, marketplaceAccountId: string) {
    const ads = await this.resolve(userId, marketplaceAccountId);
    return this.cached(
      "gms-eligibility",
      marketplaceAccountId,
      {},
      ACCOUNT_STATE_TTL_SECONDS,
      () => ads.checkGmsEligibility(marketplaceAccountId),
    );
  }

  async getRecommendedItems(userId: string, marketplaceAccountId: string) {
    const ads = await this.resolve(userId, marketplaceAccountId);
    return this.cached(
      "recommended-items",
      marketplaceAccountId,
      {},
      RECOMMENDATION_TTL_SECONDS,
      () => ads.getRecommendedItems(marketplaceAccountId),
    );
  }

  async getRecommendedKeywords(userId: string, dto: ShopeeAdsKeywordQueryDto) {
    const ads = await this.resolve(userId, dto.marketplaceAccountId);
    const params = { itemId: dto.itemId, inputKeyword: dto.inputKeyword };
    return this.cached(
      "recommended-keywords",
      dto.marketplaceAccountId,
      params,
      RECOMMENDATION_TTL_SECONDS,
      () => ads.getRecommendedKeywords(dto.marketplaceAccountId, params),
    );
  }

  async getBudgetSuggestion(userId: string, dto: ShopeeAdsBudgetQueryDto) {
    const ads = await this.resolve(userId, dto.marketplaceAccountId);
    const { marketplaceAccountId, ...params } = dto;
    return this.cached(
      "budget-suggestion",
      marketplaceAccountId,
      params,
      RECOMMENDATION_TTL_SECONDS,
      () => ads.getBudgetSuggestion(marketplaceAccountId, params),
    );
  }

  async getRecommendedRoiTarget(userId: string, dto: ShopeeAdsRoiQueryDto) {
    const ads = await this.resolve(userId, dto.marketplaceAccountId);
    const params = { itemId: dto.itemId, referenceId: dto.referenceId };
    return this.cached(
      "recommended-roi",
      dto.marketplaceAccountId,
      params,
      RECOMMENDATION_TTL_SECONDS,
      () => ads.getRecommendedRoiTarget(dto.marketplaceAccountId, params),
    );
  }

  async listDeletedItems(userId: string, dto: ShopeeAdsDeletedItemsQueryDto) {
    const ads = await this.resolve(userId, dto.marketplaceAccountId);
    return ads.listGmsDeletedItems(dto.marketplaceAccountId, {
      offset: dto.offset,
      limit: dto.limit,
    });
  }

  private async resolve(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<IMarketplaceAdsIntegration> {
    const scope = await this.scopeService.resolveWithAccounts(userId, {
      marketplace: Marketplace.SHOPEE,
      marketplaceAccountId,
    });
    if (scope.accounts.length !== 1) {
      throw new BadRequestException("Conta Shopee inválida");
    }
    const connection = await this.connectionService.getStatusForUser(
      userId,
      marketplaceAccountId,
    );
    if (
      !connection?.connected ||
      connection.syncStatus === "RECONNECT_REQUIRED"
    ) {
      throw new BadRequestException("Conexão Shopee Ads inativa ou inválida");
    }
    const ads = this.integrationsService.resolve(Marketplace.SHOPEE).ads;
    if (!ads?.isConfigured()) {
      throw new ServiceUnavailableException(
        "Integração Shopee Ads indisponível",
      );
    }
    return ads;
  }

  private async cached<T>(
    operation: string,
    marketplaceAccountId: string,
    params: unknown,
    ttlSeconds: number,
    load: () => Promise<T>,
  ): Promise<T> {
    const digest = createHash("sha256")
      .update(JSON.stringify(params))
      .digest("hex")
      .slice(0, 16);
    const key = `ads-read:shopee:${marketplaceAccountId}:${operation}:${digest}`;
    const cached = await this.cacheService.get<T>(key);
    if (cached !== null) return cached;
    const value = await load();
    await this.cacheService.set(key, value, ttlSeconds);
    return value;
  }
}
