import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import axios from "axios";
import {
  MarketplaceAdsConnectionStatus,
  MarketplaceAdsOAuthExchangeContext,
  MarketplaceAdsPermissionStatus,
} from "../base/marketplace-ads.interface";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import { MarketplaceAdsConnectionRepository } from "../../marketplace-ads-connections/marketplace-ads-connection.repository";
import { buildShopeePublicSign } from "./shopee-signature";
import {
  SHOPEE_ADS_DEFAULT_TIMEOUT_MS,
  SHOPEE_ADS_ENDPOINT_PATHS,
  SHOPEE_ADS_REFRESH_WINDOW_MS,
  ShopeeAdsEndpoint,
} from "./shopee-ads.constants";
import { SHOPEE_DEFAULT_API_BASE_URL } from "./shopee.constants";
import { ShopeeAdsRateLimiter } from "./shopee-ads-rate-limiter";
import {
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "./errors/shopee-ads-api.error";
import { ShopeeAdsRateLimitError } from "./errors/shopee-ads-rate-limit.error";

interface ShopeeAdsTokenEnvelope {
  error?: string;
  message?: string;
  access_token?: string;
  refresh_token?: string;
  expire_in?: number;
  shop_id?: number;
  shop_id_list?: number[];
}

interface ShopeeAdsTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  shopId: string;
}

@Injectable()
export class ShopeeAdsOAuthService {
  constructor(
    private readonly rateLimiter: ShopeeAdsRateLimiter,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly adsConnectionRepository: MarketplaceAdsConnectionRepository,
  ) {}

  isConfigured(): boolean {
    return Boolean(
      process.env.SHOPEE_ADS_PARTNER_ID?.trim() &&
      process.env.SHOPEE_ADS_PARTNER_KEY?.trim() &&
      process.env.SHOPEE_ADS_REDIRECT_URI?.trim(),
    );
  }

  getAuthorizationUrl(state: string): string {
    const partnerId = this.partnerId();
    const path = SHOPEE_ADS_ENDPOINT_PATHS.authPartner;
    const timestamp = this.timestamp();
    const sign = buildShopeePublicSign({
      partnerId,
      path,
      timestamp,
      partnerKey: this.partnerKey(),
    });
    const redirect = new URL(this.redirectUri());
    redirect.searchParams.set("state", state);
    const query = new URLSearchParams({
      partner_id: partnerId,
      timestamp: String(timestamp),
      sign,
      redirect: redirect.toString(),
    });
    return `${this.baseUrl()}${path}?${query.toString()}`;
  }

  async exchangeCodeForTokens(
    code: string,
    context: MarketplaceAdsOAuthExchangeContext,
  ): Promise<MarketplaceAdsConnectionStatus> {
    const account = await this.accountRepository.findById(
      context.marketplaceAccountId,
    );
    if (!account || account.marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Conta Shopee não encontrada");
    }
    if (
      !account.isActive ||
      account.actionRequiredReason ||
      account.billingSuspendedAt
    ) {
      throw new BadRequestException("Conta Shopee base inativa");
    }
    this.assertSameShop(account.externalId, context.shopId);

    const tokens = await this.requestTokens(
      "getAccessToken",
      context.marketplaceAccountId,
      {
        code,
        partner_id: Number(this.partnerId()),
        shop_id: Number(context.shopId),
      },
      context.shopId,
    );
    this.assertSameShop(account.externalId, tokens.shopId);

    const connection = await this.adsConnectionRepository.upsertCredentials({
      marketplaceAccountId: context.marketplaceAccountId,
      externalShopId: tokens.shopId,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
    });
    return this.toStatus(connection);
  }

