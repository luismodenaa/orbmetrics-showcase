import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import { MarketplaceAuditLogService } from "../../audit-logs/marketplace-audit-log.service";

const SHOPEE_PROXY_TIMEOUT_MS = 120_000;

interface ShopeeProxyContext {
  requestName: string;
  marketplaceAccountId?: string;
}

@Injectable()
export class ShopeeProxyService {
  constructor(private readonly auditLogService: MarketplaceAuditLogService) {}

  get<T>(
    url: string,
    config: AxiosRequestConfig = {},
    context: ShopeeProxyContext,
  ): Promise<AxiosResponse<T>> {
    return this.executeRequest("GET", url, undefined, config, context, () =>
      axios.get<T>(url, this.withTimeout(config)),
    );
  }

  post<T>(
    url: string,
    data?: unknown,
    config: AxiosRequestConfig = {},
    context?: ShopeeProxyContext,
  ): Promise<AxiosResponse<T>> {
    const resolvedContext = context ?? { requestName: "shopee_post" };
    return this.executeRequest("POST", url, data, config, resolvedContext, () =>
      axios.post<T>(url, data, this.withTimeout(config)),
    );
  }

  private async executeRequest<T>(
    method: string,
    url: string,
    data: unknown,
    config: AxiosRequestConfig,
    context: ShopeeProxyContext,
    request: () => Promise<AxiosResponse<T>>,
  ): Promise<AxiosResponse<T>> {
    const startedAt = Date.now();
    try {
      const response = await request();
      await this.auditLogService.recordApiExchangeSafe({
        marketplace: Marketplace.SHOPEE,
        marketplaceAccountId: context.marketplaceAccountId,
        requestName: context.requestName,
        method,
        url,
        requestHeaders: config.headers,
        requestQuery: config.params,
        requestBody: data,
        responseStatus: response.status,
        responseHeaders: response.headers,
        responseBody: response.data,
        durationMs: Date.now() - startedAt,
      });
      return response;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      if (axios.isAxiosError(error)) {
        await this.auditLogService.recordApiExchangeSafe({
          marketplace: Marketplace.SHOPEE,
          marketplaceAccountId: context.marketplaceAccountId,
          requestName: context.requestName,
          method,
          url,
          requestHeaders: config.headers,
          requestQuery: config.params,
          requestBody: data,
          responseStatus: error.response?.status ?? null,
          responseHeaders: error.response?.headers,
          responseBody: error.response?.data,
          durationMs,
          errorCode: error.code ?? null,
          errorMessage: error.message,
        });
      } else {
        await this.auditLogService.recordApiExchangeSafe({
          marketplace: Marketplace.SHOPEE,
          marketplaceAccountId: context.marketplaceAccountId,
          requestName: context.requestName,
          method,
          url,
          requestHeaders: config.headers,
          requestQuery: config.params,
          requestBody: data,
          durationMs,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
      throw error;
    }
  }

  private withTimeout(config: AxiosRequestConfig): AxiosRequestConfig {
    return {
      ...config,
      timeout: config.timeout ?? SHOPEE_PROXY_TIMEOUT_MS,
    };
  }
}
