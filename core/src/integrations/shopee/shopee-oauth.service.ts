import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import axios from "axios";
import {
  OAuthExchangeContext,
  OAuthTokens,
} from "../base/marketplace.types";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import { ShopeeRateLimiter } from "./shopee-rate-limiter";
import { ShopeeProxyService } from "./shopee-proxy.service";
import {
  SHOPEE_DEFAULT_API_BASE_URL,
  SHOPEE_ENDPOINT_PATHS,
} from "./shopee.constants";
import { buildShopeePublicSign } from "./shopee-signature";
import { ShopeeRateLimitError } from "./errors/shopee-rate-limit.error";

interface ShopeeTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expire_in?: number;
  shop_id?: number;
  shop_id_list?: number[];
  merchant_id?: number;
  merchant_id_list?: number[];
  error?: string;
  message?: string;
  request_id?: string;
}

@Injectable()
export class ShopeeOAuthService {
  constructor(
    private readonly proxy: ShopeeProxyService,
    private readonly rateLimiter: ShopeeRateLimiter,
    private readonly accountRepository: MarketplaceAccountRepository,
  ) {}

  getAuthorizationUrl(state: string, _codeChallenge: string): string {
    const partnerId = this.partnerId();
    const partnerKey = this.partnerKey();
    const timestamp = this.timestamp();
    const path = SHOPEE_ENDPOINT_PATHS.authPartner;
    const sign = buildShopeePublicSign({
      partnerId,
      path,
      timestamp,
      partnerKey,
    });

    const params = new URLSearchParams({
      partner_id: partnerId,
      timestamp: String(timestamp),
      sign,
      redirect: this.redirectUri(state),
    });

    return `${this.baseUrl()}${path}?${params.toString()}`;
  }

  async exchangeCodeForTokens(
    code: string,
    _codeVerifier: string,
    context?: OAuthExchangeContext,
  ): Promise<OAuthTokens> {
    const shopId = this.resolveShopId(context);
    await this.rateLimiter.throttle(`oauth:${shopId}`, "auth");

    const response = await this.publicPost<ShopeeTokenResponse>(
      SHOPEE_ENDPOINT_PATHS.getAccessToken,
      {
        code,
        partner_id: Number(this.partnerId()),
        shop_id: Number(shopId),
      },
      "oauth_exchange_code",
    );

    return this.toOAuthTokens(response, shopId);
  }

  async refreshAccessToken(
    refreshToken: string,
    marketplaceAccountId?: string,
    shopId?: string,
  ): Promise<OAuthTokens> {
    const resolvedShopId =
      shopId ?? (await this.shopIdFromAccountId(marketplaceAccountId));
    await this.rateLimiter.throttle(
      marketplaceAccountId ?? `oauth:${resolvedShopId}`,
      "auth",
    );

    const response = await this.publicPost<ShopeeTokenResponse>(
      SHOPEE_ENDPOINT_PATHS.refreshAccessToken,
      {
        partner_id: Number(this.partnerId()),
        refresh_token: refreshToken,
        shop_id: Number(resolvedShopId),
      },
      "oauth_refresh_token",
      marketplaceAccountId,
    );

    return this.toOAuthTokens(response, resolvedShopId);
  }

  private async publicPost<T>(
    path: string,
    body: Record<string, unknown>,
    requestName: string,
    marketplaceAccountId?: string,
  ): Promise<T> {
    const partnerId = this.partnerId();
    const timestamp = this.timestamp();
    const sign = buildShopeePublicSign({
      partnerId,
      path,
      timestamp,
      partnerKey: this.partnerKey(),
    });
    const params = {
      partner_id: partnerId,
      timestamp,
      sign,
    };

    try {
      const response = await this.proxy.post<ShopeeTokenResponse>(
        `${this.baseUrl()}${path}`,
        body,
        {
          params,
          headers: { "Content-Type": "application/json" },
        },
        { requestName, marketplaceAccountId },
      );
      return this.unwrap<T>(response.data, requestName);
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 429) {
        throw new ShopeeRateLimitError(requestName);
      }
      throw error;
    }
  }

  private unwrap<T>(body: ShopeeTokenResponse, requestName: string): T {
    if (body.error) {
      if (body.error === "error_rate_limit" || body.error === "error_limit") {
        throw new ShopeeRateLimitError(requestName);
      }
      if (
        body.error === "error_auth" ||
        body.error === "error_api_permission" ||
        body.error === "error_partner_key_expired"
      ) {
        throw new UnauthorizedException(body.message ?? body.error);
      }
      throw new BadGatewayException(body.message ?? body.error);
    }
    return body as T;
  }

  private toOAuthTokens(response: ShopeeTokenResponse, fallbackShopId: string): OAuthTokens {
    if (!response.access_token || !response.refresh_token || !response.expire_in) {
      throw new BadGatewayException("Resposta de token da Shopee incompleta");
    }
    const shopId =
      response.shop_id ??
      response.shop_id_list?.[0] ??
      Number(fallbackShopId);
    if (!shopId) {
      throw new BadGatewayException("Resposta de token da Shopee sem shop_id");
    }

    return {
      accessToken: response.access_token,
      refreshToken: response.refresh_token,
      expiresIn: response.expire_in,
      externalUserId: String(shopId),
    };
  }

  private resolveShopId(context?: OAuthExchangeContext): string {
    const fromContext = context?.shopId ?? null;
    const fromQuery = this.queryValue(context?.query?.shop_id);
    const shopId = fromContext ?? fromQuery;
    if (!shopId || !/^\d+$/.test(shopId)) {
      throw new BadRequestException(
        "Callback da Shopee sem shop_id. Refaça a autorização da loja.",
      );
    }
    return shopId;
  }

  private queryValue(value: string | string[] | undefined): string | null {
    if (Array.isArray(value)) return value[0] ?? null;
    return value ?? null;
  }

  private redirectUri(state: string): string {
    const redirect = process.env.SHOPEE_REDIRECT_URI?.trim();
    if (!redirect) {
      throw new BadRequestException("SHOPEE_REDIRECT_URI não configurada");
    }
    const url = new URL(redirect);
    url.searchParams.set("state", state);
    return url.toString();
  }

  private async shopIdFromAccountId(marketplaceAccountId?: string): Promise<string> {
    if (!marketplaceAccountId) {
      throw new BadRequestException("shop_id da Shopee ausente para refresh");
    }
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account?.externalId) {
      throw new BadRequestException("Conta Shopee não encontrada para refresh");
    }
    return account.externalId;
  }

  private timestamp(): number {
    return Math.floor(Date.now() / 1000);
  }

  private partnerId(): string {
    const value = process.env.SHOPEE_PARTNER_ID?.trim();
    if (!value) throw new BadRequestException("SHOPEE_PARTNER_ID não configurado");
    return value;
  }

  private partnerKey(): string {
    const value = process.env.SHOPEE_PARTNER_KEY?.trim();
    if (!value) throw new BadRequestException("SHOPEE_PARTNER_KEY não configurado");
    return value;
  }

  private baseUrl(): string {
    return (
      process.env.SHOPEE_API_BASE_URL?.trim() ?? SHOPEE_DEFAULT_API_BASE_URL
    ).replace(/\/+$/, "");
  }
}