  async getValidToken(marketplaceAccountId: string): Promise<string> {
    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection) {
      throw new NotFoundException("Conexão Shopee Ads não encontrada");
    }
    if (!connection.isActive || connection.tokenStatus === "invalid") {
      throw new ShopeeAdsAuthenticationError(
        "ADS_CONNECTION_INACTIVE",
        "getValidToken",
      );
    }
    if (
      connection.tokenExpiresAt.getTime() - Date.now() >
      SHOPEE_ADS_REFRESH_WINDOW_MS
    ) {
      return connection.accessToken;
    }
    if (connection.isRefreshing) {
      const concurrentToken =
        await this.waitForConcurrentRefresh(marketplaceAccountId);
      if (concurrentToken) return concurrentToken;
    }
    return this.refreshAccessToken(marketplaceAccountId);
  }

  async refreshAccessToken(marketplaceAccountId: string): Promise<string> {
    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection) {
      throw new NotFoundException("Conexão Shopee Ads não encontrada");
    }
    const claimed = await this.adsConnectionRepository.tryClaimTokenRefresh(
      marketplaceAccountId,
      connection.refreshToken,
      new Date(),
    );
    if (!claimed) {
      const concurrentToken =
        await this.waitForConcurrentRefresh(marketplaceAccountId);
      if (concurrentToken) return concurrentToken;
      throw new ServiceUnavailableException(
        "Timeout aguardando refresh do token da Shopee Ads",
      );
    }

    try {
      const tokens = await this.requestTokens(
        "refreshAccessToken",
        marketplaceAccountId,
        {
          partner_id: Number(this.partnerId()),
          refresh_token: connection.refreshToken,
          shop_id: Number(connection.externalShopId),
        },
        connection.externalShopId,
      );
      this.assertSameShop(connection.externalShopId, tokens.shopId);
      await this.adsConnectionRepository.update(marketplaceAccountId, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
        isRefreshing: false,
        refreshClaimedAt: null,
        isActive: true,
        tokenStatus: "healthy",
        lastErrorCode: null,
      });
      return tokens.accessToken;
    } catch (error) {
      const invalid = this.isInvalidRefreshCredential(error);
      await this.adsConnectionRepository.update(marketplaceAccountId, {
        isRefreshing: false,
        refreshClaimedAt: null,
        ...(invalid ? { isActive: false, tokenStatus: "invalid" } : {}),
        lastErrorCode: this.safeErrorCode(error),
      });
      throw error;
    }
  }

  private async requestTokens(
    endpoint: "getAccessToken" | "refreshAccessToken",
    marketplaceAccountId: string,
    body: Record<string, unknown>,
    fallbackShopId: string,
  ): Promise<ShopeeAdsTokens> {
    const path = SHOPEE_ADS_ENDPOINT_PATHS[endpoint];
    const partnerId = this.partnerId();
    await this.rateLimiter.throttle(marketplaceAccountId, partnerId, endpoint);
    const timestamp = this.timestamp();
    const sign = buildShopeePublicSign({
      partnerId,
      path,
      timestamp,
      partnerKey: this.partnerKey(),
    });
    try {
      const response = await axios.post<ShopeeAdsTokenEnvelope>(
        `${this.baseUrl()}${path}`,
        body,
        {
          timeout: SHOPEE_ADS_DEFAULT_TIMEOUT_MS,
          headers: { "Content-Type": "application/json" },
          params: { partner_id: partnerId, timestamp, sign },
        },
      );
      return this.unwrapTokens(response.data, endpoint, fallbackShopId);
    } catch (error) {
      this.throwTypedTransportError(error, endpoint);
    }
  }

  private unwrapTokens(
    body: ShopeeAdsTokenEnvelope,
    endpoint: ShopeeAdsEndpoint,
    fallbackShopId: string,
  ): ShopeeAdsTokens {
    this.throwEnvelopeError(body.error, endpoint);
    if (!body.access_token || !body.refresh_token || !body.expire_in) {
      throw new ShopeeAdsApiError("INCOMPLETE_TOKEN_RESPONSE", endpoint, false);
    }
    const shopId = body.shop_id ?? body.shop_id_list?.[0];
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresIn: body.expire_in,
      shopId: String(shopId ?? fallbackShopId),
    };
  }

  private throwEnvelopeError(
    code: string | undefined,
    endpoint: ShopeeAdsEndpoint,
  ): void {
    if (!code) return;
    if (code === "error_rate_limit" || code === "error_limit") {
      throw new ShopeeAdsRateLimitError(endpoint);
    }
    if (
      code === "error_auth" ||
      code === "error_api_permission" ||
      code === "error_partner_key_expired"
    ) {
      throw new ShopeeAdsAuthenticationError(code, endpoint);
    }
    throw new ShopeeAdsApiError(code, endpoint, false);
  }

  private throwTypedTransportError(
    error: unknown,
    endpoint: ShopeeAdsEndpoint,
  ): never {
    if (
      error instanceof ShopeeAdsApiError ||
      error instanceof ShopeeAdsRateLimitError
    ) {
      throw error;
    }
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      if (status === 429) throw new ShopeeAdsRateLimitError(endpoint);
      if (status === 401 || status === 403) {
        throw new ShopeeAdsAuthenticationError(`HTTP_${status}`, endpoint);
      }
      throw new ShopeeAdsApiError(
        status ? `HTTP_${status}` : (error.code ?? "TRANSPORT_ERROR"),
        endpoint,
        !status || status >= 500,
      );
    }
    throw new ShopeeAdsApiError("UNKNOWN_TRANSPORT_ERROR", endpoint, true);
  }

  private assertSameShop(expected: string, actual: string): void {
    if (!/^\d+$/.test(actual) || expected !== actual) {
      throw new BadRequestException(
        "O shop_id autorizado no Shopee Ads não corresponde à conta conectada",
      );
    }
  }

  private async waitForConcurrentRefresh(
    marketplaceAccountId: string,
  ): Promise<string | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
      const connection =
        await this.adsConnectionRepository.findByMarketplaceAccountId(
          marketplaceAccountId,
        );
      if (
        connection &&
        connection.isActive &&
        !connection.isRefreshing &&
        connection.tokenStatus === "healthy" &&
        connection.tokenExpiresAt.getTime() > Date.now() + 60_000
      ) {
        return connection.accessToken;
      }
    }
    return null;
  }

  private toStatus(connection: {
    marketplaceAccountId: string;
    externalShopId: string;
    isActive: boolean;
    tokenStatus: string;
    permissionStatus: string;
    tokenExpiresAt: Date;
  }): MarketplaceAdsConnectionStatus {
    return {
      marketplaceAccountId: connection.marketplaceAccountId,
      externalShopId: connection.externalShopId,
      isActive: connection.isActive,
      tokenStatus: connection.tokenStatus,
      permissionStatus: this.permissionStatus(connection.permissionStatus),
      tokenExpiresAt: connection.tokenExpiresAt,
    };
  }

  private safeErrorCode(error: unknown): string {
    if (error instanceof ShopeeAdsApiError) return error.code;
    if (error instanceof ShopeeAdsRateLimitError) return "RATE_LIMIT";
    return "UNKNOWN_ERROR";
  }

  private isInvalidRefreshCredential(error: unknown): boolean {
    return (
      error instanceof ShopeeAdsAuthenticationError &&
      (error.code === "error_auth" || error.code === "HTTP_401")
    );
  }

  private permissionStatus(value: string): MarketplaceAdsPermissionStatus {
    if (
      value === "pending" ||
      value === "verified" ||
      value === "partial" ||
      value === "denied"
    ) {
      return value;
    }
    throw new ShopeeAdsApiError(
      "INVALID_PERMISSION_STATUS",
      "getValidToken",
      false,
    );
  }

  private partnerId(): string {
    const value = process.env.SHOPEE_ADS_PARTNER_ID?.trim();
    if (!value) {
      throw new BadRequestException("SHOPEE_ADS_PARTNER_ID não configurado");
    }
    return value;
  }

  private partnerKey(): string {
    const value = process.env.SHOPEE_ADS_PARTNER_KEY?.trim();
    if (!value) {
      throw new BadRequestException("SHOPEE_ADS_PARTNER_KEY não configurado");
    }
    return value;
  }

  private redirectUri(): string {
    const value = process.env.SHOPEE_ADS_REDIRECT_URI?.trim();
    if (!value) {
      throw new BadRequestException("SHOPEE_ADS_REDIRECT_URI não configurada");
    }
    return value;
  }

  private baseUrl(): string {
    return (
      process.env.SHOPEE_API_BASE_URL?.trim() ?? SHOPEE_DEFAULT_API_BASE_URL
    ).replace(/\/+$/, "");
  }

  private timestamp(): number {
    return Math.floor(Date.now() / 1000);
  }
}
