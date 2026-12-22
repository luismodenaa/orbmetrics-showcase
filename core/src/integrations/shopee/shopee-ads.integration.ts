import { Injectable } from "@nestjs/common";
import {
  IMarketplaceAdsIntegration,
  MarketplaceAdsBalance,
  MarketplaceAdsBudgetSuggestion,
  MarketplaceAdsCampaignDailyPerformance,
  MarketplaceAdsCampaignHourlyPerformance,
  MarketplaceAdsCampaignIdPage,
  MarketplaceAdsCampaignSetting,
  MarketplaceAdsConnectionStatus,
  MarketplaceAdsDailyPerformance,
  MarketplaceAdsDateRange,
  MarketplaceAdsFacilShopRate,
  MarketplaceAdsGmsCampaignPerformance,
  MarketplaceAdsGmsDeletedItemsPage,
  MarketplaceAdsGmsEligibility,
  MarketplaceAdsGmsItemPerformancePage,
  MarketplaceAdsHourlyPerformance,
  MarketplaceAdsOAuthExchangeContext,
  MarketplaceAdsRecommendedItem,
  MarketplaceAdsRecommendedKeywords,
  MarketplaceAdsRecommendedRoiTarget,
  MarketplaceAdsShopToggleInfo,
} from "../base/marketplace-ads.interface";
import { ShopeeAdsApiService } from "./shopee-ads-api.service";
import { ShopeeAdsOAuthService } from "./shopee-ads-oauth.service";

@Injectable()
export class ShopeeAdsIntegration implements IMarketplaceAdsIntegration {
  constructor(
    private readonly oauthService: ShopeeAdsOAuthService,
    private readonly apiService: ShopeeAdsApiService,
  ) {}

  isConfigured(): boolean {
    return this.oauthService.isConfigured();
  }

  getAuthorizationUrl(state: string): string {
    return this.oauthService.getAuthorizationUrl(state);
  }

  exchangeCodeForTokens(
    code: string,
    context: MarketplaceAdsOAuthExchangeContext,
  ): Promise<MarketplaceAdsConnectionStatus> {
    return this.oauthService.exchangeCodeForTokens(code, context);
  }

  getValidToken(marketplaceAccountId: string): Promise<string> {
    return this.oauthService.getValidToken(marketplaceAccountId);
  }

  refreshAccessToken(marketplaceAccountId: string): Promise<string> {
    return this.oauthService.refreshAccessToken(marketplaceAccountId);
  }

  getAccountDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsDailyPerformance[]> {
    return this.apiService.getAccountDailyPerformance(
      marketplaceAccountId,
      params,
    );
  }

  getAccountHourlyPerformance(
    marketplaceAccountId: string,
    params: { performanceDate: string },
  ): Promise<MarketplaceAdsHourlyPerformance[]> {
    return this.apiService.getAccountHourlyPerformance(
      marketplaceAccountId,
      params,
    );
  }

  listCampaignIds(
    marketplaceAccountId: string,
    params: {
      adType?: "all" | "auto" | "manual";
      offset?: number;
      limit?: number;
    },
  ): Promise<MarketplaceAdsCampaignIdPage> {
    return this.apiService.listCampaignIds(marketplaceAccountId, params);
  }

  getCampaignSettings(
    marketplaceAccountId: string,
    params: { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignSetting[]> {
    return this.apiService.getCampaignSettings(marketplaceAccountId, params);
  }

  getCampaignDailyPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { campaignIds: string[] },
  ): Promise<MarketplaceAdsCampaignDailyPerformance[]> {
    return this.apiService.getCampaignDailyPerformance(
      marketplaceAccountId,
      params,
    );
  }

  getCampaignHourlyPerformance(
    marketplaceAccountId: string,
    params: { campaignIds: string[]; performanceDate: string },
  ): Promise<MarketplaceAdsCampaignHourlyPerformance[]> {
    return this.apiService.getCampaignHourlyPerformance(
      marketplaceAccountId,
      params,
    );
  }

  getGmsCampaignPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange,
  ): Promise<MarketplaceAdsGmsCampaignPerformance[]> {
    return this.apiService.getGmsCampaignPerformance(
      marketplaceAccountId,
      params,
    );
  }

  getGmsItemPerformance(
    marketplaceAccountId: string,
    params: MarketplaceAdsDateRange & { offset?: number; limit?: number },
  ): Promise<MarketplaceAdsGmsItemPerformancePage> {
    return this.apiService.getGmsItemPerformance(marketplaceAccountId, params);
  }

  listGmsDeletedItems(
    marketplaceAccountId: string,
    params?: { offset?: number; limit?: number },
  ): Promise<MarketplaceAdsGmsDeletedItemsPage> {
    return this.apiService.listGmsDeletedItems(marketplaceAccountId, params);
  }

  getBalance(marketplaceAccountId: string): Promise<MarketplaceAdsBalance> {
    return this.apiService.getBalance(marketplaceAccountId);
  }

  getShopToggleInfo(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsShopToggleInfo> {
    return this.apiService.getShopToggleInfo(marketplaceAccountId);
  }

  getAdsFacilShopRate(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsFacilShopRate> {
    return this.apiService.getAdsFacilShopRate(marketplaceAccountId);
  }

  checkGmsEligibility(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsGmsEligibility> {
    return this.apiService.checkGmsEligibility(marketplaceAccountId);
  }

  getRecommendedKeywords(
    marketplaceAccountId: string,
    params: { itemId: string; inputKeyword?: string },
  ): Promise<MarketplaceAdsRecommendedKeywords> {
    return this.apiService.getRecommendedKeywords(marketplaceAccountId, params);
  }

  getRecommendedItems(
    marketplaceAccountId: string,
  ): Promise<MarketplaceAdsRecommendedItem[]> {
    return this.apiService.getRecommendedItems(marketplaceAccountId);
  }

  getBudgetSuggestion(
    marketplaceAccountId: string,
    params: Parameters<IMarketplaceAdsIntegration["getBudgetSuggestion"]>[1],
  ): Promise<MarketplaceAdsBudgetSuggestion> {
    return this.apiService.getBudgetSuggestion(marketplaceAccountId, params);
  }

  getRecommendedRoiTarget(
    marketplaceAccountId: string,
    params: { itemId: string; referenceId: string },
  ): Promise<MarketplaceAdsRecommendedRoiTarget> {
    return this.apiService.getRecommendedRoiTarget(
      marketplaceAccountId,
      params,
    );
  }
}
