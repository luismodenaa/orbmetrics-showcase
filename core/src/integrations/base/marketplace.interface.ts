import { Marketplace } from "@prisma/client";
import {
  AdsItemMetricsResult,
  KnownShipmentEvidenceContext,
  OAuthTokens,
  NormalizedSeller,
  NormalizedOrder,
  NormalizedItem,
  NormalizedMarketplaceReturn,
  NormalizedPostPurchaseClaim,
  PostPurchaseClaimsSearchPage,
  PostPurchaseClaimsSearchParams,
  NormalizedAdsMetrics,
  AdvertiserInfo,
  SyncParams,
  ItemVisitTimeWindow,
  AccountVisitTimeWindow,
  MarketplaceCapabilities,
  MarketplaceItemSearchStatus,
  MarketplaceItemsBatchResult,
  MarketplaceItemsPage,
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
  NormalizedShipmentEvidence,
  OAuthExchangeContext,
  OrdersBatchResult,
} from "./marketplace.types";
import { IMarketplaceAdsIntegration } from "./marketplace-ads.interface";

export interface IMarketplaceIntegration {
  readonly marketplace: Marketplace;
  readonly capabilities: MarketplaceCapabilities;
  readonly ads?: IMarketplaceAdsIntegration;

  // ─── OAuth ───────────────────────────────────────────────────────────────────

  /**
   * Gera a URL de autorização OAuth do marketplace.
   * @param state token de estado OAuth assinado e de uso único
   */
  getAuthorizationUrl(state: string, codeChallenge: string): string;

