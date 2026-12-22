import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import axios, {
  type AxiosProxyConfig,
  type AxiosRequestConfig,
  type AxiosResponse,
} from "axios";
import { MarketplaceAuditLogService } from "../../audit-logs/marketplace-audit-log.service";

const ML_REQUEST_TIMEOUT_MS = 30_000;

type MercadoLivreRequestMethod = "GET" | "POST" | "PUT" | "DELETE";

interface MercadoLivreRequestContext {
  requestName: string;
  marketplaceAccountId?: string;
  auditResponseMode?: "shipment_projection";
}

@Injectable()
export class MercadoLivreTransportService {
  constructor(private readonly auditLogService: MarketplaceAuditLogService) {}

  get<T>(
    url: string,
    config: AxiosRequestConfig = {},
    context: MercadoLivreRequestContext,
  ): Promise<AxiosResponse<T>> {
    return this.executeRequest("GET", url, undefined, config, context);
  }

  post<T>(
    url: string,
    data?: unknown,
    config: AxiosRequestConfig = {},
    context?: MercadoLivreRequestContext,
  ): Promise<AxiosResponse<T>> {
    return this.executeRequest(
      "POST",
      url,
      data,
      config,
      context ?? { requestName: "ml_post" },
    );
  }

  put<T>(
    url: string,
    data?: unknown,
    config: AxiosRequestConfig = {},
    context?: MercadoLivreRequestContext,
  ): Promise<AxiosResponse<T>> {
    return this.executeRequest(
      "PUT",
      url,
      data,
      config,
      context ?? { requestName: "ml_put" },
    );
  }

  delete<T>(
    url: string,
    config: AxiosRequestConfig = {},
    context?: MercadoLivreRequestContext,
  ): Promise<AxiosResponse<T>> {
    return this.executeRequest(
      "DELETE",
      url,
      undefined,
      config,
      context ?? { requestName: "ml_delete" },
    );
  }

  private async executeRequest<T>(
    method: MercadoLivreRequestMethod,
    url: string,
    data: unknown,
    config: AxiosRequestConfig,
    context: MercadoLivreRequestContext,
  ): Promise<AxiosResponse<T>> {
    const startedAt = Date.now();
    try {
      const response = await this.dispatchRequest<T>(
        method,
        url,
        data,
        { ...config, timeout: config.timeout ?? ML_REQUEST_TIMEOUT_MS, proxy: false },
      );
      await this.recordExchange(
        method,
        url,
        data,
        config,
        context,
        Date.now() - startedAt,
        response,
      );
      return response;
    } catch (error) {
      await this.recordExchangeError(
        method,
        url,
        data,
        config,
        context,
        Date.now() - startedAt,
        error,
      );
      throw error;
    }
  }

  private dispatchRequest<T>(
    method: MercadoLivreRequestMethod,
    url: string,
    data: unknown,
    config: AxiosRequestConfig,
  ): Promise<AxiosResponse<T>> {
    switch (method) {
      case "GET":
        return axios.get<T>(url, config);
      case "POST":
        return axios.post<T>(url, data, config);
      case "PUT":
        return axios.put<T>(url, data, config);
      case "DELETE":
        return axios.delete<T>(url, config);
    }
  }

