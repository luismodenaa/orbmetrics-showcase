import {
  Injectable,
  Logger,
  OnModuleInit,
  HttpException,
  UnauthorizedException,
  ServiceUnavailableException,
  BadGatewayException,
  NotFoundException,
} from "@nestjs/common";
import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import { CacheService } from "../../cache/cache.service";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import { MercadoLivreOAuthService } from "./mercadolivre-oauth.service";
import { MlRateLimiter, type Endpoint } from "./ml-rate-limiter";
import { MlRateLimitError } from "./errors/ml-rate-limit.error";
import {
  ML_RETRY_CONFIG,
  ML_TOKEN_REFRESH_COORDINATION,
} from "./ml-timing.config";
import {
  KnownShipmentEvidenceContext,
  NormalizedSeller,
  NormalizedOrder,
  OrdersBatchResult,
  NormalizedMarketplaceReturn,
  NormalizedPostPurchaseClaim,
  PostPurchaseClaimsSearchPage,
  PostPurchaseClaimsSearchParams,
  NormalizedItem,
  NormalizedItemVariation,
  AdsItemMetricFailure,
  AdsItemMetricsResult,
  AdsAuditMetricsSummary,
  AdsCampaignMetricsPage,
  AdsItemMetricsPage,
  ItemBatchResult,
  NormalizedAdsMetrics,
  NormalizedAdsItemMetrics,
  NormalizedAdsCampaignMetrics,
  AdvertiserInfo,
  SyncParams,
  ItemVisitTimeWindow,
  MarketplaceListingPriceState,
  MarketplaceListingPriceUpdateResult,
  MarketplaceOrderDiscounts,
  MarketplaceItemSkuUpdate,
  NormalizedPackageDimensions,
  NormalizedShipmentDiscount,
  NormalizedShipmentEvidence,
  NormalizedShipmentCostResult,
} from "../base/marketplace.types";
import { addDays, format, isValid, parseISO, subDays } from "date-fns";
import { parseMLDate } from "../../shared/utils/date.utils";
import { normalizeBrazilStateCode } from "../../shared/utils/brazil-state.utils";
import { MercadoLivreTransportService } from "./mercadolivre-transport.service";
import {
  classifyMlFailure,
  isMlSellerLightningOfferUnavailable,
} from "./ml-failure-classifier";

export const ML_API_BASE = "https://api.mercadolibre.com";
interface MLUserData {
  id: number;
  nickname: string;
  email: string;
  first_name?: string;
  last_name?: string;
  registration_date?: string;
  country_id?: string;
  address?: { city?: string; state?: string };
  seller_reputation?: {
    level_id?: string;
    power_seller_status?: string | null;
    transactions?: {
      total?: number;
      completed?: number;
      canceled?: number;
      ratings?: {
        positive?: number;
        negative?: number;
        neutral?: number;
      };
    };
    metrics?: {
      sales?: { period?: string; completed?: number };
      claims?: { rate?: number; value?: number };
      delayed_handling_time?: { rate?: number; value?: number };
      cancellations?: { rate?: number; value?: number };
    };
  };
}

interface MLOrderItem {
  item: {
    id: string;
    title: string;
    variation_id?: number | string | null;
    seller_sku?: string | null;
    listing_type_id?: string | null;
  };
  listing_type_id?: string | null;
  quantity: number;
  unit_price: number;
  full_unit_price?: number; // price before campaign/coupon discount
  gross_price?: number; // gross total for this line, including quantity
  currency_id: string;
  sale_fee?: number;
}

interface MLOrderResponse {
  id: number;
  status: string;
  total_amount: number;
  taxes_amount?: number; // GAP 12: impostos reportados pelo ML (pode ser undefined)
  currency_id: string;
  date_created: string;
  date_closed?: string; // data de confirmação do pagamento — usada pelo painel ML para agrupar vendas
  date_last_updated?: string;
  last_updated?: string;
  buyer?: { id: number; nickname: string };
  order_items: MLOrderItem[];
  shipping?: { id: number }; // ID do envio — usado para buscar /shipments/{id}/costs futuramente
  shipping_cost?: number; // custo de frete disponível diretamente na order (buyer cost — pode ser 0)
}

interface MLPostPurchaseClaimResponse {
  id?: number | string;
  resource_id?: number | string | null;
  resource?: string | null;
  status?: string | null;
  stage?: string | null;
  type?: string | null;
  reason_id?: string | null;
  related_entities?: unknown;
  players?: MLPostPurchaseClaimPlayer[] | null;
  date_created?: string | null;
  last_updated?: string | null;
}

interface MLPostPurchaseClaimPlayer {
  user_id?: number | string | null;
  role?: string | null;
  type?: string | null;
}

interface MLPostPurchaseClaimsSearchResponse {
  paging?: {
    total?: number;
    offset?: number;
    limit?: number;
  };
  data?: MLPostPurchaseClaimResponse[];
}

interface MLPostPurchaseReturnOrder {
  order_id?: number | string | null;
  item_id?: string | null;
  variation_id?: number | string | null;
  context_type?: string | null;
  total_quantity?: number | string | null;
  return_quantity?: number | string | null;
}

interface MLPostPurchaseReturnResponse {
  id?: number | string;
  last_updated?: string | null;
  refund_at?: string | null;
  date_closed?: string | null;
  resource_type?: string | null;
  date_created?: string | null;
  claim_id?: number | string | null;
  status_money?: string | null;
  resource_id?: number | string | null;
  orders?: MLPostPurchaseReturnOrder[];
  subtype?: string | null;
  status?: string | null;
  related_entities?: unknown;
}

interface MLItemAttribute {
  id?: string | null;
  name?: string | null;
  value_id?: string | null;
  value_name?: string | null;
  value_struct?: {
    number?: number | null;
    unit?: string | null;
  } | null;
}

interface MLItemVariation {
  id: number;
  attribute_combinations?: MLItemAttribute[];
  attributes?: MLItemAttribute[];
  available_quantity?: number;
  sold_quantity?: number;
  price?: number;
  picture_ids?: string[];
  seller_custom_field?: string | null;
  inventory_id?: string | null;
  user_product_id?: string | null;
}

interface MLItemSkuUpdateRequest {
  attributes?: Array<{ id: "SELLER_SKU"; value_name: string }>;
  variations?: Array<{
    id: string;
    attributes?: Array<{ id: "SELLER_SKU"; value_name: string }>;
  }>;
}

interface MLItemResponse {
  id: string;
  title: string;
  price: number;
  currency_id: string;
  status: string;
  thumbnail?: string;
  category_id?: string;
  permalink?: string;
  available_quantity: number;
  sold_quantity: number;
  health?: number;
  attributes?: MLItemAttribute[];
  variations?: MLItemVariation[];
  tags?: string[];
  shipping?: {
    mode?: string | null;
    logistic_type?: string | null;
    dimensions?: MLPackageDimensions | string | null;
  };
}

interface MLPackageDimensions {
  height?: number | string | null;
  width?: number | string | null;
  length?: number | string | null;
  weight?: number | string | null;
}

interface MLShipmentResponse {
  id?: number | string;
  status?: string | null;
  substatus?: string | null;
  date_created?: string | null;
  last_updated?: string | null;
  logistic?: {
    mode?: string | null;
    type?: string | null;
    direction?: string | null;
  } | null;
  dimensions?: MLPackageDimensions | null;
  destination?: {
    shipping_address?: {
      state?: {
        id?: string | null;
        name?: string | null;
      } | null;
    } | null;
  } | null;
  receiver_address?: {
    state?: {
      id?: string | null;
      name?: string | null;
    } | null;
  } | null;
}

interface MLShipmentOrderResponse {
  order_id?: number | string | null;
  item_id?: string | null;
  variation_id?: number | string | null;
  seller_id?: number | string | null;
  requested_quantity?: number | string | null;
}

interface MLShipmentCostDiscount {
  type?: string | null;
  rate?: number | string | null;
  promoted_amount?: number | string | null;
}

interface MLShipmentCostParty {
  user_id?: number | string | null;
  cost?: number | string | null;
  discounts?: MLShipmentCostDiscount[] | null;
}

interface MLShipmentCostsResponse {
  gross_amount?: number | string | null;
  receiver?: MLShipmentCostParty | null;
  senders?: MLShipmentCostParty[] | null;
}

interface MLVisitsTimeWindowPoint {
  date: string;
  total?: number;
}

interface MLItemVisitsTimeWindowResponse {
  item_id: string;
  date_from?: string;
  date_to?: string;
  total_visits?: number;
  results?: MLVisitsTimeWindowPoint[];
}

interface MLAccountVisitsTimeWindowResponse {
  user_id: number;
  results?: MLVisitsTimeWindowPoint[];
}

// O bulk retorna identidade e status no wrapper de cada item.
interface MLItemMultigetEntry {
  id: string;
  status_code: number;
  body?: MLItemResponse;
}

interface MLSearchItemsResponse {
  results: string[];
  paging: { total: number; offset: number; limit: number };
  scroll_id?: string | null;
}

interface MLPricingAutomationUserItemsResponse {
  items?: string[];
  paging?: {
    total?: number;
    offset?: number;
    limit?: number;
  };
}

interface MlGetOptions {
  auditResponseMode?: "shipment_projection";
}

interface MLCampaignListRow {
  id?: number;
  name?: string;
  status?: string;
  acos_target?: number | null;
  roas_target?: number | null;
  strategy?: string | null;
  budget?: number | string | null;
}

interface MLCampaignListResponse {
  paging: { total: number; offset: number; limit: number };
  results: MLCampaignListRow[];
}

interface MLAdsDailyRow {
  date?: string;
  clicks?: number;
  prints?: number;
  ctr?: number;
  cost?: number;
  cpc?: number;
  acos?: number;
  roas?: number;
  cvr?: number;
  sov?: number;
  direct_amount?: number;
  indirect_amount?: number;
  total_amount?: number;
  units_quantity?: number;
  organic_units_quantity?: number;
  organic_units_amount?: number;
  organic_items_quantity?: number;
  advertising_items_quantity?: number;
}

interface MLAdsDailyResponse {
  paging: { total: number; offset: number; limit: number };
  results: MLAdsDailyRow[];
}

interface MLAdsMetricsPayload {
  clicks?: number;
  prints?: number;
  cost?: number;
  cpc?: number;
  acos?: number;
  roas?: number;
  cvr?: number;
  sov?: number;
  direct_amount?: number;
  indirect_amount?: number;
  total_amount?: number;
  units_quantity?: number;
  organic_units_quantity?: number;
  organic_units_amount?: number;
  organic_items_quantity?: number;
  advertising_items_quantity?: number;
}

interface MLAdsSearchResponse<TRow> {
  paging?: { total?: number; offset?: number; limit?: number };
  results?: TRow[];
  metrics_summary?: MLAdsMetricsPayload;
  summary?: MLAdsMetricsPayload;
  metrics?: MLAdsMetricsPayload;
}

interface MLCampaignMetricsSearchRow extends MLCampaignListRow {
  campaign_id?: number | string;
  metrics?: MLAdsMetricsPayload;
}

interface MLAdsItemSearchResult {
  item_id?: string;
  campaign_id?: number;
  status?: string;
  metrics?: MLAdsMetricsPayload;
}

interface MLOrdersSearchResponse {
  results: MLOrderResponse[];
  paging: { total: number; offset: number; limit: number };
}

// ─── Promotions types ──────────────────────────────────────────────────────────

export interface MLSellerPromotion {
  id: string;
  type: string;
  status: string;
  start_date: string;
  finish_date: string;
  deadline_date?: string;
  name: string;
  sub_type?: string;
  benefits?: {
    type: string;
    meli_percent?: number;
    seller_percent?: number;
    name?: string;
    buy_quantity?: number;
    pay_quantity?: number;
    item_discount_percent?: number;
  };
}

export interface MLPromotionCandidate {
  id: string;
  item_id: string;
  promotion_id: string;
  type: string;
  status: { id: string };
}

export interface MLPromotionOffer {
  id: string;
  item_id: string;
  promotion_id: string;
  type: string;
  status: { id: string };
}

export interface MLPromotionItem {
  id: string;
  status: string;
  price?: number;
  original_price?: number;
  offer_id?: string;
  ref_id?: string;
  start_date?: string;
  end_date?: string;
  finish_date?: string;
  sub_type?: string;
  fixed_percentage?: number;
  fixed_amount?: number;
  meli_percentage?: number;
  seller_percentage?: number;
  min_discounted_price?: number;
  max_discounted_price?: number;
  suggested_discounted_price?: number | null;
  top_deal_price?: number;
  discount_percentage?: number;
  stock?: { min?: number; max?: number; remaining_stock?: number };
}

export interface MLListPromotionsResponse {
  results: MLSellerPromotion[];
  paging: { offset: number; limit: number; total: number };
}

export interface MLListPromotionItemsResponse {
  results: MLPromotionItem[];
  paging: {
    offset: number;
    limit: number;
    total?: number;
    searchAfter?: string;
  };
}

// ──────────────────────────────────────────────────────────────────────────────

const ML_TERMINAL_STATUSES = ["delivered", "cancelled", "invalid"];

@Injectable()
export class MercadoLivreApiService implements OnModuleInit {
  private readonly logger = new Logger(MercadoLivreApiService.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly mlOAuthService: MercadoLivreOAuthService,
    private readonly rateLimiter: MlRateLimiter,
    private readonly cacheService: CacheService,
    private readonly mlTransport: MercadoLivreTransportService,
  ) {}

  // GAP 10: Reseta flags isRefreshing presas de um crash anterior do servidor
  async onModuleInit(): Promise<void> {
    try {
      const staleBefore = new Date(
        Date.now() - ML_TOKEN_REFRESH_COORDINATION.staleClaimAfterMs,
      );
      const updatedCount =
        await this.accountRepository.resetStuckTokenRefreshes(staleBefore);
      if (updatedCount > 0) {
        this.logger.warn(
          `onModuleInit: resetadas ${updatedCount} conta(s) com isRefreshing=true preso`,
        );
      }
    } catch (err: unknown) {
      // O PrismaService já logou a mensagem de ECONNREFUSED — só re-lança
      throw err;
    }
  }

  // Timestamp com precisão de ms para identificar o intervalo real entre chamadas ao ML
  private _ts(): string {
    return new Date().toISOString(); // ex: 2026-03-30T15:28:22.347Z
  }

  /**
   * Executa fn() respeitando o rate limit do ML.
   *
   * Fluxo:
   *   1. Aguarda slot via MlRateLimiter.throttle() (Redis — compartilhado entre workers)
   *   2. Executa fn()
   *   3. Se falha transitória do provider (429/5xx/transporte): tenta novamente
   *   4. Se 429 na segunda tentativa: lança MlRateLimitError → processor reagenda em 30min
   *
   * @param accountId  marketplaceAccountId — chave estável para o rate limiter
   */
  private async withRetry<T>(
    fn: () => Promise<T>,
    context: string,
    endpoint: Endpoint,
    accountId: string,
  ): Promise<T> {
    const MAX_ATTEMPTS = ML_RETRY_CONFIG.maxAttempts;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await this.rateLimiter.throttle(accountId, endpoint);
      const t0 = Date.now();
      this.logger.log(
        `[ML] [${this._ts()}] → ${context} (tentativa ${attempt}/${MAX_ATTEMPTS})`,
      );
      try {
        const result = await fn();
        this.logger.log(
          `[ML] [${this._ts()}] ← OK ${context} | ${Date.now() - t0}ms`,
        );
        return result;
      } catch (err: unknown) {
        const ms = Date.now() - t0;
        const isCanceled =
          axios.isCancel(err) ||
          (axios.isAxiosError(err) && err.code === "ERR_CANCELED");
        const is429 = axios.isAxiosError(err) && err.response?.status === 429;
        const resolution = classifyMlFailure({
          statusCode: axios.isAxiosError(err)
            ? (err.response?.status ?? null)
            : null,
          errorMessage: axios.isAxiosError(err)
            ? err.response?.data
              ? this.stringifyProviderError(context, err.response.data)
              : err.message
            : err instanceof Error
              ? err.message
              : String(err),
        });
        const isRetryableMlFailure = resolution.retryable && !is429;

        if (isCanceled) {
          this.logger.log(
            `[ML] [${this._ts()}] ← CANCELED ${context} | ${ms}ms`,
          );
          throw err;
        }

        if (isRetryableMlFailure && attempt < MAX_ATTEMPTS) {
          const status = axios.isAxiosError(err)
            ? (err.response?.status ?? "NORESPONSE")
            : "NON_AXIOS";
          const code = axios.isAxiosError(err)
            ? (err.code ?? "NOCODE")
            : "NON_AXIOS";
          this.logger.warn(
            `[ML] [${this._ts()}] RETRY ${context} | ${ms}ms | status: ${status} | code: ${code} | cause: ${resolution.errorMessage}`,
          );
          continue;
        }

        if (!is429) {
          if (axios.isAxiosError(err)) {
            const status = err.response?.status ?? "NORESPONSE";
            const code = err.code ?? "NOCODE";
            const body = err.response?.data
              ? this.stringifyProviderError(context, err.response.data)
              : err.message;
            this.logger.error(
              `[ML] [${this._ts()}] ← ${status} ${context} | ${ms}ms | code: ${code} | body: ${body}`,
            );
          } else {
            this.logger.error(
              `[ML] [${this._ts()}] ← ERR ${context} | ${ms}ms | ${String(err)}`,
            );
          }
          throw this.withProviderErrorMessage(err, resolution.errorMessage);
        }

        if (attempt < MAX_ATTEMPTS) {
          // 429 — respeita retry-after ou aguarda 30s fixo antes da última tentativa
          const retryAfterSec = err.response?.headers?.["retry-after"];
          const waitMs = retryAfterSec
            ? parseInt(retryAfterSec as string, 10) * 1000
            : ML_RETRY_CONFIG.fallback429WaitMs;
          this.logger.warn(
            `[ML] [${this._ts()}] 429 ${context} | ${ms}ms — aguardando ${waitMs / 1000}s antes da última tentativa`,
          );
          await this._sleep(waitMs);
        } else {
          // Última tentativa também retornou 429 — propaga para o processor reagendar
          const body = axios.isAxiosError(err)
            ? this.stringifyProviderError(context, err.response?.data)
            : "";
          const finalError = new MlRateLimitError(
            `${context} — rate limit persistente após ${MAX_ATTEMPTS} tentativas | body: ${body}`,
          );
          this.logger.error(`[ML] [${this._ts()}] ${finalError.message}`);
          throw finalError;
        }
      }
    }

