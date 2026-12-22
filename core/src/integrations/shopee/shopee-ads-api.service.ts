import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import axios from "axios";
import {
  MarketplaceAdsBalance,
  MarketplaceAdsBudgetSuggestion,
  MarketplaceAdsCampaignDailyPerformance,
  MarketplaceAdsCampaignHourlyPerformance,
  MarketplaceAdsCampaignIdPage,
  MarketplaceAdsCampaignSetting,
  MarketplaceAdsDailyPerformance,
  MarketplaceAdsDateRange,
  MarketplaceAdsFacilShopRate,
  MarketplaceAdsGmsCampaignPerformance,
  MarketplaceAdsGmsDeletedItemsPage,
  MarketplaceAdsGmsEligibility,
  MarketplaceAdsGmsItemPerformancePage,
  MarketplaceAdsHourlyPerformance,
  MarketplaceAdsRecommendedItem,
  MarketplaceAdsRecommendedKeywords,
  MarketplaceAdsRecommendedRoiTarget,
  MarketplaceAdsRoiTargetPoint,
  MarketplaceAdsShopToggleInfo,
} from "../base/marketplace-ads.interface";
import { MarketplaceAdsConnectionRepository } from "../../marketplace-ads-connections/marketplace-ads-connection.repository";
import { buildShopeeShopSign } from "./shopee-signature";
import {
  SHOPEE_ADS_DEFAULT_TIMEOUT_MS,
  SHOPEE_ADS_ENDPOINT_PATHS,
  ShopeeAdsEndpoint,
} from "./shopee-ads.constants";
import { SHOPEE_DEFAULT_API_BASE_URL } from "./shopee.constants";
import { ShopeeAdsOAuthService } from "./shopee-ads-oauth.service";
import { ShopeeAdsRateLimiter } from "./shopee-ads-rate-limiter";
import {
  arrayValue,
  booleanValue,
  mapShopeeAdsCampaignDailyPerformance,
  mapShopeeAdsCampaignHourlyPerformance,
  mapShopeeAdsCampaignSetting,
  mapShopeeAdsCampaignType,
  mapShopeeAdsDailyPerformance,
  mapShopeeAdsGmsCampaignPerformance,
  mapShopeeAdsGmsItemPerformance,
  mapShopeeAdsHourlyPerformance,
  numberValue,
  recordList,
  recordValue,
  requiredId,
  ShopeeAdsRecord,
  stringValue,
} from "./shopee-ads-mapper";
import {
  getInvalidShopeeProductCampaignIds,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "./errors/shopee-ads-api.error";
import { ShopeeAdsRateLimitError } from "./errors/shopee-ads-rate-limit.error";

interface ShopeeAdsEnvelope {
  error?: string;
  message?: string;
  response?: unknown;
  request_id?: string;
  [key: string]: unknown;
}

const EXPECTED_EMPTY_GMS_CODES = new Set([
  "ads_error_product_gms_campaign_not_found",
]);

@Injectable()
export class ShopeeAdsApiService {
  constructor(
    private readonly oauthService: ShopeeAdsOAuthService,
    private readonly rateLimiter: ShopeeAdsRateLimiter,
    private readonly adsConnectionRepository: MarketplaceAdsConnectionRepository,
  ) {}

  async getAccountDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsDailyPerformance[]> {
    const endpoint = "getAllCpcAdsDailyPerformance";
    const providerRange = this.providerDailyRange(params);
    const response = await this.get(
      endpoint,
      marketplaceAccountId,
      providerRange,
    );
    return recordList(response, ["performance_list", "data_list"])
      .map((row) => mapShopeeAdsDailyPerformance(row, endpoint))
      .filter((row) => this.inRequestedRange(row.dayKey, params));
  }

  async getAccountHourlyPerformance(
    marketplaceAccountId: string,
    params: { performanceDate: string },
  ): Promise<MarketplaceAdsHourlyPerformance[]> {
    const endpoint = "getAllCpcAdsHourlyPerformance";
    const response = await this.get(endpoint, marketplaceAccountId, {
      performance_date: this.providerDay(params.performanceDate),
    });
    return recordList(response, ["performance_list", "data_list"]).map((row) =>
      mapShopeeAdsHourlyPerformance(row, endpoint),
    );
  }

  async listCampaignIds(
    marketplaceAccountId: string,
    params: {
      adType?: "all" | "auto" | "manual";
      offset?: number;
      limit?: number;
    },
  ): Promise<MarketplaceAdsCampaignIdPage> {
    const endpoint = "getProductLevelCampaignIdList";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {
        ...(params.adType ? { ad_type: params.adType } : {}),
        ...(params.offset !== undefined ? { offset: params.offset } : {}),
        ...(params.limit !== undefined ? { limit: params.limit } : {}),
      }),
      endpoint,
    );
    const campaignIds = recordList(response.campaign_list)
      .map((campaign) => stringValue(campaign.campaign_id))
      .filter((value): value is string => value !== null);
    const hasNextPage = booleanValue(response.has_next_page) ?? false;
    return {
      campaignIds,
      hasNextPage,
      nextOffset: this.nextOffset(
        response.next_offset,
        hasNextPage,
        params.offset,
        campaignIds.length,
        endpoint,
      ),
    };
  }

  async getCampaignSettings(
    marketplaceAccountId: string,
    params: { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignSetting[]> {
    this.assertCampaignIds(params.campaignIds);
    const endpoint = "getProductLevelCampaignSettingInfo";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {
        campaign_id_list: params.campaignIds.join(","),
        info_type_list: "1,2,3,4",
      }),
      endpoint,
    );
    return recordList(response.campaign_list).map((row) =>
      mapShopeeAdsCampaignSetting(row, endpoint),
    );
  }

  async getCampaignDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignDailyPerformance[]> {
    this.assertCampaignIds(params.campaignIds);
    return this.withoutInvalidProductCampaigns(
      params.campaignIds,
      async (campaignIds) => {
        const endpoint = "getProductCampaignDailyPerformance";
        const providerRange = this.providerDailyRange(params);
        const response = this.responseRecord(
          await this.get(endpoint, marketplaceAccountId, {
            campaign_id_list: campaignIds.join(","),
            ...providerRange,
          }),
          endpoint,
        );
        return recordList(response.campaign_list)
          .flatMap((campaign) =>
            recordList(campaign.metrics_list).map((metric) =>
              mapShopeeAdsCampaignDailyPerformance(campaign, metric, endpoint),
            ),
          )
          .filter((row) => this.inRequestedRange(row.dayKey, params));
      },
    );
  }

  async getCampaignHourlyPerformance(
    marketplaceAccountId: string,
    params: { campaignIds: string[]; performanceDate: string },
  ): Promise<MarketplaceAdsCampaignHourlyPerformance[]> {
    this.assertCampaignIds(params.campaignIds);
    return this.withoutInvalidProductCampaigns(
      params.campaignIds,
      async (campaignIds) => {
        const endpoint = "getProductCampaignHourlyPerformance";
        const response = this.responseRecord(
          await this.get(endpoint, marketplaceAccountId, {
            campaign_id_list: campaignIds.join(","),
            performance_date: this.providerDay(params.performanceDate),
          }),
          endpoint,
        );
        return recordList(response.campaign_list).flatMap((campaign) =>
          recordList(campaign.metrics_list).map((metric) =>
            mapShopeeAdsCampaignHourlyPerformance(campaign, metric, endpoint),
          ),
        );
      },
    );
  }

  private async withoutInvalidProductCampaigns<T>(
    campaignIds: string[],
    operation: (validCampaignIds: string[]) => Promise<T[]>,
  ): Promise<T[]> {
    try {
      return await operation(campaignIds);
    } catch (error) {
      const invalidIds = getInvalidShopeeProductCampaignIds(error, campaignIds);
      if (invalidIds === null) throw error;
      const validCampaignIds = campaignIds.filter(
        (campaignId) => !invalidIds.has(campaignId),
      );
      return validCampaignIds.length > 0 ? operation(validCampaignIds) : [];
    }
  }

  async getGmsCampaignPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsGmsCampaignPerformance[]> {
    const endpoint = "getGmsCampaignPerformance";
    let response: ShopeeAdsRecord;
    try {
      response = this.responseRecord(
        await this.post(endpoint, marketplaceAccountId, {
          start_date: this.providerDay(params.dateFrom),
          end_date: this.providerDay(params.dateTo),
        }),
        endpoint,
      );
    } catch (error) {
      if (this.isExpectedEmptyGms(error)) return [];
      throw error;
    }
    const dayKey = params.dateFrom === params.dateTo ? params.dateFrom : null;
    return recordList(response, ["campaign_list", "result_list"]).map((row) =>
      mapShopeeAdsGmsCampaignPerformance(row, endpoint, dayKey),
    );
  }

  async getGmsItemPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { offset?: number; limit?: number },
  ): Promise<MarketplaceAdsGmsItemPerformancePage> {
    if (params.dateFrom !== params.dateTo) {
      throw new BadRequestException(
        "GMS item performance exige um único dia por chamada",
      );
    }
    const endpoint = "getGmsItemPerformance";
    let response: ShopeeAdsRecord;
    try {
      response = this.responseRecord(
        await this.post(endpoint, marketplaceAccountId, {
          start_date: this.providerDay(params.dateFrom),
          end_date: this.providerDay(params.dateTo),
          ...(params.offset !== undefined ? { offset: params.offset } : {}),
          ...(params.limit !== undefined ? { limit: params.limit } : {}),
        }),
        endpoint,
      );
    } catch (error) {
      if (this.isExpectedEmptyGms(error)) return this.emptyGmsItemPage();
      throw error;
    }
    const providerRows = recordList(response.result_list);
    const campaignId = stringValue(response.campaign_id);
    if (!campaignId && providerRows.length === 0) {
      return this.emptyGmsItemPage();
    }
    const requiredCampaignId =
      campaignId ?? requiredId(response.campaign_id, endpoint, "campaign_id");
    const rows = providerRows.flatMap((row) =>
      stringValue(row.item_id)
        ? [
            mapShopeeAdsGmsItemPerformance(
              requiredCampaignId,
              row,
              params.dateFrom,
              endpoint,
            ),
          ]
        : [],
    );
    const hasNextPage = booleanValue(response.has_next_page) ?? false;
    return {
      rows,
      total: numberValue(response.total),
      hasNextPage,
      nextOffset: this.nextOffset(
        response.next_offset,
        hasNextPage,
        params.offset,
        rows.length,
        endpoint,
      ),
    };
  }

  async listGmsDeletedItems(
    marketplaceAccountId: string,
    params: { offset?: number; limit?: number } = {},
  ): Promise<MarketplaceAdsGmsDeletedItemsPage> {
    const endpoint = "listGmsUserDeletedItem";
    let response: ShopeeAdsRecord;
    try {
      response = this.responseRecord(
        await this.post(endpoint, marketplaceAccountId, {
          ...(params.offset !== undefined ? { offset: params.offset } : {}),
          ...(params.limit !== undefined ? { limit: params.limit } : {}),
        }),
        endpoint,
      );
    } catch (error) {
      if (this.isExpectedEmptyGms(error)) {
        return {
          campaignId: null,
          itemIds: [],
          total: 0,
          hasNextPage: false,
          nextOffset: null,
        };
      }
      throw error;
    }
    const itemIds = arrayValue(response.item_id_list)
      .map(stringValue)
      .filter((value): value is string => value !== null);
    const hasNextPage = booleanValue(response.has_next_page) ?? false;
    return {
      campaignId: stringValue(response.campaign_id),
      itemIds,
      total: numberValue(response.total),
      hasNextPage,
      nextOffset: this.nextOffset(
        response.next_offset,
        hasNextPage,
        params.offset,
        itemIds.length,
        endpoint,
      ),
    };
  }

  async getBalance(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsBalance> {
    const endpoint = "getTotalBalance";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {}),
      endpoint,
    );
    return {
      totalBalance: numberValue(response.total_balance),
      dataTimestamp: numberValue(response.data_timestamp),
    };
  }

  async getShopToggleInfo(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsShopToggleInfo> {
    const endpoint = "getShopToggleInfo";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {}),
      endpoint,
    );
    return {
      autoTopUp: booleanValue(response.auto_top_up),
      campaignSurge: booleanValue(response.campaign_surge),
      dataTimestamp: numberValue(response.data_timestamp),
    };
  }

  async getAdsFacilShopRate(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsFacilShopRate> {
    const endpoint = "getAdsFacilShopRate";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {}),
      endpoint,
    );
    return {
      rate: numberValue(response.rate),
      updatedAtTimestamp: numberValue(response.update_at),
    };
  }

  async checkGmsEligibility(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsGmsEligibility> {
    const endpoint = "checkCreateGmsProductCampaignEligibility";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {}),
      endpoint,
    );
    return {
      eligible: booleanValue(response.is_eligible) ?? false,
      reason: stringValue(response.reason),
    };
  }

  async getRecommendedKeywords(
    marketplaceAccountId: string,
    params: { itemId: string; inputKeyword?: string },
  ): Promise<MarketplaceAdsRecommendedKeywords> {
    const endpoint = "getRecommendedKeywordList";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {
        item_id: this.numericId(params.itemId, "itemId"),
        ...(params.inputKeyword ? { input_keyword: params.inputKeyword } : {}),
      }),
      endpoint,
    );
    return {
      itemId: requiredId(response.item_id, endpoint, "item_id"),
      inputKeyword: stringValue(response.input_keyword),
      keywords: recordList(response.suggested_keywords).flatMap((keyword) => {
        const value = stringValue(keyword.keyword);
        return value
          ? [
              {
                keyword: value,
                qualityScore: numberValue(keyword.quality_score),
                searchVolume: numberValue(keyword.search_volume),
                suggestedBid: numberValue(keyword.suggested_bid),
              },
            ]
          : [];
      }),
    };
  }

  async getRecommendedItems(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsRecommendedItem[]> {
    const endpoint = "getRecommendedItemList";
    const response = await this.get(endpoint, marketplaceAccountId, {});
    return recordList(response, ["item_list", "recommended_item_list"]).flatMap(
      (item) => {
        const itemId = stringValue(item.item_id);
        return itemId
          ? [
              {
                itemId,
                statuses: this.stringList(item.item_status_list),
                tags: this.stringList(item.sku_tag_list),
                ongoingAdTypes: this.stringList(item.ongoing_ad_type_list),
              },
            ]
          : [];
      },
    );
  }

  async getBudgetSuggestion(
    marketplaceAccountId: string,
    params: {
      biddingMethod: string;
      campaignPlacement: string;
      productSelection: string;
      referenceId: string;
      itemId?: string;
      discoveryAdsLocationNames?: string[];
      enhancedCpc?: boolean;
      roasTarget?: number;
    },
  ): Promise<MarketplaceAdsBudgetSuggestion> {
    const endpoint = "getCreateProductAdBudgetSuggestion";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {
        bidding_method: params.biddingMethod,
        campaign_placement: params.campaignPlacement,
        product_selection: params.productSelection,
        reference_id: params.referenceId,
        ...(params.itemId
          ? { item_id: this.numericId(params.itemId, "itemId") }
          : {}),
        ...(params.discoveryAdsLocationNames
          ? {
              discovery_ads_location_names:
                params.discoveryAdsLocationNames.join(","),
            }
          : {}),
        ...(params.enhancedCpc !== undefined
          ? { enhanced_cpc: String(params.enhancedCpc) }
          : {}),
        ...(params.roasTarget !== undefined
          ? { roas_target: params.roasTarget }
          : {}),
      }),
      endpoint,
    );
    const budget = recordValue(response.budget) ?? {};
    return {
      recommendedBudget: numberValue(budget.recommended_budget),
      minimumBudget: numberValue(budget.min_budget),
      maximumBudget: numberValue(budget.max_budget),
    };
  }

  async getRecommendedRoiTarget(
    marketplaceAccountId: string,
    params: { itemId: string; referenceId: string },
  ): Promise<MarketplaceAdsRecommendedRoiTarget> {
    const endpoint = "getProductRecommendedRoiTarget";
    const response = this.responseRecord(
      await this.get(endpoint, marketplaceAccountId, {
        item_id: this.numericId(params.itemId, "itemId"),
        reference_id: params.referenceId,
      }),
      endpoint,
    );
    return {
      lowerBound: this.roiPoint(response.lower_bound),
      exact: this.roiPoint(response.exact),
      upperBound: this.roiPoint(response.upper_bound),
    };
  }

  private get(
    endpoint: ShopeeAdsEndpoint,
    marketplaceAccountId: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request("GET", endpoint, marketplaceAccountId, params);
  }

  private post(
    endpoint: ShopeeAdsEndpoint,
    marketplaceAccountId: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request("POST", endpoint, marketplaceAccountId, body);
  }

  private async request(
    method: "GET" | "POST",
    endpoint: ShopeeAdsEndpoint,
    marketplaceAccountId: string,
    requestData: Record<string, unknown>,
  ): Promise<unknown> {
    const accessToken =
      await this.oauthService.getValidToken(marketplaceAccountId);
    const connection =
      await this.adsConnectionRepository.findByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection || !connection.isActive) {
      throw new NotFoundException("Conexão Shopee Ads ativa não encontrada");
    }
    const partnerId = this.partnerId();
    await this.rateLimiter.throttle(marketplaceAccountId, partnerId, endpoint);
    const timestamp = this.timestamp();
    const path = SHOPEE_ADS_ENDPOINT_PATHS[endpoint];
    const sign = buildShopeeShopSign({
      partnerId,
      path,
      timestamp,
      accessToken,
      shopId: connection.externalShopId,
      partnerKey: this.partnerKey(),
    });
    const authParams = {
      partner_id: partnerId,
      timestamp,
      access_token: accessToken,
      shop_id: connection.externalShopId,
      sign,
    };

    try {
      const response =
        method === "GET"
          ? await axios.get<ShopeeAdsEnvelope>(`${this.baseUrl()}${path}`, {
              timeout: SHOPEE_ADS_DEFAULT_TIMEOUT_MS,
              params: { ...authParams, ...requestData },
            })
          : await axios.post<ShopeeAdsEnvelope>(
              `${this.baseUrl()}${path}`,
              requestData,
              {
                timeout: SHOPEE_ADS_DEFAULT_TIMEOUT_MS,
                headers: { "Content-Type": "application/json" },
                params: authParams,
              },
            );
      return this.unwrap(response.data, endpoint);
    } catch (error) {
      const typed = this.typedTransportError(error, endpoint);
      await this.persistTypedFailure(marketplaceAccountId, typed);
      throw typed;
    }
  }

  private unwrap(
    body: ShopeeAdsEnvelope,
    endpoint: ShopeeAdsEndpoint,
  ): unknown {
    if (body.error) {
      if (body.error === "error_rate_limit" || body.error === "error_limit") {
        throw new ShopeeAdsRateLimitError(endpoint);
      }
      if (
        body.error === "error_auth" ||
        body.error === "error_api_permission" ||
        body.error === "error_partner_key_expired"
      ) {
        throw new ShopeeAdsAuthenticationError(body.error, endpoint);
      }
      throw new ShopeeAdsApiError(
        body.error,
        endpoint,
        false,
        typeof body.message === "string"
          ? body.message.slice(0, 1_000)
          : undefined,
      );
    }
    return body.response ?? body;
  }

  private typedTransportError(
    error: unknown,
    endpoint: ShopeeAdsEndpoint,
  ): ShopeeAdsApiError | ShopeeAdsRateLimitError {
    if (
      error instanceof ShopeeAdsApiError ||
      error instanceof ShopeeAdsRateLimitError
    ) {
      return error;
    }
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      if (status === 429) return new ShopeeAdsRateLimitError(endpoint);
      if (status === 401 || status === 403) {
        return new ShopeeAdsAuthenticationError(`HTTP_${status}`, endpoint);
      }
      return new ShopeeAdsApiError(
        status ? `HTTP_${status}` : (error.code ?? "TRANSPORT_ERROR"),
        endpoint,
        !status || status >= 500,
      );
    }
    return new ShopeeAdsApiError("UNKNOWN_TRANSPORT_ERROR", endpoint, true);
  }

  private async persistTypedFailure(
    marketplaceAccountId: string,
    error: ShopeeAdsApiError | ShopeeAdsRateLimitError,
  ): Promise<void> {
    if (!(error instanceof ShopeeAdsAuthenticationError)) return;
    const invalidToken =
      error.code === "error_auth" || error.code === "HTTP_401";
    await this.adsConnectionRepository
      .update(marketplaceAccountId, {
        ...(invalidToken ? { isActive: false, tokenStatus: "invalid" } : {}),
        lastErrorCode: error.code,
      })
      .catch(() => undefined);
  }

  private isExpectedEmptyGms(error: unknown): boolean {
    return (
      error instanceof ShopeeAdsApiError &&
      EXPECTED_EMPTY_GMS_CODES.has(error.code)
    );
  }

  private emptyGmsItemPage(): MarketplaceAdsGmsItemPerformancePage {
    return { rows: [], total: 0, hasNextPage: false, nextOffset: null };
  }

  private responseRecord(value: unknown, endpoint: string): ShopeeAdsRecord {
    const response = recordValue(value);
    if (!response) {
      throw new ShopeeAdsApiError("INVALID_RESPONSE", endpoint, false);
    }
    return response;
  }

  private providerDay(dayKey: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
    if (!match || !this.isValidCivilDay(dayKey)) {
      throw new BadRequestException("Data de Ads deve usar yyyy-MM-dd");
    }
    return `${match[3]}-${match[2]}-${match[1]}`;
  }

  private providerDailyRange(params: MarketplaceAdsDateRange): {
    start_date: string;
    end_date: string;
  } {
    this.providerDay(params.dateFrom);
    const endDate = this.providerDay(params.dateTo);
    if (params.dateFrom !== params.dateTo) {
      return {
        start_date: this.providerDay(params.dateFrom),
        end_date: endDate,
      };
    }
    const paddedStart = new Date(`${params.dateFrom}T00:00:00.000Z`);
    paddedStart.setUTCDate(paddedStart.getUTCDate() - 1);
    return {
      start_date: this.providerDay(paddedStart.toISOString().slice(0, 10)),
      end_date: endDate,
    };
  }

  private inRequestedRange(
    dayKey: string,
    params: MarketplaceAdsDateRange,
  ): boolean {
    return dayKey >= params.dateFrom && dayKey <= params.dateTo;
  }

  private assertCampaignIds(campaignIds: string[]): void {
    if (campaignIds.length === 0 || campaignIds.length > 100) {
      throw new BadRequestException(
        "campaignIds deve conter entre 1 e 100 IDs",
      );
    }
    for (const campaignId of campaignIds)
      this.numericId(campaignId, "campaignId");
  }

  private numericId(value: string, field: string): string {
    if (!/^\d+$/.test(value)) {
      throw new BadRequestException(`${field} deve ser numérico`);
    }
    return value;
  }

  private nextOffset(
    providerValue: unknown,
    hasNextPage: boolean,
    currentOffset: number | undefined,
    returnedRows: number,
    endpoint: string,
  ): number | null {
    if (!hasNextPage) return null;
    const providerOffset = numberValue(providerValue);
    const nextOffset = providerOffset ?? (currentOffset ?? 0) + returnedRows;
    if (nextOffset <= (currentOffset ?? 0)) {
      throw new ShopeeAdsApiError("INVALID_PAGINATION", endpoint, false);
    }
    return nextOffset;
  }

  private isValidCivilDay(dayKey: string): boolean {
    const [year = 0, month = 0, day = 0] = dayKey.split("-").map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    return (
      utc.getUTCFullYear() === year &&
      utc.getUTCMonth() === month - 1 &&
      utc.getUTCDate() === day
    );
  }

  private stringList(value: unknown): string[] {
    return arrayValue(value)
      .map(stringValue)
      .filter((entry): entry is string => entry !== null);
  }

  private roiPoint(value: unknown): MarketplaceAdsRoiTargetPoint | null {
    const point = recordValue(value);
    return point
      ? {
          value: numberValue(point.value),
          percentile: numberValue(point.percentile),
        }
      : null;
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

  private baseUrl(): string {
    return (
      process.env.SHOPEE_API_BASE_URL?.trim() ?? SHOPEE_DEFAULT_API_BASE_URL
    ).replace(/\/+$/, "");
  }

  private timestamp(): number {
    return Math.floor(Date.now() / 1000);
  }
}