  /**
   * Troca o authorization code por tokens de acesso.
   */
  exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
    context?: OAuthExchangeContext,
  ): Promise<OAuthTokens>;

  /**
   * Renova os tokens usando o refresh token.
   */
  refreshAccessToken(
    refreshToken: string,
    marketplaceAccountId?: string,
  ): Promise<OAuthTokens>;

  /**
   * Retorna um access token válido, refrescando se necessário.
   * @param marketplaceAccountId ID interno da MarketplaceAccount
   */
  getValidToken(marketplaceAccountId: string): Promise<string>;

  // ─── Dados ───────────────────────────────────────────────────────────────────

  /**
   * Busca informações do seller autenticado.
   */
  getSellerInfo(
    accessToken: string,
    marketplaceAccountId?: string,
    externalSellerId?: string,
  ): Promise<NormalizedSeller>;

  /**
   * Busca pedidos do seller.
   */
  getOrders(
    accessToken: string,
    params: SyncParams,
  ): Promise<NormalizedOrder[]>;

  getOrdersDetailed(
    accessToken: string,
    params: SyncParams,
  ): Promise<OrdersBatchResult>;

  getSingleOrder(
    accessToken: string,
    orderId: string,
    marketplaceAccountId?: string,
    context?: { source?: "webhook" | "manual" | "scheduler" },
  ): Promise<NormalizedOrder>;

  /**
   * Busca descontos detalhados de uma order quando o marketplace expõe esse recurso.
   * Usado para atribuição de vendas a promoções sem alterar métricas gerais de pedidos.
   */
  getOrderDiscounts(
    marketplaceAccountId: string,
    orderId: string,
  ): Promise<MarketplaceOrderDiscounts | null>;

  /**
   * Retorna uma projeção sanitizada do custo efetivo e da composição física do
   * shipment. Implementações devem aplicar o rate limiter do marketplace e
   * nunca expor endereço, telefone ou payload cru.
   */
  getShipmentEvidence(
    marketplaceAccountId: string,
    shipmentExternalId: string,
    knownContext?: KnownShipmentEvidenceContext,
  ): Promise<NormalizedShipmentEvidence>;

  getPostPurchaseClaim(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedPostPurchaseClaim>;

  getPostPurchaseClaimReturns(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<NormalizedMarketplaceReturn[]>;

  searchPostPurchaseClaims(
    marketplaceAccountId: string,
    params: PostPurchaseClaimsSearchParams,
  ): Promise<PostPurchaseClaimsSearchPage>;

  /**
   * Busca anúncios do seller (active, paused e closed).
   * @param accountId  marketplaceAccountId — chave estável para o rate limiter
   */
  getItems(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<NormalizedItem[]>;

  searchItemsPage(
    accessToken: string,
    externalSellerId: string,
    status: MarketplaceItemSearchStatus,
    offset: number,
    order?: string,
    accountId?: string,
  ): Promise<MarketplaceItemsPage>;

  searchItemsScan(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<string[]>;

  getItemsBatch(
    accessToken: string,
    itemIds: string[],
    accountId?: string,
  ): Promise<NormalizedItem[] | MarketplaceItemsBatchResult>;

  getSingleItem(
    accessToken: string,
    itemId: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedItem>;

  /**
   * Busca visitas diárias por item em janela móvel.
   * O caller define `ending` para controlar se o dia atual entra como parcial.
   */
  getItemVisitsTimeWindow(
    accessToken: string,
    itemIds: string[],
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
    accountId?: string,
  ): Promise<ItemVisitTimeWindow[]>;

  /**
   * Busca visitas diárias agregadas por conta em janela móvel.
   * Use para KPI de visitas/conversão sem fan-out item-a-item.
   */
  getAccountVisitsTimeWindow(
    accessToken: string,
    externalSellerId: string,
    params: {
      last: number;
      unit: "day";
      ending?: string;
    },
    accountId?: string,
  ): Promise<AccountVisitTimeWindow>;

  /**
   * Atualiza SKU no marketplace. Em anúncios com variações, caller deve enviar
   * todas as variações para preservar ids omitidos em PUT do Mercado Livre.
   */
  updateItemSellerSkus(
    marketplaceAccountId: string,
    externalItemId: string,
    data: MarketplaceItemSkuUpdate,
  ): Promise<void>;

  /**
   * Lista anúncios com automação de preço ativa para a conta.
   * Usado no reconcile de catálogo para bloquear alterações manuais de preço.
   */
  listAutomatedPricingItemIds(
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<Set<string>>;

  /**
   * Lê preço e travas operacionais do anúncio antes de mutações de preço.
   */
  getListingPriceState(
    marketplaceAccountId: string,
    externalItemId: string,
  ): Promise<MarketplaceListingPriceState>;

  /**
   * Atualiza o preço real do anúncio no marketplace.
   */
  updateItemListingPrice(
    marketplaceAccountId: string,
    externalItemId: string,
    price: number,
  ): Promise<MarketplaceListingPriceUpdateResult>;

  // ─── Product Ads ─────────────────────────────────────────────────────────────

  /**
   * Retorna o advertiser_id e site_id do seller no Product Ads.
   * Retorna null se o seller não tiver Product Ads habilitado (estado válido — não lança exceção).
   * O site_id (ex: "MLB", "MLA") é necessário para construir as URLs de Product Ads corretamente.
   */
  getAdvertiserId(
    accessToken: string,
    marketplaceAccountId?: string,
  ): Promise<AdvertiserInfo | null>;

  /**
   * Métricas diárias agregadas de todas as campanhas.
   * dateTo deve ser sempre subDays(today, 1) — dados de ads têm delay D-1.
   * siteId: site do advertiser (ex: "MLB") — evita hardcode por país.
   */
  getAdsDailyMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    marketplaceAccountId?: string,
  ): Promise<NormalizedAdsMetrics[]>;

  /**
   * Métricas diárias por item (para enriquecer ItemPerformanceSnapshot).
   * siteId: site do advertiser (ex: "MLB") — evita hardcode por país.
   */
  getAdsItemMetrics(
    accessToken: string,
    advertiserId: string,
    siteId: string,
    params: SyncParams,
    marketplaceAccountId?: string,
  ): Promise<AdsItemMetricsResult>;

  // ─── Promotions ─────────────────────────────────────────────────────────────

  listUserPromotions(
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<MarketplacePromotionListResponse>;

  getPromotionDetails(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
  ): Promise<MarketplacePromotion>;

  getPromotionCandidate(
    marketplaceAccountId: string,
    candidateId: string,
  ): Promise<MarketplacePromotionCandidate>;

  getPromotionOffer(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<MarketplacePromotionOffer>;

  getPromotionItems(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
    options?: MarketplacePromotionItemsQuery,
  ): Promise<MarketplacePromotionItemsPage>;

  createSellerCampaign(
    marketplaceAccountId: string,
    data: { name: string; start_date: string; finish_date: string },
  ): Promise<MarketplacePromotion>;

  updateSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
    data: Partial<{ name: string; start_date: string; finish_date: string }>,
  ): Promise<MarketplacePromotion>;

  deleteSellerCampaign(
    marketplaceAccountId: string,
    promotionId: string,
  ): Promise<void>;

  addItemToPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }>;

  updateItemInPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }>;

  removeItemFromPromotion(
    marketplaceAccountId: string,
    mlItemId: string,
    input: MarketplacePromotionItemRemovalInput,
  ): Promise<void>;
}
