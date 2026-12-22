import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { IMarketplaceIntegration } from "../base/marketplace.interface";
import {
  AdsItemMetricsResult,
  KnownShipmentEvidenceContext,
  MarketplaceCapabilities,
  MarketplaceItemSearchStatus,
  MarketplaceItemsBatchResult,
  MarketplaceItemsPage,
  OAuthTokens,
  NormalizedSeller,
  NormalizedOrder,
  NormalizedMarketplaceReturn,
  NormalizedPostPurchaseClaim,
  PostPurchaseClaimsSearchPage,
  PostPurchaseClaimsSearchParams,
  NormalizedItem,
  NormalizedAdsMetrics,
  AdvertiserInfo,
  SyncParams,
  ItemVisitTimeWindow,
  AccountVisitTimeWindow,
  MarketplacePromotionListResponse,
  MarketplacePromotion,
  MarketplacePromotionCandidate,
  MarketplacePromotionItemMutationPayload,
  MarketplacePromotionItemRemovalInput,
  MarketplacePromotionItemsQuery,
  MarketplacePromotionOffer,
  MarketplacePromotionItemsPage,
  MarketplaceItemSkuUpdate,
  MarketplaceListingPriceState,
  MarketplaceListingPriceUpdateResult,
  MarketplaceOrderDiscounts,
  OAuthExchangeContext,
  OrdersBatchResult,
  NormalizedShipmentEvidence,
} from "../base/marketplace.types";
import { MercadoLivreOAuthService } from "./mercadolivre-oauth.service";
import { MercadoLivreApiService } from "./mercadolivre-api.service";

@Injectable()
export class MercadoLivreIntegration implements IMarketplaceIntegration {
  readonly marketplace: Marketplace = Marketplace.MERCADO_LIVRE;
  readonly capabilities: MarketplaceCapabilities = {
    orders: true,
    items: true,
    orderFinancials: true,
    shipmentsHistory: true,
    shippingCostMonitoring: true,
    webhooks: true,
    visits: true,
    promotions: true,
    ads: true,
    postPurchase: true,
  };

  constructor(
    private readonly oauthService: MercadoLivreOAuthService,
    private readonly apiService: MercadoLivreApiService,
  ) {}

  getAuthorizationUrl(state: string, codeChallenge: string): string {
    return this.oauthService.getAuthorizationUrl(state, codeChallenge);
  }

  exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
    _context?: OAuthExchangeContext,
  ): Promise<OAuthTokens> {
    return this.oauthService.exchangeCodeForTokens(code, codeVerifier);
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
    _externalSellerId?: string,
  ): Promise<NormalizedSeller> {
    return this.apiService.getSellerInfo(accessToken, marketplaceAccountId);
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
  ): Promise<NormalizedOrder> {
    return this.apiService.getSingleOrder(
      accessToken,
      orderId,
      marketplaceAccountId,
    );
  }

  getOrderDiscounts(
    marketplaceAccountId: string,
    orderId: string,
  ): Promise<MarketplaceOrderDiscounts | null> {
    return this.apiService.getOrderDiscounts(marketplaceAccountId, orderId);
  }

  getShipmentEvidence(
    marketplaceAccountId: string,
    shipmentExternalId: string,
    knownContext?: KnownShipmentEvidenceContext,
  ): Promise<NormalizedShipmentEvidence> {
    return this.apiService.getShipmentEvidence(
      marketplaceAccountId,
      shipmentExternalId,
      knownContext,
    );
  }

  async getPostPurchaseClaim(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedPostPurchaseClaim> {
    const accessToken =
      await this.apiService.getValidToken(marketplaceAccountId);
    return this.apiService.getPostPurchaseClaim(
      accessToken,
      claimId,
      marketplaceAccountId,
    );
  }

  async getPostPurchaseClaimReturns(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedMarketplaceReturn[]> {
    const accessToken =
      await this.apiService.getValidToken(marketplaceAccountId);
    return this.apiService.getPostPurchaseClaimReturns(
      accessToken,
      claimId,
      marketplaceAccountId,
    );
  }

  async searchPostPurchaseClaims(
    marketplaceAccountId: string,
    params: PostPurchaseClaimsSearchParams,
  ): Promise<PostPurchaseClaimsSearchPage> {
    const accessToken =
      await this.apiService.getValidToken(marketplaceAccountId);
    return this.apiService.searchPostPurchaseClaims(
      accessToken,
      params,
      marketplaceAccountId,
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
    const mlStatus =
      status === "active" || status === "paused" || status === "closed"
        ? status
        : undefined;
    return this.apiService.searchItemsPage(
      accessToken,
      externalSellerId,
      mlStatus,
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
    return this.apiService.getItemsBatchDetailed(
      accessToken,
      itemIds,
      accountId,
    );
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
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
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
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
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

  // ─── Product Ads ───────────────────────────────────────────────────────────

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
}