    // TypeScript: nunca alcançado (loop sempre retorna ou lança)
    throw new MlRateLimitError(`${context} — estado inesperado`);
  }

  private withProviderErrorMessage(error: unknown, message: string): unknown {
    if (error instanceof Error && message && error.message !== message) {
      error.message = message;
    }
    return error;
  }

  private stringifyProviderError(context: string, value: unknown): string {
    if (!context.startsWith("getShipment")) {
      return JSON.stringify(value) ?? "";
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return JSON.stringify({ message: String(value ?? "") });
    }
    const record = value as Record<string, unknown>;
    return JSON.stringify({
      error:
        typeof record.error === "string" ? record.error : undefined,
      message:
        typeof record.message === "string" ? record.message : undefined,
      status:
        typeof record.status === "number" ? record.status : undefined,
    });
  }

  private async getCachedOrFetch<T>(
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.cacheService.get<T>(key);
    if (cached !== null && cached !== undefined) {
      this.logger.debug(`[cache hit] ${key}`);
      return cached as T;
    }
    const result = await fetcher();
    await this.cacheService.set(key, result, ttlSeconds);
    return result;
  }

  private mlGet<T>(
    url: string,
    config: AxiosRequestConfig,
    requestName: string,
    marketplaceAccountId?: string,
    options?: MlGetOptions,
  ): Promise<AxiosResponse<T>> {
    return this.mlTransport.get<T>(url, config, {
      requestName,
      marketplaceAccountId,
      auditResponseMode: options?.auditResponseMode,
    });
  }

  private requireMarketplaceAccountId(
    marketplaceAccountId: string | undefined,
    context: string,
  ): string {
    if (!marketplaceAccountId) {
      throw new ServiceUnavailableException(
        `marketplaceAccountId é obrigatório para ${context} no Mercado Livre`,
      );
    }

    return marketplaceAccountId;
  }

  private describeAxiosError(err: unknown): {
    status: number | null;
    code: string | null;
    body: string;
    message: string;
  } {
    if (!axios.isAxiosError(err)) {
      return {
        status: null,
        code: null,
        body: "",
        message: String(err),
      };
    }

    const status = err.response?.status ?? null;
    const code = err.code ?? null;
    const body =
      err.response?.data !== undefined
        ? JSON.stringify(err.response.data)
        : err.message;
    const message =
      typeof err.response?.data?.message === "string"
        ? (err.response.data.message as string)
        : err.message;

    return { status, code, body, message };
  }

  private parseRequiredMlDate(
    rawValue: string | null | undefined,
    fieldName: string,
    context: string,
  ): Date {
    if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
      throw new BadGatewayException(
        `Mercado Livre retornou ${fieldName} ausente em ${context}`,
      );
    }

    const parsed = parseMLDate(rawValue);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadGatewayException(
        `Mercado Livre retornou ${fieldName} inválida em ${context}: ${rawValue}`,
      );
    }

    return parsed;
  }

  private parseOptionalMlDate(
    rawValue: string | null | undefined,
    fieldName: string,
    context: string,
  ): Date | null {
    if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
      return null;
    }

    const parsed = parseMLDate(rawValue);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadGatewayException(
        `Mercado Livre retornou ${fieldName} inválida em ${context}: ${rawValue}`,
      );
    }

    return parsed;
  }

  private hydrateNormalizedOrderDate(
    value: unknown,
    fieldName: string,
    context: string,
  ): Date {
    const parsed =
      value instanceof Date
        ? value
        : typeof value === "string"
          ? parseMLDate(value)
          : new Date(Number.NaN);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadGatewayException(
        `Pedido normalizado possui ${fieldName} inválida em ${context}`,
      );
    }
    return parsed;
  }

  private hydrateNormalizedOrderDates(
    order: NormalizedOrder,
    context: string,
  ): NormalizedOrder {
    return {
      ...order,
      dateCreated: this.hydrateNormalizedOrderDate(
        order.dateCreated,
        "dateCreated",
        context,
      ),
      dateClosed:
        order.dateClosed === undefined || order.dateClosed === null
          ? order.dateClosed
          : this.hydrateNormalizedOrderDate(
              order.dateClosed,
              "dateClosed",
              context,
            ),
      dateLastUpdated: this.hydrateNormalizedOrderDate(
        order.dateLastUpdated,
        "dateLastUpdated",
        context,
      ),
      financialSyncedAt:
        order.financialSyncedAt === undefined ||
        order.financialSyncedAt === null
          ? order.financialSyncedAt
          : this.hydrateNormalizedOrderDate(
              order.financialSyncedAt,
              "financialSyncedAt",
              context,
            ),
    };
  }

  private optionalString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const normalized = String(value).trim();
    return normalized.length > 0 ? normalized : null;
  }

  private optionalNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === "") return null;
    const normalized =
      typeof value === "string"
        ? Number(value.replace(",", "."))
        : Number(value);
    return Number.isFinite(normalized) ? normalized : null;
  }

  private roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private mapPostPurchaseClaim(
    row: MLPostPurchaseClaimResponse,
    fallbackClaimId?: string,
  ): NormalizedPostPurchaseClaim {
    const externalClaimId = this.optionalString(row.id) ?? fallbackClaimId;
    if (!externalClaimId) {
      throw new BadGatewayException(
        "Mercado Livre retornou reclamação sem id em post-purchase claims",
      );
    }

    const context = `post-purchase claim ${externalClaimId}`;
    return {
      externalClaimId,
      resource: this.optionalString(row.resource_id) ?? row.resource ?? null,
      status: row.status ?? null,
      stage: row.stage ?? null,
      type: row.type ?? null,
      reasonId: row.reason_id ?? null,
      relatedEntities: row.related_entities ?? null,
      raw: row,
      dateCreated: this.parseOptionalMlDate(
        row.date_created,
        "date_created",
        context,
      ),
      lastUpdated: this.parseOptionalMlDate(
        row.last_updated,
        "last_updated",
        context,
      ),
    };
  }

  private isSellerRespondentClaim(
    row: MLPostPurchaseClaimResponse,
    sellerId: string,
  ): boolean {
    if (!Array.isArray(row.players) || row.players.length === 0) {
      return true;
    }

    return row.players.some((player) => {
      const userId = this.optionalString(player.user_id);
      const role = player.role?.trim().toLowerCase();
      return userId === sellerId && role === "respondent";
    });
  }

  private mapPostPurchaseReturn(
    row: MLPostPurchaseReturnResponse,
    fallbackClaimId: string,
  ): NormalizedMarketplaceReturn {
    const externalReturnId = this.optionalString(row.id);
    if (!externalReturnId) {
      throw new BadGatewayException(
        "Mercado Livre retornou devolução sem id em post-purchase returns",
      );
    }

    const externalClaimId =
      this.optionalString(row.claim_id) ?? fallbackClaimId;
    const context = `post-purchase return ${externalReturnId}`;
    return {
      externalReturnId,
      externalClaimId,
      resourceType: row.resource_type ?? null,
      resourceId: this.optionalString(row.resource_id),
      subtype: row.subtype ?? null,
      status: row.status ?? null,
      statusMoney: row.status_money ?? null,
      refundAt: row.refund_at ?? null,
      orders: Array.isArray(row.orders)
        ? row.orders
            .map((order) => ({
              orderExternalId: this.optionalString(order.order_id) ?? "",
              itemId: order.item_id ?? null,
              variationId: this.optionalString(order.variation_id),
              contextType: order.context_type ?? null,
              totalQuantity: this.optionalNumber(order.total_quantity),
              returnQuantity: this.optionalNumber(order.return_quantity),
            }))
            .filter((order) => order.orderExternalId.length > 0)
        : [],
      raw: row,
      dateCreated: this.parseOptionalMlDate(
        row.date_created,
        "date_created",
        context,
      ),
      dateClosed: this.parseOptionalMlDate(
        row.date_closed,
        "date_closed",
        context,
      ),
      lastUpdated: this.parseOptionalMlDate(
        row.last_updated,
        "last_updated",
        context,
      ),
    };
  }

  private mapOrderItems(
    orderItems: MLOrderResponse["order_items"] | null | undefined,
    context: string,
  ): NormalizedOrder["orderItems"] {
    if (!Array.isArray(orderItems)) {
      throw new BadGatewayException(
        `Mercado Livre retornou order_items ausente em ${context}`,
      );
    }

    return orderItems.map((oi) => {
      const priceSignal = this.resolveOrderItemPriceSignal(oi);
      const listingTypeId =
        oi.listing_type_id ?? oi.item.listing_type_id ?? null;
      return {
        itemId: oi.item.id,
        title: oi.item.title,
        quantity: oi.quantity,
        unitPrice: oi.unit_price,
        fullUnitPrice: priceSignal.fullUnitPrice,
        variationId:
          oi.item.variation_id != null ? String(oi.item.variation_id) : null,
        sellerSku: oi.item.seller_sku ?? null,
        currencyId: oi.currency_id,
        listingTypeId,
        listingTypeLabel: this.mapListingTypeLabel(listingTypeId),
        saleFee: oi.sale_fee,
        discountAmount: priceSignal.discountAmount,
        raw: oi,
      };
    });
  }

  private resolveOrderItemPriceSignal(oi: MLOrderItem): {
    fullUnitPrice?: number;
    discountAmount: number;
  } {
    if (
      !Number.isFinite(oi.quantity) ||
      oi.quantity <= 0 ||
      !Number.isFinite(oi.unit_price)
    ) {
      return { discountAmount: 0 };
    }

    if (typeof oi.full_unit_price === "number" && oi.full_unit_price > 0) {
      return {
        fullUnitPrice: oi.full_unit_price,
        discountAmount: this.roundMoney(
          Math.max(0, (oi.full_unit_price - oi.unit_price) * oi.quantity),
        ),
      };
    }
    if (typeof oi.gross_price === "number" && oi.gross_price > 0) {
      const paidLineTotal = oi.unit_price * oi.quantity;
      return {
        fullUnitPrice:
          oi.quantity > 0
            ? this.roundMoney(oi.gross_price / oi.quantity)
            : undefined,
        discountAmount: this.roundMoney(
          Math.max(0, oi.gross_price - paidLineTotal),
        ),
      };
    }
    return { discountAmount: 0 };
  }

  private resolveSingleOrderLastUpdated(
    order: Pick<
      MLOrderResponse,
      | "id"
      | "date_last_updated"
      | "last_updated"
      | "date_closed"
      | "date_created"
    >,
    context: string,
  ): Date {
    const lastUpdated = this.parseOptionalMlDate(
      order.last_updated ?? order.date_last_updated,
      order.last_updated ? "last_updated" : "date_last_updated",
      context,
    );

    if (lastUpdated) {
      return lastUpdated;
    }

    const fallback =
      this.parseOptionalMlDate(order.date_closed, "date_closed", context) ??
      this.parseOptionalMlDate(order.date_created, "date_created", context);

    if (!fallback) {
      throw new BadGatewayException(
        `Mercado Livre retornou datas insuficientes para normalizar ${context}`,
      );
    }

    this.logger.warn(
      `[ML] [${this._ts()}] ${context} sem date_last_updated no GET /orders/{id}; usando fallback temporal`,
    );

    return fallback;
  }

  private mapListingTypeLabel(listingTypeId?: string | null): string | null {
    if (!listingTypeId) return null;

    if (listingTypeId === "gold_pro") return "Premium";
    if (listingTypeId === "gold_special") return "Clássico";
    if (listingTypeId === "free") return "Grátis";

    return listingTypeId;
  }

  /**
   * Retorna um access_token válido para a conta, refrescando se necessário.
   * Anti race-condition: usa flag isRefreshing.
   */
  async getValidToken(marketplaceAccountId: string): Promise<string> {
    const bufferMs = 5 * 60 * 1000; // 5 minutos de buffer
    for (
      let claimRound = 1;
      claimRound <= ML_TOKEN_REFRESH_COORDINATION.maxClaimRounds;
      claimRound++
    ) {
      const account =
        await this.accountRepository.findById(marketplaceAccountId);
      if (!account || !account.isActive) {
        throw new UnauthorizedException("Conta do marketplace não encontrada");
      }

      if (account.tokenExpiresAt.getTime() - Date.now() >= bufferMs) {
        return account.accessToken;
      }

      const claimed = await this.accountRepository.tryClaimTokenRefresh(
        marketplaceAccountId,
        account.refreshToken,
      );
      if (!claimed) {
        const completed = await this.waitForRefresh(marketplaceAccountId);
        if (!completed) {
          const released =
            await this.accountRepository.releaseStaleTokenRefreshClaim(
              marketplaceAccountId,
              account.refreshToken,
              new Date(
                Date.now() - ML_TOKEN_REFRESH_COORDINATION.staleClaimAfterMs,
              ),
            );
          if (released) {
            this.logger.warn(
              `Claim de refresh vencido recuperado para conta ${marketplaceAccountId}`,
            );
          }
        }
        continue;
      }

      try {
        const tokens = await this.mlOAuthService.refreshAccessToken(
          account.refreshToken,
          marketplaceAccountId,
        );
        const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000);

        await this.accountRepository.update(marketplaceAccountId, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt,
          isRefreshing: false,
          tokenStatus: "healthy",
        });

        return tokens.accessToken;
      } catch (err) {
        const isInvalidGrant =
          axios.isAxiosError(err) &&
          (err.response?.data as Record<string, unknown>)?.error ===
            "invalid_grant";

        await this.accountRepository.update(marketplaceAccountId, {
          isRefreshing: false,
          ...(isInvalidGrant
            ? { isActive: false, tokenStatus: "invalid" }
            : {}),
        });

        if (isInvalidGrant) {
          this.logger.warn(
            `invalid_grant para conta ${marketplaceAccountId} — marcada como desconectada`,
          );
          throw new UnauthorizedException(
            "Token de acesso revogado. Reconecte o Mercado Livre.",
          );
        }

        throw err;
      }
    }

    throw new ServiceUnavailableException(
      "Timeout: refresh do token do Mercado Livre não concluiu após nova tentativa coordenada",
    );
  }

  async getSellerInfo(
    accessToken: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedSeller> {
    try {
      const response = await this.mlGet<MLUserData>(
        `${ML_API_BASE}/users/me`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
        "getSellerInfo",
        marketplaceAccountId,
      );
      const u = response.data;
      return {
        externalId: String(u.id),
        marketplace: "MERCADO_LIVRE" as const,
        nickname: u.nickname,
        email: u.email,
        reputation: u.seller_reputation
          ? {
              level: u.seller_reputation.level_id ?? "",
              powerSellerStatus:
                u.seller_reputation.power_seller_status ?? null,
              positiveRatings:
                u.seller_reputation.transactions?.ratings?.positive,
              negativeRatings:
                u.seller_reputation.transactions?.ratings?.negative,
              neutralRatings:
                u.seller_reputation.transactions?.ratings?.neutral,
              totalTransactions: u.seller_reputation.transactions?.total,
              completedTransactions:
                u.seller_reputation.transactions?.completed,
              canceledTransactions: u.seller_reputation.transactions?.canceled,
              claimsRate: u.seller_reputation.metrics?.claims?.rate,
              delayedHandlingTimeRate:
                u.seller_reputation.metrics?.delayed_handling_time?.rate,
              cancellationsRate:
                u.seller_reputation.metrics?.cancellations?.rate,
              salesCompleted60d: u.seller_reputation.metrics?.sales?.completed,
            }
          : undefined,
      };
    } catch (err: unknown) {
      const message =
        axios.isAxiosError(err) && err.response?.data?.message
          ? (err.response.data.message as string)
          : "Falha ao buscar dados do seller no Mercado Livre";
      throw new BadGatewayException(message);
    }
  }

  async getOrders(
    accessToken: string,
    params: SyncParams,
  ): Promise<NormalizedOrder[]> {
    const result = await this.getOrdersDetailed(accessToken, params);
    return result.rows;
  }

  async getOrdersDetailed(
    accessToken: string,
    params: SyncParams,
  ): Promise<OrdersBatchResult> {
    const { sellerId, dateFrom, dateTo } = params;
    const orderDateFilter = params.orderDateFilter ?? "date_closed";
    const marketplaceAccountId = this.requireMarketplaceAccountId(
      params.marketplaceAccountId,
      "getOrders",
    );
    const from =
      dateFrom ??
      (() => {
        const d = new Date();
        d.setDate(d.getDate() - 90);
        return d;
      })();

    // Usa UTC — a API ML aceita ISO 8601 e interpreta corretamente
    const fromStr = from.toISOString();
    const toStr = dateTo?.toISOString();

    let offset = 0;
    const limit = 50;
    let total = 0;
    const orders: NormalizedOrder[] = [];
    const failures: OrdersBatchResult["failures"] = [];

    do {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<MLOrdersSearchResponse>(
            `${ML_API_BASE}/orders/search`,
            {
              params: {
                seller: sellerId,
                sort: "date_desc",
                [`order.${orderDateFilter}.from`]: fromStr,
                ...(toStr && { [`order.${orderDateFilter}.to`]: toStr }),
                limit,
                offset,
              },
              headers: { Authorization: `Bearer ${accessToken}` },
            },
            "getOrders",
            marketplaceAccountId,
          ),
        "getOrders",
        "orders",
        marketplaceAccountId,
      );

      total = data.paging.total;

      for (const o of data.results) {
        const orderContext = `order ${String(o.id)}`;
        try {
          orders.push({
            externalId: String(o.id),
            marketplace: "MERCADO_LIVRE" as const,
            buyerId: o.buyer?.id,
            buyerNickname: o.buyer?.nickname,
            status: o.status,
            totalAmount: o.total_amount,
            taxesAmount: o.taxes_amount ?? 0, // GAP 12
            shippingCost: o.shipping_cost ?? 0,
            shippingId:
              o.shipping?.id != null ? String(o.shipping.id) : undefined,
            currencyId: o.currency_id,
            orderItems: this.mapOrderItems(o.order_items, orderContext),
            dateCreated: this.parseRequiredMlDate(
              o.date_created,
              "date_created",
              orderContext,
            ),
            dateClosed: o.date_closed
              ? this.parseRequiredMlDate(
                  o.date_closed,
                  "date_closed",
                  orderContext,
                )
              : null,
            dateLastUpdated: this.parseRequiredMlDate(
              o.date_last_updated,
              "date_last_updated",
              orderContext,
            ),
          });
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          failures.push({
            externalId: String(o.id),
            statusCode: null,
            error: errorMessage,
            retryable: false,
          });
          this.logger.warn(
            `[getOrdersDetailed] Ignorando pedido ${String(o.id)} por falha unitária: ${errorMessage}`,
          );
        }
      }

      offset += limit;
    } while (offset < total);

    return { rows: orders, failures };
  }

  async getPostPurchaseClaim(
    accessToken: string,
    claimId: string,
    marketplaceAccountId: string,
  ): Promise<NormalizedPostPurchaseClaim> {
    const { data } = await this.withRetry(
      () =>
        this.mlGet<MLPostPurchaseClaimResponse>(
          `${ML_API_BASE}/post-purchase/v1/claims/${claimId}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
          `getPostPurchaseClaim:${claimId}`,
          marketplaceAccountId,
        ),
      `getPostPurchaseClaim(${claimId})`,
      "post_purchase",
      marketplaceAccountId,
    );

    return this.mapPostPurchaseClaim(data, claimId);
  }

  async searchPostPurchaseClaims(
    accessToken: string,
    params: PostPurchaseClaimsSearchParams,
    marketplaceAccountId: string,
  ): Promise<PostPurchaseClaimsSearchPage> {
    const limit = Math.min(Math.max(params.limit ?? 100, 1), 100);
    const offset = Math.max(params.offset ?? 0, 0);
    const dateField = params.dateField ?? "last_updated";
    const range = [
      `${dateField}:after:${params.dateFrom.toISOString()}`,
      `before:${params.dateTo.toISOString()}`,
    ].join(",");

    const { data } = await this.withRetry(
      () =>
        this.mlGet<MLPostPurchaseClaimsSearchResponse>(
          `${ML_API_BASE}/post-purchase/v1/claims/search`,
          {
            params: {
              "players.user_id": params.sellerId,
              "players.role": "respondent",
              ...(params.status ? { status: params.status } : {}),
              range,
              sort: `${dateField}:asc`,
              limit,
              offset,
            },
            headers: { Authorization: `Bearer ${accessToken}` },
          },
          `searchPostPurchaseClaims:${params.sellerId}:${params.status ?? "all"}:${dateField}:${offset}`,
          marketplaceAccountId,
        ),
      `searchPostPurchaseClaims(${params.sellerId}, ${params.status ?? "all"}, ${dateField}, offset=${offset})`,
      "post_purchase",
      marketplaceAccountId,
    );

    const rows = Array.isArray(data.data) ? data.data : [];
    const sellerRows = rows.filter((row) =>
      this.isSellerRespondentClaim(row, params.sellerId),
    );
    return {
      claims: sellerRows.map((row) => this.mapPostPurchaseClaim(row)),
      total: data.paging?.total ?? rows.length,
      limit: data.paging?.limit ?? limit,
      offset: data.paging?.offset ?? offset,
    };
  }

  async getPostPurchaseClaimReturns(
    accessToken: string,
    claimId: string,
    marketplaceAccountId: string,
  ): Promise<NormalizedMarketplaceReturn[]> {
    let data: MLPostPurchaseReturnResponse | MLPostPurchaseReturnResponse[];
    try {
      const response = await this.withRetry(
        () =>
          this.mlGet<
            MLPostPurchaseReturnResponse | MLPostPurchaseReturnResponse[]
          >(
            `${ML_API_BASE}/post-purchase/v2/claims/${claimId}/returns`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
            `getPostPurchaseClaimReturns:${claimId}`,
            marketplaceAccountId,
          ),
        `getPostPurchaseClaimReturns(${claimId})`,
        "post_purchase",
        marketplaceAccountId,
      );
      data = response.data;
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 404) {
        return [];
      }
      throw err;
    }

    const rows = Array.isArray(data) ? data : [data];
    return rows
      .filter((row) => row && this.optionalString(row.id))
      .map((row) => this.mapPostPurchaseReturn(row, claimId));
  }

  async getItems(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<NormalizedItem[]> {
    const discovery = await this.discoverAllItemIds(
      accessToken,
      externalSellerId,
      accountId,
    );
    const allItemIds = discovery.itemIds;
    if (allItemIds.length === 0) return [];

    const items: NormalizedItem[] = [];

    // Multiget em batches de 20 (limite do ML)
    for (let i = 0; i < allItemIds.length; i += 20) {
      const batch = allItemIds.slice(i, i + 20);
      items.push(...(await this.getItemsBatch(accessToken, batch, accountId)));
    }

    return items;
  }

  async discoverAllItemIds(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<{ itemIds: string[]; total: number; usedScan: boolean }> {
    const firstPage = await this.searchItemsPage(
      accessToken,
      externalSellerId,
      undefined,
      0,
      "last_updated_desc",
      accountId,
    );

    if (firstPage.total > 1000) {
      const itemIds = await this.searchItemsScan(
        accessToken,
        externalSellerId,
        accountId,
      );
      return { itemIds, total: itemIds.length, usedScan: true };
    }

    const itemIds = [...firstPage.itemIds];
    let offset = firstPage.limit;
    while (offset < firstPage.total) {
      const page = await this.searchItemsPage(
        accessToken,
        externalSellerId,
        undefined,
        offset,
        "last_updated_desc",
        accountId,
      );
      itemIds.push(...page.itemIds);
      offset += page.limit;
    }

    return { itemIds, total: firstPage.total, usedScan: false };
  }

  async searchItemsScan(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<string[]> {
    const key = this.requireMarketplaceAccountId(accountId, "searchItemsScan");
    const itemIds: string[] = [];
    let scrollId: string | null | undefined = undefined;

    do {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<MLSearchItemsResponse>(
            `${ML_API_BASE}/users/${externalSellerId}/items/search`,
            {
              params: {
                search_type: "scan",
                ...(scrollId ? { scroll_id: scrollId } : {}),
              },
              headers: { Authorization: `Bearer ${accessToken}` },
            },
            `getItemsScan${scrollId ? "Scroll" : "Start"}`,
            key,
          ),
        `getItems(scan${scrollId ? ":scroll" : ""})`,
        "items_search",
        key,
      );

      itemIds.push(...(data.results ?? []));
      scrollId = data.scroll_id ?? scrollId ?? null;
      if (!data.results?.length) break;
    } while (scrollId);

    return itemIds;
  }

  async searchItemsPage(
    accessToken: string,
    externalSellerId: string,
    status: "active" | "paused" | "closed" | undefined,
    offset: number,
    order?: string,
    accountId?: string,
  ): Promise<{ itemIds: string[]; total: number; limit: number }> {
    const limit = 100;
    const key = this.requireMarketplaceAccountId(accountId, "searchItemsPage");
    const { data: searchData } = await this.withRetry(
      () =>
        this.mlGet<MLSearchItemsResponse>(
          `${ML_API_BASE}/users/${externalSellerId}/items/search`,
          {
            params: {
              limit,
              offset,
              ...(status ? { status } : {}),
              ...(order ? { orders: order } : {}),
            },
            headers: { Authorization: `Bearer ${accessToken}` },
          },
          `searchItemsPage${status ? `:${status}` : ""}${order ? `:${order}` : ""}`,
          key,
        ),
      `getItems(search${status ? `:${status}` : ""}${order ? `:${order}` : ""})`,
      "items_search",
      key,
    );

    return {
      itemIds: searchData.results,
      total: searchData.paging.total,
      limit,
    };
  }

  async getItemsBatch(
    accessToken: string,
    itemIds: string[],
    accountId?: string,
  ): Promise<NormalizedItem[]> {
    const result = await this.getItemsBatchDetailed(
      accessToken,
      itemIds,
      accountId,
    );
    return result.rows;
  }

  async getItemsBatchDetailed(
    accessToken: string,
    itemIds: string[],
    accountId?: string,
  ): Promise<ItemBatchResult> {
    if (itemIds.length === 0) return { rows: [], failures: [] };

    const key = this.requireMarketplaceAccountId(accountId, "getItemsBatch");
    const { data } = await this.withRetry(
      () =>
        this.mlGet<MLItemMultigetEntry[]>(
          `${ML_API_BASE}/items/bulk`,
          {
            params: {
              ids: itemIds.join(","),
            },
            headers: { Authorization: `Bearer ${accessToken}` },
          },
          "getItemsBatch",
          key,
        ),
      "getItems(multiget)",
      "items_multiget",
      key,
    );

    // Não exponha resultados parciais: o checkpoint só pode avançar se todos
    // os wrappers solicitados forem inequívocos e estruturalmente válidos.
    const invalidBatch = () => new BadGatewayException("Resposta inválida do bulk de itens");
    if (!Array.isArray(data)) throw invalidBatch();
    const requestedIds = new Set(itemIds);
    const seenIds = new Set<string>();
    for (const entry of data) {
      if (!entry || typeof entry.id !== "string" || !requestedIds.has(entry.id) || seenIds.has(entry.id)
        || !Number.isInteger(entry.status_code)
        || (entry.status_code !== 200 && (entry.status_code < 400 || entry.status_code > 599))
        || (entry.status_code === 200 && (!entry.body || entry.body.id !== entry.id))) {
        throw invalidBatch();
      }
      seenIds.add(entry.id);
    }
    if (seenIds.size !== requestedIds.size) throw invalidBatch();

    const items: NormalizedItem[] = [];
    const failures: ItemBatchResult["failures"] = [];
    for (const entry of data) {
      if (entry.status_code !== 200) {
        const statusCode = entry.status_code;
        const resolution = classifyMlFailure({
          statusCode,
          errorMessage:
            typeof (entry.body as { message?: unknown } | undefined)
              ?.message === "string"
              ? ((entry.body as { message?: string }).message as string)
              : `Falha ao buscar item em multiget (code=${statusCode ?? "ERR"})`,
        });
        failures.push({
          externalId: entry.id,
          statusCode: resolution.statusCode ?? statusCode,
          error: resolution.errorMessage,
          retryable: resolution.retryable,
        });
        continue;
      }

      const item = entry.body!;
      items.push({
        externalId: item.id,
        marketplace: "MERCADO_LIVRE" as const,
        title: item.title,
        price: item.price,
        currencyId: item.currency_id,
        status: item.status,
        thumbnail: item.thumbnail,
        categoryId: item.category_id,
        permalink: item.permalink,
        availableQty: item.available_quantity,
        soldQty: item.sold_quantity,
        visits: 0,
        healthScore: item.health ?? undefined,
        sku: this._extractItemSellerSku(item),
        variations: this._normalizeItemVariations(item),
        listingPackage: this._normalizeListingPackage(item),
      });
    }

    return { rows: items, failures };
  }

  async getItemVisitsTimeWindow(
    accessToken: string,
    itemIds: string[],
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
    accountId?: string,
  ): Promise<ItemVisitTimeWindow[]> {
    if (itemIds.length === 0) return [];

    const key = this.requireMarketplaceAccountId(
      accountId,
      "getItemVisitsTimeWindow",
    );
    const rows: ItemVisitTimeWindow[] = [];

    for (const itemId of itemIds) {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<MLItemVisitsTimeWindowResponse>(
            `${ML_API_BASE}/items/${itemId}/visits/time_window`,
            {
              params: {
                last: params.last,
                unit: params.unit,
                ...(params.ending ? { ending: params.ending } : {}),
              },
              headers: { Authorization: `Bearer ${accessToken}` },
            },
            "getItemVisitsTimeWindow",
            key,
          ),
        "getItemVisitsTimeWindow",
        "visits",
        key,
      );

      if (data?.item_id !== itemId) continue;

      const ending = params.ending;
      const requestedStart = ending && isValid(parseISO(ending)) && params.last > 0
        ? format(subDays(parseISO(ending), params.last), "yyyy-MM-dd")
        : null;
      const requestedEnd = ending && isValid(parseISO(ending)) ? format(parseISO(ending), "yyyy-MM-dd") : null;
      const rawPoints = Array.isArray(data.results) ? data.results : [];
      const responseStart = typeof data.date_from === "string" && isValid(parseISO(data.date_from))
        ? data.date_from.slice(0, 10) : null;
      const responseEnd = typeof data.date_to === "string" && isValid(parseISO(data.date_to))
        ? data.date_to.slice(0, 10) : null;
      const byDay = new Map<string, number>();
      const seenDays = new Set<string>();
      for (const point of rawPoints) {
        if (typeof point?.date !== "string" ||
          !/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.0+)?Z)?$/.test(point.date) ||
          !isValid(parseISO(point.date))) continue;
        const key = point.date.slice(0, 10);
        if (seenDays.has(key)) {
          byDay.delete(key);
          continue;
        }
        seenDays.add(key);
        const total = point.total;
        if (typeof total === "number" && Number.isSafeInteger(total) && total >= 0) {
          byDay.set(key, total);
        }
      }
      // Alguns retornos incluem um ponto em ending no total. Valide a soma
      // da resposta inteira antes de completar a janela exclusiva do caller.
      const completeSparseWindow = Array.isArray(data.results) &&
        requestedStart !== null && requestedEnd !== null &&
        responseStart === requestedStart && responseEnd === requestedEnd &&
        byDay.size === rawPoints.length &&
        [...byDay.keys()].every((key) => key >= requestedStart && key <= requestedEnd) &&
        [...byDay.values()].reduce((sum, visits) => sum + visits, 0) === data.total_visits;
      if (completeSparseWindow) {
        for (let date = parseISO(requestedStart); format(date, "yyyy-MM-dd") < requestedEnd; date = addDays(date, 1)) {
          const key = format(date, "yyyy-MM-dd");
          if (!byDay.has(key)) byDay.set(key, 0);
        }
      }
      rows.push({
        externalId: data.item_id,
        results: [...byDay].map(([key, visits]) => ({
          date: new Date(`${key}T00:00:00.000Z`),
          visits,
        })),
      });
    }

    return rows;
  }

  async getAccountVisitsTimeWindow(
    accessToken: string,
    externalSellerId: string,
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
    accountId?: string,
  ): Promise<{ results: Array<{ date: Date; visits: number }> }> {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "getAccountVisitsTimeWindow",
    );
    const { data } = await this.withRetry(
      () =>
        this.mlGet<MLAccountVisitsTimeWindowResponse>(
          `${ML_API_BASE}/users/${externalSellerId}/items_visits/time_window`,
          {
            params: {
              last: params.last,
              unit: params.unit,
              ...(params.ending ? { ending: params.ending } : {}),
            },
            headers: { Authorization: `Bearer ${accessToken}` },
          },
          "getAccountVisitsTimeWindow",
          key,
        ),
      "getAccountVisitsTimeWindow",
      "visits",
      key,
    );

    return {
      results: (data.results ?? [])
        .filter((point) => typeof point?.date === "string")
        .map((point) => ({
          date: parseISO(point.date),
          visits: point.total ?? 0,
        })),
    };
  }

  // ─── Single Order (para webhooks) ──────────────────────────────────────────

  async getSingleOrder(
    accessToken: string,
    orderId: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedOrder> {
    const throttleAccountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getSingleOrder",
    );
    const cacheKey = `ml:order:${orderId}`;
    const fetchOrder = async (): Promise<NormalizedOrder> => {
      try {
        const { data: o } = await this.withRetry(
          () =>
            this.mlGet<MLOrderResponse>(
              `${ML_API_BASE}/orders/${orderId}`,
              { headers: { Authorization: `Bearer ${accessToken}` } },
              `getSingleOrder:${orderId}`,
              throttleAccountId,
            ),
          `getSingleOrder(${orderId})`,
          "orders",
          throttleAccountId,
        );
        const orderContext = `order ${orderId}`;
        const normalized: NormalizedOrder = {
          externalId: String(o.id),
          marketplace: "MERCADO_LIVRE" as const,
          buyerId: o.buyer?.id,
          buyerNickname: o.buyer?.nickname,
          status: o.status,
          totalAmount: o.total_amount,
          taxesAmount: o.taxes_amount ?? 0, // GAP 12
          shippingCost: o.shipping_cost ?? 0,
          shippingId:
            o.shipping?.id != null ? String(o.shipping.id) : undefined,
          currencyId: o.currency_id,
          orderItems: this.mapOrderItems(o.order_items, orderContext),
          dateCreated: this.parseRequiredMlDate(
            o.date_created,
            "date_created",
            orderContext,
          ),
          dateClosed: o.date_closed
            ? this.parseRequiredMlDate(
                o.date_closed,
                "date_closed",
                orderContext,
              )
            : null,
          dateLastUpdated: this.resolveSingleOrderLastUpdated(o, orderContext),
        };
        // Pedidos em status terminal nunca mudam — cache permanente na prática
        if (ML_TERMINAL_STATUSES.includes(o.status)) {
          await this.cacheService.set(cacheKey, normalized, 86400 * 365);
          this.logger.debug(`[cache hit] ${cacheKey} (terminal)`);
        }
        return normalized;
      } catch (err: unknown) {
        if (err instanceof MlRateLimitError || err instanceof HttpException) {
          throw err;
        }

        const details = this.describeAxiosError(err);
        this.logger.error(
          `[ML] [${this._ts()}] getSingleOrder(${orderId}) failed | status=${details.status ?? "NORESPONSE"} code=${details.code ?? "NO_CODE"} account=${throttleAccountId} | body: ${details.body}`,
        );

        if (axios.isAxiosError(err) && err.response?.status === 404) {
          throw new NotFoundException(
            details.message ||
              `Order ${orderId} não encontrada no Mercado Livre`,
          );
        }

        const message =
          details.message ||
          `Falha ao buscar order ${orderId} no Mercado Livre`;
        throw new BadGatewayException(message);
      }
    };
    const normalizedOrder = await this.getCachedOrFetch(
      cacheKey,
      300,
      fetchOrder,
    );
    return this.hydrateNormalizedOrderDates(
      normalizedOrder,
      `order ${orderId}`,
    );
  }

  async getOrderDiscounts(
    marketplaceAccountId: string,
    orderId: string,
  ): Promise<MarketplaceOrderDiscounts | null> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getOrderDiscounts",
    );
    const accessToken = await this.getValidToken(accountId);
    const cacheKey = `ml:order-discounts:${accountId}:${orderId}`;

    return this.getCachedOrFetch(cacheKey, 300, async () => {
      try {
        const { data } = await this.withRetry(
          () =>
            this.mlGet<unknown>(
              `${ML_API_BASE}/orders/${orderId}/discounts`,
              { headers: { Authorization: `Bearer ${accessToken}` } },
              `getOrderDiscounts:${orderId}`,
              accountId,
            ),
          `getOrderDiscounts(${orderId})`,
          "orders",
          accountId,
        );

        return { orderId, raw: data };
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          return null;
        }
        throw err;
      }
    });
  }

  // ─── Shipment Cost (custo real do vendedor via Mercado Envios) ─────────────

  async getShipmentEvidence(
    marketplaceAccountId: string,
    shipmentExternalId: string,
    knownContext?: KnownShipmentEvidenceContext,
  ): Promise<NormalizedShipmentEvidence> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      `getShipmentEvidence(${shipmentExternalId})`,
    );
    const account = await this.accountRepository.findById(accountId);
    if (!account) {
      throw new NotFoundException(
        `Conta de marketplace ${accountId} não encontrada`,
      );
    }

    const accessToken = await this.getValidToken(accountId);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "x-format-new": "true",
    };
    const shipmentOrdersHeaders = {
      ...headers,
      "X-New-Domain": "true",
    };
    const auditOptions: MlGetOptions = {
      auditResponseMode: "shipment_projection",
    };

    const detailsResponse = await this.withRetry(
      () =>
        this.mlGet<MLShipmentResponse>(
          `${ML_API_BASE}/shipments/${shipmentExternalId}`,
          { headers },
          `getShipmentDetails:${shipmentExternalId}`,
          accountId,
          auditOptions,
        ),
      `getShipmentDetails(${shipmentExternalId})`,
      "shipments",
      accountId,
    );
    const items =
      knownContext?.items && knownContext.items.length > 0
        ? knownContext.items
        : await this.getShipmentOrders(
            accountId,
            account.externalId,
            shipmentExternalId,
            shipmentOrdersHeaders,
            auditOptions,
          );
    const costsResponse = await this.withRetry(
      () =>
        this.mlGet<MLShipmentCostsResponse>(
          `${ML_API_BASE}/shipments/${shipmentExternalId}/costs`,
          { headers },
          `getShipmentCosts:${shipmentExternalId}`,
          accountId,
          auditOptions,
        ),
      `getShipmentCosts(${shipmentExternalId})`,
      "shipments",
      accountId,
    );

    const senders = costsResponse.data.senders ?? [];
    const matchingSender =
      senders.find(
        (sender) => String(sender.user_id ?? "") === account.externalId,
      ) ?? null;
    const sellerCost = this._finiteNumber(matchingSender?.cost);
    const receiverCost = this._finiteNumber(costsResponse.data.receiver?.cost);
    const grossCost = this._finiteNumber(costsResponse.data.gross_amount);

    return {
      shipmentExternalId: String(detailsResponse.data.id ?? shipmentExternalId),
      status: this._nullableString(detailsResponse.data.status),
      substatus: this._nullableString(detailsResponse.data.substatus),
      providerCreatedAt: this._nullableProviderDate(
        detailsResponse.data.date_created,
      ),
      providerLastUpdatedAt: this._nullableProviderDate(
        detailsResponse.data.last_updated,
      ),
      logisticMode: this._nullableString(detailsResponse.data.logistic?.mode),
      logisticType: this._nullableString(detailsResponse.data.logistic?.type),
      logisticDirection: this._nullableString(
        detailsResponse.data.logistic?.direction,
      ),
      dimensions: this._normalizeShipmentDimensions(
        detailsResponse.data.dimensions,
      ),
      items,
      grossCostCents: grossCost === null ? null : this._moneyToCents(grossCost),
      receiverCostCents:
        receiverCost === null ? null : this._moneyToCents(receiverCost),
      sellerCostCents:
        sellerCost === null ? null : this._moneyToCents(sellerCost),
      sellerCostAuthoritative: matchingSender !== null && sellerCost !== null,
      sellerDiscounts: this._normalizeShipmentDiscounts(
        matchingSender?.discounts,
      ),
    };
  }

  private async getShipmentOrders(
    marketplaceAccountId: string,
    sellerExternalId: string,
    shipmentExternalId: string,
    headers: Record<string, string>,
    auditOptions: MlGetOptions,
  ): Promise<NormalizedShipmentEvidence["items"]> {
    const response = await this.withRetry(
      () =>
        this.mlGet<MLShipmentOrderResponse[]>(
          `${ML_API_BASE}/shipments/${shipmentExternalId}/orders`,
          { headers },
          `getShipmentOrders:${shipmentExternalId}`,
          marketplaceAccountId,
          auditOptions,
        ),
      `getShipmentOrders(${shipmentExternalId})`,
      "shipments",
      marketplaceAccountId,
    );
    if (!Array.isArray(response.data)) return [];

    return response.data.flatMap((order) => {
      const sellerId = this._nullableString(order.seller_id);
      const externalItemId = this._nullableString(order.item_id);
      const orderExternalId = this._nullableString(order.order_id);
      if (
        sellerId !== sellerExternalId ||
        !externalItemId ||
        !orderExternalId
      ) {
        return [];
      }

      return [
        {
          externalItemId,
          variationId: this._nullableString(order.variation_id),
          quantity: Math.max(
            1,
            Math.trunc(this._finiteNumber(order.requested_quantity) ?? 1),
          ),
          orderExternalId,
          dimensions: null,
        },
      ];
    });
  }

  /**
   * Retorna o custo real cobrado do vendedor pelo Mercado Envios.
   * Endpoint: GET /shipments/{id}/costs → senders[0].cost
   *
   * Diferença importante:
   *   order.shipping_cost = custo do COMPRADOR (0 em frete grátis)
   *   senders[0].cost     = custo real do VENDEDOR (o que é debitado do pagamento)
   *
   * Retorna 0 se o envio não tiver custo ou se a chamada falhar silenciosamente.
   */
  async getShipmentCost(
    accessToken: string,
    shippingId: string,
    accountId?: string,
  ): Promise<number> {
    const throttleAccountId = this.requireMarketplaceAccountId(
      accountId,
      `getShipmentCost(${shippingId})`,
    );
    try {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<{
            gross_amount: number;
            senders: Array<{ user_id: number; cost: number }>;
          }>(
            `${ML_API_BASE}/shipments/${shippingId}/costs`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "x-format-new": "true",
              },
            },
            `getShipmentCost:${shippingId}`,
            throttleAccountId,
          ),
        `getShipmentCost(${shippingId})`,
        "shipments",
        throttleAccountId,
      );
      return data.senders?.[0]?.cost ?? 0;
    } catch (err) {
      // Rate limit exausto após todas as tentativas — re-lança para abortar o enriquecimento
      if (err instanceof MlRateLimitError) throw err;
      const details = this.describeAxiosError(err);
      const resolution = classifyMlFailure({
        statusCode: details.status,
        errorMessage: details.message || details.body,
      });

      if (resolution.category === "transient") {
        this.logger.warn(
          `[ML] [${this._ts()}] getShipmentCost(${shippingId}) transitório | status=${details.status ?? "NORESPONSE"} code=${details.code ?? "NO_CODE"} account=${throttleAccountId} | body: ${details.body}`,
        );
        throw new BadGatewayException(
          resolution.errorMessage ||
            `Falha temporária ao buscar custo do shipment ${shippingId}`,
        );
      }

      if (resolution.category === "auth") {
        this.logger.error(
          `[ML] [${this._ts()}] getShipmentCost(${shippingId}) auth | status=${details.status ?? "NORESPONSE"} code=${details.code ?? "NO_CODE"} account=${throttleAccountId} | body: ${details.body}`,
        );
        throw new UnauthorizedException(
          resolution.errorMessage ||
            `Falha de autenticação ao buscar custo do shipment ${shippingId}`,
        );
      }

      this.logger.warn(
        `[ML] [${this._ts()}] getShipmentCost(${shippingId}) tratado como custo zero | status=${details.status ?? "NORESPONSE"} code=${details.code ?? "NO_CODE"} account=${throttleAccountId} | body: ${details.body}`,
      );
      return 0;
    }
  }

  async getShipmentDestinationStateCode(
    accessToken: string,
    shippingId: string,
    accountId?: string,
  ): Promise<string | null> {
    const throttleAccountId = this.requireMarketplaceAccountId(
      accountId,
      `getShipmentDestinationStateCode(${shippingId})`,
    );
    try {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<MLShipmentResponse>(
            `${ML_API_BASE}/shipments/${shippingId}`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "x-format-new": "true",
              },
            },
            `getShipmentDestinationState:${shippingId}`,
            throttleAccountId,
            { auditResponseMode: "shipment_projection" },
          ),
        `getShipmentDestinationStateCode(${shippingId})`,
        "shipments",
        throttleAccountId,
      );

      const destinationState =
        data.destination?.shipping_address?.state ??
        data.receiver_address?.state;

      return normalizeBrazilStateCode(
        destinationState?.id,
        destinationState?.name,
      );
    } catch (err) {
      if (err instanceof MlRateLimitError) throw err;
      const details = this.describeAxiosError(err);
      const resolution = classifyMlFailure({
        statusCode: details.status,
        errorMessage: details.message || details.body,
      });

      if (resolution.category === "transient") {
        throw new BadGatewayException(resolution.errorMessage);
      }

      if (resolution.category === "auth") {
        throw new UnauthorizedException(resolution.errorMessage);
      }

      this.logger.warn(
        `[ML] [${this._ts()}] getShipmentDestinationStateCode(${shippingId}) sem UF disponível | status=${details.status ?? "NORESPONSE"} code=${details.code ?? "NO_CODE"} account=${throttleAccountId}`,
      );
      return null;
    }
  }

  /**
   * Busca o custo real do vendedor para múltiplos shipments de forma sequencial.
   * Cada chamada passa pelo MlRateLimiter — sem Promise.all para não inundar o queue.
   * Retorna custo e UF por shipment. As chamadas permanecem sequenciais e
   * passam pelo mesmo limiter por marketplaceAccountId.
   */
  async getShipmentCostBatch(
    accessToken: string,
    shipmentIds: string[],
    accountId?: string,
  ): Promise<Map<string, NormalizedShipmentCostResult>> {
    this.logger.debug(
      `[MlRateLimiter] scheduled getShipmentCostBatch (${shipmentIds.length} ids)`,
    );
    const results = new Map<string, NormalizedShipmentCostResult>();
    for (let idx = 0; idx < shipmentIds.length; idx++) {
      const cost = await this.getShipmentCost(
        accessToken,
        shipmentIds[idx],
        accountId,
      );
      const destinationStateCode = await this.getShipmentDestinationStateCode(
        accessToken,
        shipmentIds[idx],
        accountId,
      );
      results.set(shipmentIds[idx], { cost, destinationStateCode });
    }
    return results;
  }

  // ─── Single Item (para webhooks topic=items) ──────────────────────────────

  async getSingleItem(
    accessToken: string,
    itemId: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedItem> {
    const throttleAccountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getSingleItem",
    );
    await this.rateLimiter.throttle(throttleAccountId, "items_multiget");
    const { data: item } = await this.mlGet<MLItemResponse>(
      `${ML_API_BASE}/items/${itemId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      `getSingleItem:${itemId}`,
      throttleAccountId,
    );
    return {
      externalId: item.id,
      marketplace: "MERCADO_LIVRE" as const,
      title: item.title,
      price: item.price,
      currencyId: item.currency_id,
      status: item.status,
      thumbnail: item.thumbnail,
      categoryId: item.category_id,
      permalink: item.permalink,
      availableQty: item.available_quantity,
      soldQty: item.sold_quantity,
      visits: 0,
      healthScore: item.health ?? undefined,
      sku: this._extractItemSellerSku(item),
      variations: this._normalizeItemVariations(item),
      listingPackage: this._normalizeListingPackage(item),
    };
  }

  // ─── Product Ads ─────────────────────────────────────────────────────────────

  /**
   * Busca o advertiser_id e site_id do seller no Product Ads.
   * GAP 14: retorna siteId junto com advertiserId para evitar hardcode de "MLB" nas URLs.
   * Retorna null se não tiver Product Ads habilitado (404 é estado válido).
   */
  async getAdvertiserId(
    accessToken: string,
    marketplaceAccountId?: string,
  ): Promise<AdvertiserInfo | null> {
    try {
      const { data } = await this.mlGet<{
        advertisers: { advertiser_id: number; site_id?: string }[];
      }>(
        `${ML_API_BASE}/advertising/advertisers`,
        {
          params: { product_id: "PADS" },
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Api-Version": "1",
          },
        },
        "getAdvertiserId",
        marketplaceAccountId,
      );
      const advertiser = data.advertisers?.[0];
      if (!advertiser?.advertiser_id) return null;
      return {
        advertiserId: String(advertiser.advertiser_id),
        siteId: advertiser.site_id ?? "MLB", // fallback seguro para BR
      };
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 404) {
        // Seller sem Product Ads — estado válido
        return null;
      }
      throw err;
    }
  }

  /**
   * Métricas diárias agregadas de todas as campanhas (até 90 dias, D-1).
   * GAP 14: usa siteId dinâmico em vez de "MLB" hardcoded.
   */
  async getAdsDailyMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId?: string,
  ): Promise<NormalizedAdsMetrics[]> {
    const throttleAccountId = this.requireMarketplaceAccountId(
      accountId,
      "getAdsDailyMetrics",
    );
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 89 * 86400000));
    const dateTo = params.dateTo
      ? this._fmtDate(params.dateTo)
      : this._fmtDate(new Date(Date.now() - 86400000)); // D-1

    interface MLAdsDailyResult {
      date?: string;
      clicks?: number;
      prints?: number;
      ctr?: number;
      cost?: number;
      cpc?: number;
      acos?: number;
      roas?: number;
      cvr?: number;
      direct_amount?: number;
      indirect_amount?: number;
      total_amount?: number;
    }

    interface MLAdsCampaignSearchResponse {
      paging: { total: number; offset: number; limit: number };
      results: MLAdsDailyResult[];
    }

    const metrics =
      "clicks,prints,ctr,cost,cpc,acos,roas,cvr,direct_amount,indirect_amount,total_amount";

    // Busca paginando até esgotar
    let offset = 0;
    const limit = 100;
    const allResults: MLAdsDailyResult[] = [];

    do {
      let data: MLAdsCampaignSearchResponse;
      try {
        const response = await this.withRetry(
          () =>
            this.mlGet<MLAdsCampaignSearchResponse>(
              `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/campaigns/search`,
              {
                params: {
                  date_from: dateFrom,
                  date_to: dateTo,
                  metrics,
                  aggregation_type: "DAILY",
                  limit,
                  offset,
                },
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "api-version": "2",
                },
              },
              "getAdsDailyMetrics",
              throttleAccountId,
            ),
          "getAdsDailyMetrics",
          "ads",
          throttleAccountId,
        );
        data = response.data;
      } catch (err: unknown) {
        if (this.isAdvertiserCampaignsNotFound(err)) {
          this.logger.warn(
            `[getAdsDailyMetrics] advertiser ${advertiserId} sem campanhas de Product Ads — retornando métricas vazias`,
          );
          return [];
        }
        throw err;
      }
      allResults.push(...(data.results ?? []));
      if (!data.paging || allResults.length >= data.paging.total) break;
      offset += limit;
    } while (offset < 9000); // guard

    // Soma por data (múltiplas campanhas podem ter o mesmo dia)
    const byDate = new Map<string, NormalizedAdsMetrics>();
    for (const r of allResults) {
      if (!r.date) continue;
      const dateKey = r.date;
      const existing = byDate.get(dateKey);
      if (existing) {
        existing.cost += r.cost ?? 0;
        existing.clicks += r.clicks ?? 0;
        existing.prints += r.prints ?? 0;
        existing.ctr =
          existing.prints > 0 ? existing.clicks / existing.prints : 0;
        existing.cpc =
          existing.clicks > 0 ? existing.cost / existing.clicks : 0;
        existing.directAmount += r.direct_amount ?? 0;
        existing.indirectAmount += r.indirect_amount ?? 0;
        existing.totalAmount += r.total_amount ?? 0;
        existing.acos =
          existing.totalAmount > 0
            ? (existing.cost / existing.totalAmount) * 100
            : 0;
        existing.roas =
          existing.cost > 0 ? existing.totalAmount / existing.cost : 0;
      } else {
        byDate.set(dateKey, {
          date: parseISO(dateKey),
          cost: r.cost ?? 0,
          clicks: r.clicks ?? 0,
          prints: r.prints ?? 0,
          ctr: r.ctr ?? 0,
          cpc: r.cpc ?? 0,
          acos: r.acos ?? 0,
          roas: r.roas ?? 0,
          cvr: r.cvr ?? 0,
          directAmount: r.direct_amount ?? 0,
          indirectAmount: r.indirect_amount ?? 0,
          totalAmount: r.total_amount ?? 0,
        });
      }
    }

    return Array.from(byDate.values()).sort(
      (a, b) => a.date.getTime() - b.date.getTime(),
    );
  }

  /**
   * Métricas diárias por campanha — preserva campaign_id em vez de somar.
   * Os totais de conta (DailyAdSnapshot) são derivados deste resultado em memória
   * pelo AdsRefreshProcessor — evita dupla chamada HTTP ao mesmo endpoint.
   */
  async getAdsCampaignMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId?: string,
  ): Promise<NormalizedAdsCampaignMetrics[]> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 89 * 86400000));
    const dateTo = params.dateTo
      ? this._fmtDate(params.dateTo)
      : this._fmtDate(new Date(Date.now() - 86400000));

    const isSingleClosedDay = dateFrom === dateTo;
    const cacheKey = `ml:ads_campaign:${advertiserId}:${dateFrom}:${dateTo}:${isSingleClosedDay ? "search" : "daily"}`;
    return this.getCachedOrFetch(cacheKey, 1800, () =>
      isSingleClosedDay
        ? this._fetchAdsCampaignMetricsBySearch(
            accessToken,
            advertiserId,
            siteId,
            dateFrom,
            dateTo,
            accountId,
          )
        : this._fetchAdsCampaignMetrics(
            accessToken,
            advertiserId,
            siteId,
            dateFrom,
            dateTo,
            accountId,
          ),
    );
  }

  async getAdsCampaignMetricsPage(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<AdsCampaignMetricsPage> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 86400000));
    const dateTo = params.dateTo ? this._fmtDate(params.dateTo) : dateFrom;
    return this._fetchAdsCampaignMetricsSearchPage(
      accessToken,
      advertiserId,
      siteId,
      dateFrom,
      dateTo,
      accountId,
      options?.limit ?? 100,
      options?.offset ?? 0,
    );
  }

  async getAdsCampaignMetricsSummary(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId: string,
  ): Promise<AdsAuditMetricsSummary> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 86400000));
    const dateTo = params.dateTo ? this._fmtDate(params.dateTo) : dateFrom;
    const key = this.requireMarketplaceAccountId(
      accountId,
      "getAdsCampaignMetricsSummary",
    );
    const metrics = this.adsMetricsFields({ includeSov: true });

    try {
      const response = await this.withRetry(
        () =>
          this.mlGet<MLAdsSearchResponse<MLCampaignMetricsSearchRow>>(
            `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/campaigns/search`,
            {
              params: {
                date_from: dateFrom,
                date_to: dateTo,
                metrics,
                metrics_summary: true,
                limit: 1,
                offset: 0,
              },
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "api-version": "2",
              },
            },
            "getAdsCampaignMetricsSummary",
            key,
          ),
        "getAdsCampaignMetricsSummary",
        "ads",
        key,
      );
      return this.normalizeAdsAuditSummary(response.data);
    } catch (err: unknown) {
      if (this.isAdvertiserCampaignsNotFound(err)) {
        return this.emptyAdsAuditSummary();
      }
      throw err;
    }
  }

  async getAdsCampaignList(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    accountId?: string,
  ): Promise<
    Array<Required<Pick<MLCampaignListRow, "id">> & MLCampaignListRow>
  > {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "getAdsCampaignList",
    );
    const allCampaigns: MLCampaignListRow[] = [];
    let listOffset = 0;
    const listLimit = 50;

    do {
      let data: MLCampaignListResponse;
      try {
        const response = await this.withRetry(
          () =>
            this.mlGet<MLCampaignListResponse>(
              `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/campaigns/search`,
              {
                params: { limit: listLimit, offset: listOffset },
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "api-version": "2",
                },
              },
              "getAdsCampaignList",
              key,
            ),
          "getAdsCampaignList",
          "ads",
          key,
        );
        data = response.data;
      } catch (err: unknown) {
        if (this.isAdvertiserCampaignsNotFound(err)) {
          this.logger.warn(
            `[getAdsCampaignList] advertiser ${advertiserId} sem campanhas de Product Ads — retornando lista vazia`,
          );
          return [];
        }
        throw err;
      }
      allCampaigns.push(...(data.results ?? []));
      if (!data.paging || allCampaigns.length >= data.paging.total) break;
      listOffset += listLimit;
    } while (listOffset < 10000);

    return allCampaigns.filter(
      (
        campaign,
      ): campaign is Required<Pick<MLCampaignListRow, "id">> &
        MLCampaignListRow => typeof campaign.id === "number",
    );
  }

  private isAdvertiserCampaignsNotFound(err: unknown): boolean {
    if (!axios.isAxiosError(err) || err.response?.status !== 404) {
      return false;
    }

    const data = err.response.data as
      { error_code?: unknown; description?: unknown } | undefined;
    return (
      data?.error_code === "advertiser_campaigns_not_found" ||
      (typeof data?.description === "string" &&
        data.description.includes("campaigns not found"))
    );
  }

  private isProductAdsReadNotFound(err: unknown): boolean {
    if (!axios.isAxiosError(err) || err.response?.status !== 404) {
      return false;
    }

    if (this.isAdvertiserCampaignsNotFound(err)) {
      return true;
    }

    const data = err.response.data as
      | {
          error?: unknown;
          error_code?: unknown;
          message?: unknown;
          description?: unknown;
        }
      | undefined;
    const text = [
      data?.error,
      data?.error_code,
      data?.message,
      data?.description,
    ]
      .filter((value): value is string => typeof value === "string")
      .join(" ")
      .toLowerCase();

    return (
      text.includes("not_found") ||
      text.includes("not found") ||
      text.includes("error getting ad information for item")
    );
  }

  async getAdsCampaignMetricsForCampaigns(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    campaigns: Array<
      Required<Pick<MLCampaignListRow, "id">> & MLCampaignListRow
    >,
    accountId?: string,
  ): Promise<NormalizedAdsCampaignMetrics[]> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 89 * 86400000));
    const dateTo = params.dateTo
      ? this._fmtDate(params.dateTo)
      : this._fmtDate(new Date(Date.now() - 86400000));

    return this._fetchAdsCampaignDailyMetricsForCampaigns(
      accessToken,
      advertiserId,
      siteId,
      dateFrom,
      dateTo,
      campaigns,
      accountId,
    );
  }

  private async _fetchAdsCampaignMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId?: string,
  ): Promise<NormalizedAdsCampaignMetrics[]> {
    const validCampaigns = await this.getAdsCampaignList(
      accessToken,
      advertiserId,
      siteId,
      accountId,
    );
    if (validCampaigns.length === 0) {
      this.logger.warn(
        `[getAdsCampaignMetrics] nenhuma campanha encontrada para advertiser ${advertiserId}`,
      );
      return [];
    }

    this.logger.log(
      `[getAdsCampaignMetrics] ${validCampaigns.length} campanhas encontradas para advertiser ${advertiserId} — buscando métricas diárias (${dateFrom} → ${dateTo})`,
    );

    const allResults = await this._fetchAdsCampaignDailyMetricsForCampaigns(
      accessToken,
      advertiserId,
      siteId,
      dateFrom,
      dateTo,
      validCampaigns,
      accountId,
    );

    this.logger.log(
      `[getAdsCampaignMetrics] ${allResults.length} daily rows para ${validCampaigns.length} campanhas (${dateFrom} → ${dateTo})`,
    );

    return allResults;
  }

  private async _fetchAdsCampaignMetricsBySearch(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId?: string,
  ): Promise<NormalizedAdsCampaignMetrics[]> {
    const allRows: NormalizedAdsCampaignMetrics[] = [];
    let offset = 0;
    const limit = 100;

    do {
      const page = await this._fetchAdsCampaignMetricsSearchPage(
        accessToken,
        advertiserId,
        siteId,
        dateFrom,
        dateTo,
        accountId,
        limit,
        offset,
      );
      allRows.push(...page.rows);
      if (page.nextOffset === null) break;
      offset = page.nextOffset;
    } while (offset < 50000);

    this.logger.log(
      `[getAdsCampaignMetrics] ${allRows.length} campaign rows via search para advertiser ${advertiserId} (${dateFrom} → ${dateTo})`,
    );

    return allRows;
  }

  private async _fetchAdsCampaignMetricsSearchPage(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId: string | undefined,
    limit: number,
    offset: number,
  ): Promise<AdsCampaignMetricsPage> {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "_fetchAdsCampaignMetricsSearchPage",
    );
    const metrics = this.adsMetricsFields({ includeSov: true });

    let data: MLAdsSearchResponse<MLCampaignMetricsSearchRow>;
    try {
      const response = await this.withRetry(
        () =>
          this.mlGet<MLAdsSearchResponse<MLCampaignMetricsSearchRow>>(
            `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/campaigns/search`,
            {
              params: {
                date_from: dateFrom,
                date_to: dateTo,
                metrics,
                limit,
                offset,
              },
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "api-version": "2",
              },
            },
            "getAdsCampaignMetricsSearchPage",
            key,
          ),
        "getAdsCampaignMetricsSearchPage",
        "ads",
        key,
      );
      data = response.data;
    } catch (err: unknown) {
      if (this.isAdvertiserCampaignsNotFound(err)) {
        this.logger.warn(
          `[getAdsCampaignMetrics] advertiser ${advertiserId} sem campanhas de Product Ads — retornando métricas vazias`,
        );
        return { rows: [], total: 0, limit, offset, nextOffset: null };
      }
      throw err;
    }

    const rows = (data.results ?? [])
      .map((row) => this.normalizeCampaignSearchRow(row, dateFrom))
      .filter((row): row is NormalizedAdsCampaignMetrics => row !== null);
    const total = data.paging?.total ?? rows.length;
    const nextOffset = offset + limit < total ? offset + limit : null;
    return {
      rows,
      total,
      limit,
      offset,
      nextOffset,
    };
  }

  private async _fetchAdsCampaignDailyMetricsForCampaigns(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    campaigns: Array<
      Required<Pick<MLCampaignListRow, "id">> & MLCampaignListRow
    >,
    accountId?: string,
  ): Promise<NormalizedAdsCampaignMetrics[]> {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "_fetchAdsCampaignDailyMetricsForCampaigns",
    );
    const metricFields =
      "clicks,prints,ctr,cost,cpc,acos,roas,cvr,sov," +
      "direct_amount,indirect_amount,total_amount,units_quantity," +
      "organic_units_quantity,organic_units_amount,organic_items_quantity,advertising_items_quantity";

    const allResults: NormalizedAdsCampaignMetrics[] = [];

    for (const campaign of campaigns) {
      const campaignId = String(campaign.id);
      const { data: campaignRowsResponse } = await this.withRetry(
        () =>
          this.mlGet<MLAdsDailyRow[] | MLAdsDailyResponse>(
            `${ML_API_BASE}/advertising/${siteId}/product_ads/campaigns/${campaignId}`,
            {
              params: {
                date_from: dateFrom,
                date_to: dateTo,
                metrics: metricFields,
                aggregation_type: "DAILY",
              },
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "api-version": "2",
              },
            },
            `getAdsCampaignDailyMetrics:${campaignId}`,
            key,
          ),
        `getAdsCampaignDailyMetrics[${campaignId}]`,
        "ads",
        key,
      );

      const campaignRows = Array.isArray(campaignRowsResponse)
        ? campaignRowsResponse
        : (campaignRowsResponse?.results ?? []);

      for (const row of campaignRows ?? []) {
        if (!row.date) continue;
        allResults.push({
          campaignId,
          campaignName: campaign.name ?? "",
          status: campaign.status ?? "unknown",
          acosTarget: campaign.acos_target ?? null,
          date: parseISO(row.date),
          cost: row.cost ?? 0,
          clicks: row.clicks ?? 0,
          prints: row.prints ?? 0,
          ctr: row.prints ? (row.clicks ?? 0) / row.prints : 0,
          cpc: row.cpc ?? 0,
          acos: row.acos ?? 0,
          roas: row.roas ?? 0,
          cvr: row.cvr ?? 0,
          sov: row.sov ?? 0,
          directAmount: row.direct_amount ?? 0,
          indirectAmount: row.indirect_amount ?? 0,
          totalAmount: row.total_amount ?? 0,
          unitsQuantity: row.units_quantity ?? 0,
          organicUnitsQuantity: row.organic_units_quantity ?? 0,
          organicUnitsAmount: row.organic_units_amount ?? 0,
          organicItemsQuantity: row.organic_items_quantity ?? 0,
          advertisingItemsQuantity: row.advertising_items_quantity ?? 0,
          strategy: campaign.strategy ?? null,
          budget: campaign.budget != null ? Number(campaign.budget) : null,
          roasTarget: campaign.roas_target ?? null,
        });
      }
    }

    return allResults;
  }

  /**
   * Métricas diárias por item (para enriquecer ItemPerformanceSnapshot).
   * GAP 14: usa siteId dinâmico em vez de "MLB" hardcoded.
   */
  async getAdsItemMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId?: string,
  ): Promise<AdsItemMetricsResult> {
    this.requireMarketplaceAccountId(accountId, "getAdsItemMetrics");
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 89 * 86400000));
    const dateTo = params.dateTo
      ? this._fmtDate(params.dateTo)
      : this._fmtDate(new Date(Date.now() - 86400000));

    const isSingleClosedDay = dateFrom === dateTo;
    const cacheKey = `ml:ads_item:${advertiserId}:${dateFrom}:${dateTo}:${isSingleClosedDay ? "search" : "daily"}`;
    const cached =
      await this.cacheService.get<NormalizedAdsItemMetrics[]>(cacheKey);
    if (cached) {
      return { rows: cached, failures: [] };
    }

    const result = isSingleClosedDay
      ? await this._fetchAdsItemMetricsBySearch(
          accessToken,
          advertiserId,
          siteId,
          dateFrom,
          dateTo,
          accountId,
        )
      : await this._fetchAdsItemMetrics(
          accessToken,
          advertiserId,
          siteId,
          dateFrom,
          dateTo,
          accountId,
        );

    if (result.failures.length === 0) {
      await this.cacheService.set(cacheKey, result.rows, 1800);
    }

    return result;
  }

  async getAdsItemMetricsPage(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<AdsItemMetricsPage> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 86400000));
    const dateTo = params.dateTo ? this._fmtDate(params.dateTo) : dateFrom;
    return this._fetchAdsItemMetricsSearchPage(
      accessToken,
      advertiserId,
      siteId,
      dateFrom,
      dateTo,
      accountId,
      options?.limit ?? 100,
      options?.offset ?? 0,
    );
  }

  async getAdsItemMetricsSummary(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    accountId: string,
  ): Promise<AdsAuditMetricsSummary> {
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 86400000));
    const dateTo = params.dateTo ? this._fmtDate(params.dateTo) : dateFrom;
    const key = this.requireMarketplaceAccountId(
      accountId,
      "getAdsItemMetricsSummary",
    );
    const metrics = this.adsMetricsFields({ includeSov: false });

    try {
      const response = await this.withRetry(
        () =>
          this.mlGet<MLAdsSearchResponse<MLAdsItemSearchResult>>(
            `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/ads/search`,
            {
              params: {
                date_from: dateFrom,
                date_to: dateTo,
                metrics,
                metrics_summary: true,
                limit: 1,
                offset: 0,
              },
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "api-version": "2",
              },
            },
            "getAdsItemMetricsSummary",
            key,
          ),
        "getAdsItemMetricsSummary",
        "ads",
        key,
      );
      return this.normalizeAdsAuditSummary(response.data);
    } catch (err: unknown) {
      if (this.isProductAdsReadNotFound(err)) {
        return this.emptyAdsAuditSummary();
      }
      throw err;
    }
  }

  async getAdsItemMetricsForItem(
    accessToken: string,
    siteId: string,
    itemId: string,
    params: SyncParams,
    accountId?: string,
    campaignId?: string | null,
  ): Promise<
    | { rows: NormalizedAdsItemMetrics[]; failure?: undefined }
    | { rows: []; failure: AdsItemMetricFailure }
  > {
    this.requireMarketplaceAccountId(accountId, "getAdsItemMetricsForItem");
    const dateFrom = params.dateFrom
      ? this._fmtDate(params.dateFrom)
      : this._fmtDate(new Date(Date.now() - 89 * 86400000));
    const dateTo = params.dateTo
      ? this._fmtDate(params.dateTo)
      : this._fmtDate(new Date(Date.now() - 86400000));
    const metrics =
      "clicks,prints,cost,cpc,acos,roas,cvr,direct_amount,indirect_amount,total_amount,units_quantity,organic_units_quantity,organic_units_amount,organic_items_quantity,advertising_items_quantity";
    const detail = await this._fetchAdsItemDailyDetailWithRecovery(
      accessToken,
      siteId,
      { itemId, campaignId: campaignId ?? "" },
      dateFrom,
      dateTo,
      metrics,
      this.requireMarketplaceAccountId(accountId, "getAdsItemMetricsForItem"),
    );
    if ("failure" in detail) {
      return { rows: [], failure: detail.failure };
    }

    const rows: NormalizedAdsItemMetrics[] = [];
    for (const row of detail.data.results ?? []) {
      if (!row.date) continue;
      rows.push({
        externalId: itemId,
        campaignId: campaignId ?? "",
        date: parseISO(row.date),
        cost: row.cost ?? 0,
        clicks: row.clicks ?? 0,
        prints: row.prints ?? 0,
        ctr: row.prints ? (row.clicks ?? 0) / row.prints : 0,
        cpc: row.cpc ?? 0,
        acos: row.acos ?? 0,
        roas: row.roas ?? 0,
        cvr: row.cvr ?? 0,
        directAmount: row.direct_amount ?? 0,
        indirectAmount: row.indirect_amount ?? 0,
        totalAmount: row.total_amount ?? 0,
        unitsQuantity: row.units_quantity ?? 0,
        organicUnitsQuantity: row.organic_units_quantity ?? 0,
        organicUnitsAmount: row.organic_units_amount ?? 0,
        organicItemsQuantity: row.organic_items_quantity ?? 0,
        advertisingItemsQuantity: row.advertising_items_quantity ?? 0,
      });
    }

    return { rows };
  }

  private async _fetchAdsItemMetricsBySearch(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId?: string,
  ): Promise<AdsItemMetricsResult> {
    const rows: NormalizedAdsItemMetrics[] = [];
    let offset = 0;
    const limit = 100;

    do {
      const page = await this._fetchAdsItemMetricsSearchPage(
        accessToken,
        advertiserId,
        siteId,
        dateFrom,
        dateTo,
        accountId,
        limit,
        offset,
      );
      rows.push(...page.rows);
      if (page.nextOffset === null) break;
      offset = page.nextOffset;
    } while (offset < 50000);

    this.logger.log(
      `[getAdsItemMetrics] ${rows.length} item rows via search para advertiser ${advertiserId} (${dateFrom} → ${dateTo})`,
    );

    return { rows, failures: [] };
  }

  private async _fetchAdsItemMetricsSearchPage(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId: string | undefined,
    limit: number,
    offset: number,
  ): Promise<AdsItemMetricsPage> {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "_fetchAdsItemMetricsSearchPage",
    );
    const metrics = this.adsMetricsFields({ includeSov: false });

    let data: MLAdsSearchResponse<MLAdsItemSearchResult>;
    try {
      const response = await this.withRetry(
        () =>
          this.mlGet<MLAdsSearchResponse<MLAdsItemSearchResult>>(
            `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/ads/search`,
            {
              params: {
                date_from: dateFrom,
                date_to: dateTo,
                metrics,
                limit,
                offset,
              },
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "api-version": "2",
              },
            },
            "getAdsItemMetricsSearchPage",
            key,
          ),
        "getAdsItemMetricsSearchPage",
        "ads",
        key,
      );
      data = response.data;
    } catch (err: unknown) {
      if (this.isProductAdsReadNotFound(err)) {
        this.logger.warn(
          `[getAdsItemMetrics] advertiser ${advertiserId} sem anúncios de Product Ads — retornando métricas vazias`,
        );
        return { rows: [], total: 0, limit, offset, nextOffset: null };
      }
      throw err;
    }

    const rows = (data.results ?? [])
      .map((row) => this.normalizeItemSearchRow(row, dateFrom))
      .filter((row): row is NormalizedAdsItemMetrics => row !== null);
    const total = data.paging?.total ?? rows.length;
    const nextOffset = offset + limit < total ? offset + limit : null;
    return {
      rows,
      total,
      limit,
      offset,
      nextOffset,
    };
  }

  private async _fetchAdsItemMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    dateFrom: string,
    dateTo: string,
    accountId?: string,
  ): Promise<AdsItemMetricsResult> {
    const key = this.requireMarketplaceAccountId(
      accountId,
      "_fetchAdsItemMetrics",
    );
    interface MLAdsItemMetricsPayload {
      clicks?: number;
      prints?: number;
      cost?: number;
      cpc?: number;
      acos?: number;
      roas?: number;
      cvr?: number;
      direct_amount?: number;
      indirect_amount?: number;
      total_amount?: number;
      units_quantity?: number;
      organic_units_quantity?: number;
      organic_units_amount?: number;
      organic_items_quantity?: number;
      advertising_items_quantity?: number;
    }

    interface MLAdsItemSearchResult {
      item_id?: string;
      campaign_id?: number;
      status?: string;
      metrics?: MLAdsItemMetricsPayload;
    }

    interface MLAdsItemDailyResult extends MLAdsItemMetricsPayload {
      date?: string;
    }

    interface MLAdsItemSearchResponse {
      paging: { total: number; offset: number; limit: number };
      results: MLAdsItemSearchResult[];
    }

    interface MLAdsItemDetailResponse {
      results?: MLAdsItemDailyResult[];
    }

    const metrics =
      "clicks,prints,cost,cpc,acos,roas,cvr,direct_amount,indirect_amount,total_amount,units_quantity,organic_units_quantity,organic_units_amount,organic_items_quantity,advertising_items_quantity";

    let offset = 0;
    const limit = 100;
    const itemSearchResults: MLAdsItemSearchResult[] = [];

    do {
      let data: MLAdsItemSearchResponse;
      try {
        const response = await this.withRetry(
          () =>
            this.mlGet<MLAdsItemSearchResponse>(
              `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/ads/search`,
              {
                params: {
                  date_from: dateFrom,
                  date_to: dateTo,
                  metrics,
                  limit,
                  offset,
                },
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "api-version": "2",
                },
              },
              "getAdsItemMetrics",
              key,
            ),
          "getAdsItemMetrics",
          "ads",
          key,
        );
        data = response.data;
      } catch (err: unknown) {
        if (this.isProductAdsReadNotFound(err)) {
          this.logger.warn(
            `[getAdsItemMetrics] advertiser ${advertiserId} sem anúncios de Product Ads — retornando métricas vazias`,
          );
          return { rows: [], failures: [] };
        }
        throw err;
      }
      itemSearchResults.push(...(data.results ?? []));
      if (!data.paging || itemSearchResults.length >= data.paging.total) break;
      offset += limit;
    } while (offset < 50000); // guard

    const adsByItemId = new Map<
      string,
      { itemId: string; campaignId: string }
    >();
    let duplicateCampaignHints = 0;

    for (const row of itemSearchResults) {
      if (!row.item_id) continue;
      const campaignId = String(row.campaign_id ?? "");
      const existing = adsByItemId.get(row.item_id);
      if (existing) {
        if (
          campaignId &&
          existing.campaignId &&
          campaignId !== existing.campaignId
        ) {
          duplicateCampaignHints += 1;
        }
        if (!existing.campaignId && campaignId) {
          existing.campaignId = campaignId;
        }
        continue;
      }
      adsByItemId.set(row.item_id, {
        itemId: row.item_id,
        campaignId,
      });
    }

    this.logger.log(
      `[getAdsItemMetrics] ${adsByItemId.size} anúncios encontrados para advertiser ${advertiserId} (${dateFrom} → ${dateTo})`,
    );
    if (duplicateCampaignHints > 0) {
      this.logger.warn(
        `[getAdsItemMetrics] ${duplicateCampaignHints} anúncios apareceram com mais de uma campanha no período; preservando a primeira associação por item`,
      );
    }

    const allResults: NormalizedAdsItemMetrics[] = [];
    const failures: AdsItemMetricFailure[] = [];

    for (const ad of adsByItemId.values()) {
      const detail = await this._fetchAdsItemDailyDetailWithRecovery(
        accessToken,
        siteId,
        ad,
        dateFrom,
        dateTo,
        metrics,
        key,
      );
      if ("failure" in detail) {
        failures.push(detail.failure);
        continue;
      }
      const { data } = detail;

      for (const row of data.results ?? []) {
        if (!row.date) continue;
        allResults.push({
          externalId: ad.itemId,
          campaignId: ad.campaignId,
          date: parseISO(row.date),
          cost: row.cost ?? 0,
          clicks: row.clicks ?? 0,
          prints: row.prints ?? 0,
          ctr: row.prints ? (row.clicks ?? 0) / row.prints : 0,
          cpc: row.cpc ?? 0,
          acos: row.acos ?? 0,
          roas: row.roas ?? 0,
          cvr: row.cvr ?? 0,
          directAmount: row.direct_amount ?? 0,
          indirectAmount: row.indirect_amount ?? 0,
          totalAmount: row.total_amount ?? 0,
          unitsQuantity: row.units_quantity ?? 0,
          organicUnitsQuantity: row.organic_units_quantity ?? 0,
          organicUnitsAmount: row.organic_units_amount ?? 0,
          organicItemsQuantity: row.organic_items_quantity ?? 0,
          advertisingItemsQuantity: row.advertising_items_quantity ?? 0,
        });
      }
    }

    this.logger.log(
      `[getAdsItemMetrics] ${allResults.length} daily item rows para ${adsByItemId.size} anúncios (${dateFrom} → ${dateTo})`,
    );
    if (failures.length > 0) {
      this.logger.warn(
        `[getAdsItemMetrics] ${failures.length} anúncio(s) falharam parcialmente para ${advertiserId} (${dateFrom} → ${dateTo})`,
      );
    }

    return { rows: allResults, failures };
  }

  private adsMetricsFields(options: { includeSov: boolean }): string {
    return [
      "clicks",
      "prints",
      "cost",
      "cpc",
      "acos",
      "roas",
      "cvr",
      ...(options.includeSov ? ["sov"] : []),
      "direct_amount",
      "indirect_amount",
      "total_amount",
      "units_quantity",
      "organic_units_quantity",
      "organic_units_amount",
      "organic_items_quantity",
      "advertising_items_quantity",
    ].join(",");
  }

  private normalizeCampaignSearchRow(
    row: MLCampaignMetricsSearchRow,
    dateKey: string,
  ): NormalizedAdsCampaignMetrics | null {
    const campaignId = row.id ?? row.campaign_id;
    if (campaignId === undefined || campaignId === null || campaignId === "") {
      return null;
    }
    const metrics = this.normalizeAdsMetricPayload(
      this.unwrapAdsMetrics(row.metrics ?? row),
    );
    return {
      campaignId: String(campaignId),
      campaignName: row.name ?? "",
      status: row.status ?? "unknown",
      acosTarget: row.acos_target ?? null,
      date: parseISO(dateKey),
      cost: metrics.cost,
      clicks: metrics.clicks,
      prints: metrics.prints,
      ctr: metrics.prints > 0 ? metrics.clicks / metrics.prints : 0,
      cpc: metrics.cpc,
      acos: metrics.acos,
      roas: metrics.roas,
      cvr: metrics.cvr,
      sov: metrics.sov ?? 0,
      directAmount: metrics.directAmount,
      indirectAmount: metrics.indirectAmount,
      totalAmount: metrics.totalAmount,
      unitsQuantity: metrics.unitsQuantity,
      organicUnitsQuantity: metrics.organicUnitsQuantity,
      organicUnitsAmount: metrics.organicUnitsAmount,
      organicItemsQuantity: metrics.organicItemsQuantity,
      advertisingItemsQuantity: metrics.advertisingItemsQuantity,
      strategy: row.strategy ?? null,
      budget: row.budget != null ? Number(row.budget) : null,
      roasTarget: row.roas_target ?? null,
    };
  }

  private normalizeItemSearchRow(
    row: MLAdsItemSearchResult,
    dateKey: string,
  ): NormalizedAdsItemMetrics | null {
    if (!row.item_id) {
      return null;
    }
    const metrics = this.normalizeAdsMetricPayload(
      this.unwrapAdsMetrics(row.metrics ?? row),
    );
    return {
      externalId: row.item_id,
      campaignId: String(row.campaign_id ?? ""),
      date: parseISO(dateKey),
      cost: metrics.cost,
      clicks: metrics.clicks,
      prints: metrics.prints,
      ctr: metrics.prints > 0 ? metrics.clicks / metrics.prints : 0,
      cpc: metrics.cpc,
      acos: metrics.acos,
      roas: metrics.roas,
      cvr: metrics.cvr,
      directAmount: metrics.directAmount,
      indirectAmount: metrics.indirectAmount,
      totalAmount: metrics.totalAmount,
      unitsQuantity: metrics.unitsQuantity,
      organicUnitsQuantity: metrics.organicUnitsQuantity,
      organicUnitsAmount: metrics.organicUnitsAmount,
      organicItemsQuantity: metrics.organicItemsQuantity,
      advertisingItemsQuantity: metrics.advertisingItemsQuantity,
    };
  }

  private normalizeAdsAuditSummary(
    data: MLAdsSearchResponse<{ metrics?: MLAdsMetricsPayload }>,
  ): AdsAuditMetricsSummary {
    const metrics =
      data.metrics_summary ??
      data.summary ??
      data.metrics ??
      this.sumAdsMetricPayloads(data.results ?? []);
    const normalized = this.normalizeAdsMetricPayload(
      this.unwrapAdsMetrics(metrics),
    );
    return {
      rowCount: data.paging?.total ?? data.results?.length ?? 0,
      cost: normalized.cost,
      clicks: normalized.clicks,
      prints: normalized.prints,
      directAmount: normalized.directAmount,
      indirectAmount: normalized.indirectAmount,
      totalAmount: normalized.totalAmount,
      unitsQuantity: normalized.unitsQuantity,
      organicUnitsQuantity: normalized.organicUnitsQuantity,
      organicUnitsAmount: normalized.organicUnitsAmount,
      organicItemsQuantity: normalized.organicItemsQuantity,
      advertisingItemsQuantity: normalized.advertisingItemsQuantity,
    };
  }

  private sumAdsMetricPayloads(
    rows: Array<{ metrics?: MLAdsMetricsPayload }>,
  ): MLAdsMetricsPayload {
    return rows.reduce<MLAdsMetricsPayload>((acc, row) => {
      const metrics = this.normalizeAdsMetricPayload(
        this.unwrapAdsMetrics(row.metrics ?? row),
      );
      acc.cost = (acc.cost ?? 0) + metrics.cost;
      acc.clicks = (acc.clicks ?? 0) + metrics.clicks;
      acc.prints = (acc.prints ?? 0) + metrics.prints;
      acc.direct_amount = (acc.direct_amount ?? 0) + metrics.directAmount;
      acc.indirect_amount = (acc.indirect_amount ?? 0) + metrics.indirectAmount;
      acc.total_amount = (acc.total_amount ?? 0) + metrics.totalAmount;
      acc.units_quantity = (acc.units_quantity ?? 0) + metrics.unitsQuantity;
      acc.organic_units_quantity =
        (acc.organic_units_quantity ?? 0) + metrics.organicUnitsQuantity;
      acc.organic_units_amount =
        (acc.organic_units_amount ?? 0) + metrics.organicUnitsAmount;
      acc.organic_items_quantity =
        (acc.organic_items_quantity ?? 0) + metrics.organicItemsQuantity;
      acc.advertising_items_quantity =
        (acc.advertising_items_quantity ?? 0) +
        metrics.advertisingItemsQuantity;
      return acc;
    }, {});
  }

  private unwrapAdsMetrics(source: unknown): unknown {
    if (!source || typeof source !== "object") {
      return source;
    }
    const record = source as Record<string, unknown>;
    return record.metrics && typeof record.metrics === "object"
      ? record.metrics
      : source;
  }

  private normalizeAdsMetricPayload(source: unknown): {
    cost: number;
    clicks: number;
    prints: number;
    cpc: number;
    acos: number;
    roas: number;
    cvr: number;
    sov?: number;
    directAmount: number;
    indirectAmount: number;
    totalAmount: number;
    unitsQuantity: number;
    organicUnitsQuantity: number;
    organicUnitsAmount: number;
    organicItemsQuantity: number;
    advertisingItemsQuantity: number;
  } {
    return {
      cost: this.metricNumber(source, "cost", "total_cost"),
      clicks: this.metricNumber(source, "clicks", "total_clicks"),
      prints: this.metricNumber(source, "prints", "total_prints"),
      cpc: this.metricNumber(source, "cpc"),
      acos: this.metricNumber(source, "acos"),
      roas: this.metricNumber(source, "roas"),
      cvr: this.metricNumber(source, "cvr"),
      sov: this.metricNumber(source, "sov"),
      directAmount: this.metricNumber(source, "direct_amount", "directAmount"),
      indirectAmount: this.metricNumber(
        source,
        "indirect_amount",
        "indirectAmount",
      ),
      totalAmount: this.metricNumber(source, "total_amount", "totalAmount"),
      unitsQuantity: this.metricNumber(
        source,
        "units_quantity",
        "unitsQuantity",
      ),
      organicUnitsQuantity: this.metricNumber(
        source,
        "organic_units_quantity",
        "organicUnitsQuantity",
      ),
      organicUnitsAmount: this.metricNumber(
        source,
        "organic_units_amount",
        "organicUnitsAmount",
      ),
      organicItemsQuantity: this.metricNumber(
        source,
        "organic_items_quantity",
        "organicItemsQuantity",
      ),
      advertisingItemsQuantity: this.metricNumber(
        source,
        "advertising_items_quantity",
        "advertisingItemsQuantity",
      ),
    };
  }

  private emptyAdsAuditSummary(): AdsAuditMetricsSummary {
    return {
      rowCount: 0,
      cost: 0,
      clicks: 0,
      prints: 0,
      directAmount: 0,
      indirectAmount: 0,
      totalAmount: 0,
      unitsQuantity: 0,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: 0,
    };
  }

  private metricNumber(source: unknown, ...keys: string[]): number {
    if (!source || typeof source !== "object") {
      return 0;
    }
    const record = source as Record<string, unknown>;
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
      if (typeof value === "string") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }
    return 0;
  }

  private async _fetchAdsItemDailyDetailWithRecovery(
    accessToken: string,
    siteId: string,
    ad: { itemId: string; campaignId: string },
    dateFrom: string,
    dateTo: string,
    metrics: string,
    accountId: string,
  ): Promise<
    | AxiosResponse<{
        results?: Array<{
          date?: string;
          clicks?: number;
          prints?: number;
          cost?: number;
          cpc?: number;
          acos?: number;
          roas?: number;
          cvr?: number;
          direct_amount?: number;
          indirect_amount?: number;
          total_amount?: number;
          units_quantity?: number;
          organic_units_quantity?: number;
          organic_units_amount?: number;
          organic_items_quantity?: number;
          advertising_items_quantity?: number;
        }>;
      }>
    | { failure: AdsItemMetricFailure }
  > {
    const context = `getAdsItemDailyMetrics[${ad.itemId}]`;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await this.withRetry(
          () =>
            this.mlGet(
              `${ML_API_BASE}/advertising/${siteId}/product_ads/ads/${ad.itemId}`,
              {
                params: {
                  date_from: dateFrom,
                  date_to: dateTo,
                  metrics,
                  aggregation_type: "DAILY",
                },
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "api-version": "2",
                },
              },
              `getAdsItemDailyMetrics:${ad.itemId}`,
              accountId,
            ),
          context,
          "ads",
          accountId,
        );
      } catch (err) {
        if (this.isProductAdsReadNotFound(err)) {
          this.logger.warn(
            `[ML] [${this._ts()}] ${context} retornou 404 de Product Ads — tratando anúncio como sem métricas no período`,
          );
          return {
            data: { results: [] },
          } as AxiosResponse<{
            results?: Array<{
              date?: string;
              clicks?: number;
              prints?: number;
              cost?: number;
              cpc?: number;
              acos?: number;
              roas?: number;
              cvr?: number;
              direct_amount?: number;
              indirect_amount?: number;
              total_amount?: number;
              units_quantity?: number;
              organic_units_quantity?: number;
              organic_units_amount?: number;
              organic_items_quantity?: number;
              advertising_items_quantity?: number;
            }>;
          }>;
        }

        const failure = this._classifyAdsItemMetricFailure(err, ad, context);
        if (!failure) {
          throw err;
        }

        if (attempt < 2) {
          this.logger.warn(
            `[ML] [${this._ts()}] ${context} falhou com ${failure.statusCode ?? "ERR"} — repetindo tentativa controlada (${attempt + 1}/2)`,
          );
          continue;
        }

        return { failure };
      }
    }

    return {
      failure: {
        externalId: ad.itemId,
        campaignId: ad.campaignId,
        statusCode: null,
        error: "Falha desconhecida ao consultar métricas diárias do anúncio",
        context,
        retryable: true,
      },
    };
  }

  private _classifyAdsItemMetricFailure(
    err: unknown,
    ad: { itemId: string; campaignId: string },
    context: string,
  ): AdsItemMetricFailure | null {
    if (!axios.isAxiosError(err)) {
      return null;
    }

    const statusCode = err.response?.status ?? null;
    const body = err.response?.data;
    const error =
      typeof body === "string"
        ? body
        : body
          ? JSON.stringify(body)
          : err.message;
    const lower = error.toLowerCase();
    const resolution = classifyMlFailure({
      statusCode,
      errorMessage: error,
    });
    const ignorable =
      resolution.category === "not_found" || resolution.retryable;

    if (!ignorable) {
      return null;
    }

    return {
      externalId: ad.itemId,
      campaignId: ad.campaignId,
      statusCode,
      error,
      context,
      retryable: resolution.retryable,
    };
  }

  /**
   * Busca atributos de campanha (strategy, budget, roas_target) sem agregação diária.
   * Esses campos só estão disponíveis no endpoint sem aggregation_type=DAILY.
   * Retorna um Map<campaignId, attributes> para merge no AdsRefreshProcessor.
   */
  async getAdsCampaignAttributes(
    token: string,
    advertiserId: string,
    siteId: string,
    accountId?: string,
  ): Promise<
    Map<
      string,
      {
        strategy: string | null;
        budget: number | null;
        roasTarget: number | null;
      }
    >
  > {
    const baseUrl = `${ML_API_BASE}/advertising/${siteId}/advertisers/${advertiserId}/product_ads/campaigns/search`;
    const result = new Map<
      string,
      {
        strategy: string | null;
        budget: number | null;
        roasTarget: number | null;
      }
    >();

    let offset = 0;
    const limit = 50;

    while (true) {
      let data: {
        paging: { total: number };
        results: Array<{
          id?: number;
          strategy?: string;
          budget?: number | string;
          roas_target?: number | string;
        }>;
      };

      try {
        const response = await this.withRetry(
          () =>
            this.mlGet<{
              paging: { total: number };
              results: Array<{
                id?: number;
                strategy?: string;
                budget?: number | string;
                roas_target?: number | string;
              }>;
            }>(
              `${baseUrl}?limit=${limit}&offset=${offset}`,
              {
                headers: {
                  Authorization: `Bearer ${token}`,
                  "api-version": "2",
                },
              },
              "getAdsCampaignAttributes",
              this.requireMarketplaceAccountId(
                accountId,
                "getAdsCampaignAttributes",
              ),
            ),
          "getAdsCampaignAttributes",
          "ads",
          this.requireMarketplaceAccountId(
            accountId,
            "getAdsCampaignAttributes",
          ),
        );
        data = response.data;
      } catch (err: unknown) {
        if (this.isAdvertiserCampaignsNotFound(err)) {
          this.logger.warn(
            `[getAdsCampaignAttributes] advertiser ${advertiserId} sem campanhas de Product Ads — retornando atributos vazios`,
          );
          return result;
        }
        throw err;
      }

      const results = data.results ?? [];
      for (const c of results) {
        if (!c.id) continue;
        result.set(String(c.id), {
          strategy: c.strategy ?? null,
          budget: c.budget != null ? Number(c.budget) : null,
          roasTarget: c.roas_target != null ? Number(c.roas_target) : null,
        });
      }

      const total = data.paging?.total ?? results.length;
      offset += results.length;
      if (offset >= total || results.length === 0) break;
    }

    return result;
  }

  private _extractSellerSkuFromAttributes(
    attrs?: MLItemAttribute[],
  ): string | undefined {
    return attrs?.find((a) => a.id === "SELLER_SKU")?.value_name ?? undefined;
  }

  private _extractItemSellerSku(item: MLItemResponse): string | undefined {
    return this._extractSellerSkuFromAttributes(item.attributes);
  }

  async updateItemSellerSkus(
    marketplaceAccountId: string,
    externalItemId: string,
    data: MarketplaceItemSkuUpdate,
  ): Promise<void> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "updateItemSellerSkus",
    );
    const accessToken = await this.getValidToken(accountId);
    const body = this._buildSkuUpdateRequest(data);

    await this.withRetry(
      async () => {
        await this.mlTransport.put(
          `${ML_API_BASE}/items/${externalItemId}`,
          body,
          { headers: { Authorization: `Bearer ${accessToken}` } },
          {
            requestName: "updateItemSellerSkus",
            marketplaceAccountId: accountId,
          },
        );
      },
      `updateItemSellerSkus:${externalItemId}`,
      "items_update",
      accountId,
    );
  }

  async listAutomatedPricingItemIds(
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<Set<string>> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "listAutomatedPricingItemIds",
    );
    const accessToken = await this.getValidToken(accountId);
    const limit = 100;
    let offset = 0;
    let total = 0;
    const itemIds = new Set<string>();

    do {
      const { data } = await this.withRetry(
        () =>
          this.mlGet<MLPricingAutomationUserItemsResponse>(
            `${ML_API_BASE}/pricing-automation/users/${externalSellerId}/items`,
            {
              params: { offset, limit },
              headers: { Authorization: `Bearer ${accessToken}` },
            },
            "listAutomatedPricingItemIds",
            accountId,
          ),
        `listAutomatedPricingItemIds:${externalSellerId}:${offset}`,
        "pricing_automation",
        accountId,
      );

      for (const itemId of data.items ?? []) {
        if (typeof itemId === "string" && itemId.trim()) {
          itemIds.add(itemId.trim());
        }
      }

      const pageLimit = data.paging?.limit ?? limit;
      total = data.paging?.total ?? itemIds.size;
      offset = (data.paging?.offset ?? offset) + pageLimit;

      if (pageLimit <= 0) break;
    } while (offset < total);

    return itemIds;
  }

  async getListingPriceState(
    marketplaceAccountId: string,
    externalItemId: string,
  ): Promise<MarketplaceListingPriceState> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getListingPriceState",
    );
    const accessToken = await this.getValidToken(accountId);
    const { data } = await this.withRetry(
      () =>
        this.mlGet<MLItemResponse>(
          `${ML_API_BASE}/items/${externalItemId}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
          "getListingPriceState",
          accountId,
        ),
      `getListingPriceState:${externalItemId}`,
      "items_multiget",
      accountId,
    );

    return {
      price: Number(data.price ?? 0),
      hasPriceAutomation:
        Array.isArray(data.tags) &&
        data.tags.includes("dynamic_standard_price"),
      hasVariations:
        Array.isArray(data.variations) && data.variations.length > 0,
    };
  }

  async updateItemListingPrice(
    marketplaceAccountId: string,
    externalItemId: string,
    price: number,
  ): Promise<MarketplaceListingPriceUpdateResult> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "updateItemListingPrice",
    );
    const accessToken = await this.getValidToken(accountId);
    const response = await this.withRetry(
      () =>
        this.mlTransport.put<Partial<MLItemResponse>>(
          `${ML_API_BASE}/items/${externalItemId}`,
          { price },
          { headers: { Authorization: `Bearer ${accessToken}` } },
          {
            requestName: "updateItemListingPrice",
            marketplaceAccountId: accountId,
          },
        ),
      `updateItemListingPrice:${externalItemId}`,
      "items_update",
      accountId,
    );

    return { price: Number(response.data.price ?? price) };
  }

  private _buildSkuUpdateRequest(
    data: MarketplaceItemSkuUpdate,
  ): MLItemSkuUpdateRequest {
    if (data.variations) {
      return {
        variations: data.variations.map((variation) => ({
          id: variation.externalVariationId,
          ...(variation.updateSku
            ? {
                attributes: [
                  {
                    id: "SELLER_SKU" as const,
                    value_name: variation.sku?.trim() ?? "",
                  },
                ],
              }
            : {}),
        })),
      };
    }

    return {
      attributes: [
        {
          id: "SELLER_SKU",
          value_name: data.sku?.trim() ?? "",
        },
      ],
    };
  }

  private _normalizeListingPackage(
    item: MLItemResponse,
  ): NormalizedPackageDimensions | null {
    const shippingDimensions = item.shipping?.dimensions;
    if (
      shippingDimensions &&
      typeof shippingDimensions === "object" &&
      !Array.isArray(shippingDimensions)
    ) {
      const normalized = this._normalizeShipmentDimensions(shippingDimensions);
      if (normalized) return normalized;
    }

    if (typeof shippingDimensions === "string") {
      const match = shippingDimensions
        .trim()
        .match(
          /^(\d+(?:[.,]\d+)?)x(\d+(?:[.,]\d+)?)x(\d+(?:[.,]\d+)?),(\d+(?:[.,]\d+)?)$/i,
        );
      if (match) {
        return this._normalizeShipmentDimensions({
          height: match[1].replace(",", "."),
          width: match[2].replace(",", "."),
          length: match[3].replace(",", "."),
          weight: match[4].replace(",", "."),
        });
      }
    }

    const dimensions: NormalizedPackageDimensions = {
      heightMm: this._packageAttributeValue(
        item.attributes,
        ["SELLER_PACKAGE_HEIGHT", "PACKAGE_HEIGHT"],
        "length",
      ),
      widthMm: this._packageAttributeValue(
        item.attributes,
        ["SELLER_PACKAGE_WIDTH", "PACKAGE_WIDTH"],
        "length",
      ),
      lengthMm: this._packageAttributeValue(
        item.attributes,
        ["SELLER_PACKAGE_LENGTH", "PACKAGE_LENGTH"],
        "length",
      ),
      weightGrams: this._packageAttributeValue(
        item.attributes,
        ["SELLER_PACKAGE_WEIGHT", "PACKAGE_WEIGHT"],
        "weight",
      ),
    };

    return Object.values(dimensions).some((value) => value !== null)
      ? dimensions
      : null;
  }

  private _packageAttributeValue(
    attributes: MLItemAttribute[] | undefined,
    ids: string[],
    kind: "length" | "weight",
  ): number | null {
    const attribute = attributes?.find(
      (candidate) => candidate.id && ids.includes(candidate.id),
    );
    if (!attribute) return null;

    const structuredNumber = this._finiteNumber(attribute.value_struct?.number);
    const structuredUnit = attribute.value_struct?.unit?.trim().toLowerCase();
    if (structuredNumber !== null) {
      return this._normalizePackageUnit(structuredNumber, structuredUnit, kind);
    }

    const value = attribute.value_name?.trim();
    if (!value) return null;
    const match = value.match(/^(-?\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?$/);
    if (!match) return null;
    const number = this._finiteNumber(match[1].replace(",", "."));
    if (number === null) return null;
    return this._normalizePackageUnit(number, match[2]?.toLowerCase(), kind);
  }

  private _normalizePackageUnit(
    value: number,
    unit: string | undefined,
    kind: "length" | "weight",
  ): number | null {
    if (!Number.isFinite(value) || value <= 0) return null;

    if (kind === "weight") {
      const grams = unit === "kg" ? value * 1_000 : value;
      return Math.round(grams);
    }

    const millimeters =
      unit === "mm" ? value : unit === "m" ? value * 1_000 : value * 10;
    return Math.round(millimeters);
  }

  private _normalizeShipmentDimensions(
    value: MLPackageDimensions | null | undefined,
  ): NormalizedPackageDimensions | null {
    if (!value) return null;

    const toMillimeters = (raw: unknown): number | null => {
      const number = this._finiteNumber(raw);
      return number !== null && number > 0 ? Math.round(number * 10) : null;
    };
    const toGrams = (raw: unknown): number | null => {
      const number = this._finiteNumber(raw);
      return number !== null && number > 0 ? Math.round(number) : null;
    };
    const normalized: NormalizedPackageDimensions = {
      heightMm: toMillimeters(value.height),
      widthMm: toMillimeters(value.width),
      lengthMm: toMillimeters(value.length),
      weightGrams: toGrams(value.weight),
    };

    return Object.values(normalized).some((entry) => entry !== null)
      ? normalized
      : null;
  }

  private _normalizeShipmentDiscounts(
    discounts: MLShipmentCostDiscount[] | null | undefined,
  ): NormalizedShipmentDiscount[] {
    return (discounts ?? []).map((discount) => {
      const promotedAmount = this._finiteNumber(discount.promoted_amount);
      return {
        type: this._nullableString(discount.type),
        rate: this._finiteNumber(discount.rate),
        promotedAmountCents:
          promotedAmount === null ? null : this._moneyToCents(promotedAmount),
      };
    });
  }

  private _moneyToCents(value: number): number {
    return Math.round(value * 100);
  }

  private _finiteNumber(value: unknown): number | null {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  private _nullableString(value: unknown): string | null {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
    return null;
  }

  private _nullableProviderDate(value: unknown): Date | null {
    const raw = this._nullableString(value);
    if (!raw) return null;
    const parsed = parseMLDate(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private _normalizeItemVariations(
    item: MLItemResponse,
  ): NormalizedItemVariation[] {
    return (item.variations ?? []).map((variation) => ({
      externalVariationId: String(variation.id),
      sku:
        this._extractSellerSkuFromAttributes(variation.attributes) ??
        variation.seller_custom_field ??
        null,
      sellerCustomField: variation.seller_custom_field ?? null,
      attributeCombinations: (variation.attribute_combinations ?? []).map(
        (attribute) => ({
          id: attribute.id ?? null,
          name: attribute.name ?? null,
          valueId: attribute.value_id ?? null,
          valueName: attribute.value_name ?? null,
        }),
      ),
      availableQty: variation.available_quantity ?? 0,
      soldQty: variation.sold_quantity ?? 0,
      price: variation.price ?? null,
      pictureIds: variation.picture_ids ?? [],
      inventoryId: variation.inventory_id ?? null,
      userProductId: variation.user_product_id ?? null,
    }));
  }

  private _fmtDate(d: Date): string {
    return d.toISOString().slice(0, 10);
  }

  private _sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  private async waitForRefresh(marketplaceAccountId: string): Promise<boolean> {
    const maxAttempts = Math.ceil(
      ML_TOKEN_REFRESH_COORDINATION.waitTimeoutMs /
        ML_TOKEN_REFRESH_COORDINATION.pollIntervalMs,
    );

    for (let i = 0; i < maxAttempts; i++) {
      const account =
        await this.accountRepository.findById(marketplaceAccountId);
      if (!account?.isRefreshing) return true;
      await new Promise((resolve) =>
        setTimeout(resolve, ML_TOKEN_REFRESH_COORDINATION.pollIntervalMs),
      );
    }

    return false;
  }

  // ─── Promotions API ────────────────────────────────────────────────────────────

  async listUserPromotions(
    marketplaceAccountId: string,
    mlUserId: string,
  ): Promise<MLListPromotionsResponse> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "listUserPromotions",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlGet<MLListPromotionsResponse>(
          `${ML_API_BASE}/seller-promotions/users/${mlUserId}`,
          this.buildPromotionsRequestConfig(accessToken),
          "listUserPromotions",
          accountId,
        );
        return res.data;
      },
      "listUserPromotions",
      "promotions",
      accountId,
    );
  }

  async getPromotionDetails(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
  ): Promise<MLSellerPromotion> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getPromotionDetails",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlGet<MLSellerPromotion>(
          `${ML_API_BASE}/seller-promotions/promotions/${promotionId}`,
          this.buildPromotionsRequestConfig(accessToken, {
            ...(promotionType ? { promotion_type: promotionType } : {}),
          }),
          "getPromotionDetails",
          accountId,
        );
        return res.data;
      },
      "getPromotionDetails",
      "promotions",
      accountId,
    );
  }

  async getPromotionCandidate(
    marketplaceAccountId: string,
    candidateId: string,
  ): Promise<MLPromotionCandidate> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getPromotionCandidate",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlGet<MLPromotionCandidate>(
          `${ML_API_BASE}/seller-promotions/candidates/${candidateId}`,
          this.buildPromotionsRequestConfig(accessToken),
          "getPromotionCandidate",
          accountId,
        );
        return res.data;
      },
      "getPromotionCandidate",
      "promotions",
      accountId,
    );
  }

  async getPromotionOffer(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<MLPromotionOffer> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getPromotionOffer",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        try {
          const res = await this.mlGet<MLPromotionOffer>(
            `${ML_API_BASE}/seller-promotions/offers/${offerId}`,
            this.buildPromotionsRequestConfig(accessToken),
            "getPromotionOffer",
            accountId,
          );
          return res.data;
        } catch (err) {
          if (!isMlSellerLightningOfferUnavailable(err)) {
            throw err;
          }

          const itemId = offerId.split("-")[1] ?? "";
          this.logger.log(
            `[ML] getPromotionOffer ${offerId}: detalhe de LIGHTNING indisponível na Open Platform; evento normalizado sem promotion_id`,
          );
          return {
            id: offerId,
            item_id: itemId,
            promotion_id: "",
            type: "LIGHTNING",
            status: { id: "unavailable" },
          };
        }
      },
      "getPromotionOffer",
      "promotions",
      accountId,
    );
  }

  async getPromotionItems(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
    options?: { searchAfter?: string; statusItem?: "active" | "paused" },
  ): Promise<MLListPromotionItemsResponse> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "getPromotionItems",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlGet<MLListPromotionItemsResponse>(
          `${ML_API_BASE}/seller-promotions/promotions/${promotionId}/items`,
          this.buildPromotionsRequestConfig(accessToken, {
            ...(promotionType ? { promotion_type: promotionType } : {}),
            limit: 50,
            ...(options?.searchAfter
              ? { search_after: options.searchAfter }
              : {}),
            ...(options?.statusItem ? { status_item: options.statusItem } : {}),
          }),
          "getPromotionItems",
          accountId,
        );
        return res.data;
      },
      "getPromotionItems",
      "promotions",
      accountId,
    );
  }

  async createSellerCampaign(
    marketplaceAccountId: string,
    data: { name: string; start_date: string; finish_date: string },
  ): Promise<MLSellerPromotion> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "createSellerCampaign",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlTransport.post<MLSellerPromotion>(
          `${ML_API_BASE}/seller-promotions/promotions`,
          {
            promotion_type: "SELLER_CAMPAIGN",
            sub_type: "FLEXIBLE_PERCENTAGE",
            ...data,
          },
          this.buildPromotionsRequestConfig(accessToken),
          {
            requestName: "createSellerCampaign",
            marketplaceAccountId: accountId,
          },
        );
        return res.data;
      },
      "createSellerCampaign",
      "promotions",
      accountId,
    );
  }

  async updateSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
    data: Partial<{ name: string; start_date: string; finish_date: string }>,
  ): Promise<MLSellerPromotion> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "updateSellerCampaign",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlTransport.put<MLSellerPromotion>(
          `${ML_API_BASE}/seller-promotions/promotions/${promotionId}`,
          { promotion_type: "SELLER_CAMPAIGN", ...data },
          this.buildPromotionsRequestConfig(accessToken),
          {
            requestName: "updateSellerCampaign",
            marketplaceAccountId: accountId,
          },
        );
        return res.data;
      },
      "updateSellerCampaign",
      "promotions",
      accountId,
    );
  }

  async deleteSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
  ): Promise<void> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "deleteSellerCampaign",
    );
    const accessToken = await this.getValidToken(accountId);
    await this.withRetry(
      async () => {
        await this.mlTransport.delete(
          `${ML_API_BASE}/seller-promotions/promotions/${promotionId}`,
          this.buildPromotionsRequestConfig(accessToken, {
            promotion_type: "SELLER_CAMPAIGN",
          }),
          {
            requestName: "deleteSellerCampaign",
            marketplaceAccountId: accountId,
          },
        );
      },
      "deleteSellerCampaign",
      "promotions",
      accountId,
    );
  }

  async addItemToPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: {
      promotion_id: string;
      promotion_type: string;
      deal_price?: number;
      top_deal_price?: number;
      stock?: number;
      offer_id?: string;
      remove_loyalty?: boolean;
    },
  ): Promise<{ price: number; original_price: number }> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "addItemToPromotion",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlTransport.post<{
          price: number;
          original_price: number;
        }>(
          `${ML_API_BASE}/seller-promotions/items/${mlItemId}`,
          data,
          this.buildPromotionsRequestConfig(accessToken),
          {
            requestName: "addItemToPromotion",
            marketplaceAccountId: accountId,
          },
        );
        return res.data;
      },
      "addItemToPromotion",
      "promotions",
      accountId,
    );
  }

  async updateItemInPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: {
      promotion_id: string;
      promotion_type: string;
      deal_price?: number;
      top_deal_price?: number;
      stock?: number;
      offer_id?: string;
      remove_loyalty?: boolean;
    },
  ): Promise<{ price: number; original_price: number }> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "updateItemInPromotion",
    );
    const accessToken = await this.getValidToken(accountId);
    return this.withRetry(
      async () => {
        const res = await this.mlTransport.put<{
          price: number;
          original_price: number;
        }>(
          `${ML_API_BASE}/seller-promotions/items/${mlItemId}`,
          data,
          this.buildPromotionsRequestConfig(accessToken),
          {
            requestName: "updateItemInPromotion",
            marketplaceAccountId: accountId,
          },
        );
        return res.data;
      },
      "updateItemInPromotion",
      "promotions",
      accountId,
    );
  }

  async removeItemFromPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    input: { promotionId: string; promotionType: string; offerId?: string },
  ): Promise<void> {
    const accountId = this.requireMarketplaceAccountId(
      marketplaceAccountId,
      "removeItemFromPromotion",
    );
    const accessToken = await this.getValidToken(accountId);
    const omitPromotionId =
      input.promotionType === "DOD" || input.promotionType === "LIGHTNING";
    await this.withRetry(
      async () => {
        await this.mlTransport.delete(
          `${ML_API_BASE}/seller-promotions/items/${mlItemId}`,
          this.buildPromotionsRequestConfig(accessToken, {
            promotion_type: input.promotionType,
            ...(omitPromotionId ? {} : { promotion_id: input.promotionId }),
            ...(input.offerId ? { offer_id: input.offerId } : {}),
          }),
          {
            requestName: "removeItemFromPromotion",
            marketplaceAccountId: accountId,
          },
        );
      },
      "removeItemFromPromotion",
      "promotions",
      accountId,
    );
  }

  private buildPromotionsRequestConfig(
    accessToken: string,
    params: Record<string, string | number | undefined> = {},
  ): AxiosRequestConfig {
    return {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      params: {
        app_version: "v2",
        ...params,
      },
    };
  }
}
