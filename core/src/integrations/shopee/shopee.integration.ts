import { Injectable, NotImplementedException, Optional } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { IMarketplaceIntegration } from "../base/marketplace.interface";
import {
  AccountVisitTimeWindow,
  AdsItemMetricsResult,
  AdvertiserInfo,
  ItemVisitTimeWindow,
  KnownShipmentEvidenceContext,
  MarketplaceCapabilities,
  MarketplaceItemSearchStatus,
  MarketplaceItemsBatchResult,
  MarketplaceItemsPage,
  MarketplaceItemSkuUpdate,
  MarketplaceListingPriceState,
  MarketplaceListingPriceUpdateResult,
  MarketplaceOrderDiscounts,
  MarketplacePromotion,
  MarketplacePromotionCandidate,
  MarketplacePromotionItemMutationPayload,
  MarketplacePromotionItemRemovalInput,
  MarketplacePromotionItemsPage,
  MarketplacePromotionItemsQuery,
  MarketplacePromotionListResponse,
  MarketplacePromotionOffer,
  NormalizedAdsMetrics,
  NormalizedItem,
  NormalizedMarketplaceReturn,
  NormalizedOrder,
  NormalizedPostPurchaseClaim,
  NormalizedSeller,
  OAuthExchangeContext,
  OAuthTokens,
  OrdersBatchResult,
  NormalizedShipmentEvidence,
  PostPurchaseClaimsSearchPage,
  PostPurchaseClaimsSearchParams,
  SyncParams,
} from "../base/marketplace.types";
import { ShopeeApiService } from "./shopee-api.service";
import { ShopeeOAuthService } from "./shopee-oauth.service";
import { IMarketplaceAdsIntegration } from "../base/marketplace-ads.interface";
import { ShopeeAdsIntegration } from "./shopee-ads.integration";

@Injectable()
export class ShopeeIntegration implements IMarketplaceIntegration {
  readonly marketplace = Marketplace.SHOPEE;
  readonly capabilities: MarketplaceCapabilities = {
    orders: true,
    items: true,
    orderFinancials: true,
    shipmentsHistory: false,
    shippingCostMonitoring: false,
    webhooks: true,
    visits: false,
    promotions: false,
    ads: false,
    postPurchase: false,
  };

  constructor(
    private readonly oauthService: ShopeeOAuthService,
    private readonly apiService: ShopeeApiService,
    @Optional() private readonly adsAdapter?: ShopeeAdsIntegration,
  ) {}

  get ads(): IMarketplaceAdsIntegration | undefined {
    return this.adsAdapter?.isConfigured() ? this.adsAdapter : undefined;
  }

  getAuthorizationUrl(state: string, codeChallenge: string): string {
    return this.oauthService.getAuthorizationUrl(state, codeChallenge);
  }

  exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
    context?: OAuthExchangeContext,
  ): Promise<OAuthTokens> {
    return this.oauthService.exchangeCodeForTokens(code, codeVerifier, context);
  }

  refreshAccessToken(
    refreshToken: string,
    marketplaceAccountId?: string,
  ): Promise<OAuthTokens> {
    return this.oauthService.refreshAccessToken(
      refreshToken,
      marketplaceAccountId,
    );
  }

  getValidToken(marketplaceAccountId: string): Promise<string> {
    return this.apiService.getValidToken(marketplaceAccountId);
  }

  getSellerInfo(
    accessToken: string,
    marketplaceAccountId?: string,
    externalSellerId?: string,
  ): Promise<NormalizedSeller> {
    return this.apiService.getSellerInfo(
      accessToken,
      marketplaceAccountId,
      externalSellerId,
    );
  }

  getOrders(
    accessToken: string,
    params: SyncParams,
  ): Promise<NormalizedOrder[]> {
    return this.apiService.getOrders(accessToken, params);
  }

  getOrdersDetailed(
    accessToken: string,
    params: SyncParams,
  ): Promise<OrdersBatchResult> {
    return this.apiService.getOrdersDetailed(accessToken, params);
  }

  getSingleOrder(
    accessToken: string,
    orderId: string,
    marketplaceAccountId?: string,
    context?: { source?: "webhook" | "manual" | "scheduler" },
  ): Promise<NormalizedOrder> {
    return this.apiService.getSingleOrder(
      accessToken,
      orderId,
      marketplaceAccountId,
      context,
    );
  }

  getOrderDiscounts(
    marketplaceAccountId: string,
    orderId: string,
  ): Promise<MarketplaceOrderDiscounts | null> {
    return this.apiService.getOrderDiscounts(marketplaceAccountId, orderId);
  }

  getShipmentEvidence(
    _marketplaceAccountId: string,
    _shipmentExternalId: string,
    _knownContext?: KnownShipmentEvidenceContext,
  ): Promise<NormalizedShipmentEvidence> {
    throw new NotImplementedException(
      "Monitoramento de custo de frete ainda não é suportado para Shopee",
    );
  }

  getItems(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<NormalizedItem[]> {
    return this.apiService.getItems(accessToken, externalSellerId, accountId);
  }

  searchItemsPage(
    accessToken: string,
    externalSellerId: string,
    status: MarketplaceItemSearchStatus,
    offset: number,
    order?: string,
    accountId?: string,
  ): Promise<MarketplaceItemsPage> {
    return this.apiService.searchItemsPage(
      accessToken,
      externalSellerId,
      status,
      offset,
      order,
      accountId,
    );
  }

  searchItemsScan(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<string[]> {
    return this.apiService.searchItemsScan(
      accessToken,
      externalSellerId,
      accountId,
    );
  }

  getItemsBatch(
    accessToken: string,
    itemIds: string[],
    accountId?: string,
  ): Promise<NormalizedItem[] | MarketplaceItemsBatchResult> {
    return this.apiService.getItemsBatch(accessToken, itemIds, accountId);
  }

  getSingleItem(
    accessToken: string,
    itemId: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedItem> {
    return this.apiService.getSingleItem(
      accessToken,
      itemId,
      marketplaceAccountId,
    );
  }

  getItemVisitsTimeWindow(
    accessToken: string,
    itemIds: string[],
    params: { last: number; unit: "day"; ending?: string },
    accountId?: string,
  ): Promise<ItemVisitTimeWindow[]> {
    return this.apiService.getItemVisitsTimeWindow(
      accessToken,
      itemIds,
      params,
      accountId,
    );
  }

  getAccountVisitsTimeWindow(
    accessToken: string,
    externalSellerId: string,
    params: { last: number; unit: "day"; ending?: string },
    accountId?: string,
  ): Promise<AccountVisitTimeWindow> {
    return this.apiService.getAccountVisitsTimeWindow(
      accessToken,
      externalSellerId,
      params,
      accountId,
    );
  }

  updateItemSellerSkus(
    marketplaceAccountId: string,
    externalItemId: string,
    data: MarketplaceItemSkuUpdate,
  ): Promise<void> {
    return this.apiService.updateItemSellerSkus(
      marketplaceAccountId,
      externalItemId,
      data,
    );
  }

  listAutomatedPricingItemIds(
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<Set<string>> {
    return this.apiService.listAutomatedPricingItemIds(
      marketplaceAccountId,
      externalSellerId,
    );
  }

  getListingPriceState(
    marketplaceAccountId: string,
    externalItemId: string,
  ): Promise<MarketplaceListingPriceState> {
    return this.apiService.getListingPriceState(
      marketplaceAccountId,
      externalItemId,
    );
  }

  updateItemListingPrice(
    marketplaceAccountId: string,
    externalItemId: string,
    price: number,
  ): Promise<MarketplaceListingPriceUpdateResult> {
    return this.apiService.updateItemListingPrice(
      marketplaceAccountId,
      externalItemId,
      price,
    );
  }

  getAdvertiserId(
    accessToken: string,
    marketplaceAccountId?: string,
  ): Promise<AdvertiserInfo | null> {
    return this.apiService.getAdvertiserId(accessToken, marketplaceAccountId);
  }

  getAdsDailyMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    marketplaceAccountId?: string,
  ): Promise<NormalizedAdsMetrics[]> {
    return this.apiService.getAdsDailyMetrics(
      accessToken,
      advertiserId,
      siteId,
      params,
      marketplaceAccountId,
    );
  }

  getAdsItemMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    marketplaceAccountId?: string,
  ): Promise<AdsItemMetricsResult> {
    return this.apiService.getAdsItemMetrics(
      accessToken,
      advertiserId,
      siteId,
      params,
      marketplaceAccountId,
    );
  }

  listUserPromotions(
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<MarketplacePromotionListResponse> {
    return this.apiService.listUserPromotions(
      marketplaceAccountId,
      externalSellerId,
    );
  }

  getPromotionDetails(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
  ): Promise<MarketplacePromotion> {
    return this.apiService.getPromotionDetails(
      marketplaceAccountId,
      promotionId,
      promotionType,
    );
  }

  getPromotionCandidate(
    marketplaceAccountId: string,
    candidateId: string,
  ): Promise<MarketplacePromotionCandidate> {
    return this.apiService.getPromotionCandidate(
      marketplaceAccountId,
      candidateId,
    );
  }

  getPromotionOffer(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<MarketplacePromotionOffer> {
    return this.apiService.getPromotionOffer(marketplaceAccountId, offerId);
  }

  getPromotionItems(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
    options?: MarketplacePromotionItemsQuery,
  ): Promise<MarketplacePromotionItemsPage> {
    return this.apiService.getPromotionItems(
      marketplaceAccountId,
      promotionId,
      promotionType,
      options,
    );
  }

  createSellerCampaign(
    marketplaceAccountId: string,
    data: { name: string; start_date: string; finish_date: string },
  ): Promise<MarketplacePromotion> {
    return this.apiService.createSellerCampaign(marketplaceAccountId, data);
  }

  updateSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
    data: Partial<{ name: string; start_date: string; finish_date: string }>,
  ): Promise<MarketplacePromotion> {
    return this.apiService.updateSellerCampaign(
      marketplaceAccountId,
      promotionId,
      data,
    );
  }

  deleteSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
  ): Promise<void> {
    return this.apiService.deleteSellerCampaign(
      marketplaceAccountId,
      promotionId,
    );
  }

  addItemToPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }> {
    return this.apiService.addItemToPromotion(
      marketplaceAccountId,
      mlItemId,
      data,
    );
  }

  updateItemInPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }> {
    return this.apiService.updateItemInPromotion(
      marketplaceAccountId,
      mlItemId,
      data,
    );
  }

  removeItemFromPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    input: MarketplacePromotionItemRemovalInput,
  ): Promise<void> {
    return this.apiService.removeItemFromPromotion(
      marketplaceAccountId,
      mlItemId,
      input,
    );
  }

  getPostPurchaseClaim(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedPostPurchaseClaim> {
    return this.apiService.getPostPurchaseClaim(marketplaceAccountId, claimId);
  }

  getPostPurchaseClaimReturns(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedMarketplaceReturn[]> {
    return this.apiService.getPostPurchaseClaimReturns(
      marketplaceAccountId,
      claimId,
    );
  }

  searchPostPurchaseClaims(
    marketplaceAccountId: string,
    params: PostPurchaseClaimsSearchParams,
  ): Promise<PostPurchaseClaimsSearchPage> {
    return this.apiService.searchPostPurchaseClaims(
      marketplaceAccountId,
      params,
    );
  }
}