  private async recordExchange<T>(
    method: MercadoLivreRequestMethod,
    url: string,
    data: unknown,
    config: AxiosRequestConfig,
    context: MercadoLivreRequestContext,
    durationMs: number,
    response: AxiosResponse<T>,
  ): Promise<void> {
    await this.auditLogService.recordApiExchangeSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
      marketplaceAccountId: context.marketplaceAccountId,
      requestName: context.requestName,
      method,
      url,
      requestHeaders: config.headers,
      requestQuery: config.params,
      requestBody: data,
      responseStatus: response.status,
      responseHeaders: response.headers,
      responseBody: this.buildAuditResponseBody(context, response.data),
      durationMs,
    });
  }

  private async recordExchangeError(
    method: MercadoLivreRequestMethod,
    url: string,
    data: unknown,
    config: AxiosRequestConfig,
    context: MercadoLivreRequestContext,
    durationMs: number,
    error: unknown,
  ): Promise<void> {
    if (axios.isAxiosError(error)) {
      await this.auditLogService.recordApiExchangeSafe({
        marketplace: Marketplace.MERCADO_LIVRE,
        marketplaceAccountId: context.marketplaceAccountId,
        requestName: context.requestName,
        method,
        url,
        requestHeaders: config.headers,
        requestQuery: config.params,
        requestBody: data,
        responseStatus: error.response?.status ?? null,
        responseHeaders: error.response?.headers,
        responseBody: this.buildAuditErrorBody(context, error.response?.data),
        durationMs,
        errorCode: error.code ?? null,
        errorMessage: error.message,
      });
      return;
    }

    await this.auditLogService.recordApiExchangeSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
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

  private summarizeBulkResponse(value: unknown): unknown {
    if (!Array.isArray(value)) return { isArray: false };
    return {
      isArray: true,
      count: value.length,
      entries: value.slice(0, 20).map((entry: unknown) => {
        const record = this.asRecord(entry);
        const body = this.asRecord(record?.body);
        const status = record?.status_code;
        return {
          hasId: record?.id != null,
          idType: typeof record?.id,
          statusCode: typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
          statusType: typeof status,
          hasBody: body !== null,
          bodyIdType: typeof body?.id,
          matchesRootId: typeof record?.id === "string" && typeof body?.id === "string" && record.id === body.id,
        };
      }),
    };
  }

  private buildAuditResponseBody(
    context: MercadoLivreRequestContext,
    value: unknown,
  ): unknown {
    if (context.requestName === "getItemsBatch") return this.summarizeBulkResponse(value);
    if (context.auditResponseMode !== "shipment_projection") {
      return value;
    }

    if (context.requestName.startsWith("getShipmentDetails:")) {
      const record = this.asRecord(value);
      return {
        id: this.scalar(record?.id),
        status: this.scalar(record?.status),
        substatus: this.scalar(record?.substatus),
        date_created: this.scalar(record?.date_created),
        last_updated: this.scalar(record?.last_updated),
        logistic: this.projectLogistic(record?.logistic),
        dimensions: this.projectDimensions(record?.dimensions),
      };
    }

    if (context.requestName.startsWith("getShipmentOrders:")) {
      if (!Array.isArray(value)) return [];
      return value.map((entry) => {
        const record = this.asRecord(entry);
        return {
          order_id: this.scalar(record?.order_id),
          item_id: this.scalar(record?.item_id),
          variation_id: this.scalar(record?.variation_id),
          seller_id: this.scalar(record?.seller_id),
          requested_quantity: this.scalar(record?.requested_quantity),
        };
      });
    }

    if (context.requestName.startsWith("getShipmentCosts:")) {
      const record = this.asRecord(value);
      return {
        gross_amount: this.scalar(record?.gross_amount),
        receiver: this.projectShipmentCostParty(record?.receiver),
        senders: Array.isArray(record?.senders)
          ? record.senders.map((sender) =>
              this.projectShipmentCostParty(sender),
            )
          : [],
      };
    }

    return { sanitized: true };
  }

  private buildAuditErrorBody(
    context: MercadoLivreRequestContext,
    value: unknown,
  ): unknown {
    if (context.requestName === "getItemsBatch") return this.summarizeBulkResponse(value);
    if (context.auditResponseMode !== "shipment_projection") {
      return value;
    }

    const record = this.asRecord(value);
    return {
      error: this.scalar(record?.error),
      message: this.scalar(record?.message),
      status: this.scalar(record?.status),
    };
  }

  private projectLogistic(value: unknown): Record<string, unknown> | null {
    const record = this.asRecord(value);
    if (!record) return null;
    return {
      mode: this.scalar(record.mode),
      type: this.scalar(record.type),
      direction: this.scalar(record.direction),
    };
  }

  private projectDimensions(value: unknown): Record<string, unknown> | null {
    const record = this.asRecord(value);
    if (!record) return null;
    return {
      height: this.scalar(record.height),
      width: this.scalar(record.width),
      length: this.scalar(record.length),
      weight: this.scalar(record.weight),
    };
  }

  private projectShipmentCostParty(
    value: unknown,
  ): Record<string, unknown> | null {
    const record = this.asRecord(value);
    if (!record) return null;
    return {
      user_id: this.scalar(record.user_id),
      cost: this.scalar(record.cost),
      compensation: this.scalar(record.compensation),
      discounts: Array.isArray(record.discounts)
        ? record.discounts.map((entry) => {
            const discount = this.asRecord(entry);
            return {
              rate: this.scalar(discount?.rate),
              type: this.scalar(discount?.type),
              promoted_amount: this.scalar(discount?.promoted_amount),
            };
          })
        : [],
    };
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  }

  private scalar(value: unknown): string | number | boolean | null {
    return typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
      ? value
      : null;
  }

}
