import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import axios from "axios";
import { createShopeeMissingOrderError } from "./shopee-order-availability";
import { MarketplaceAccountRepository } from "../../marketplace-accounts/marketplace-account.repository";
import {
  AdsItemMetricsResult,
  AccountVisitTimeWindow,
  AdvertiserInfo,
  ItemVisitTimeWindow,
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
  NormalizedItemVariation,
  NormalizedOrder,
  NormalizedSeller,
  OrdersBatchResult,
  PostPurchaseClaimsSearchPage,
  PostPurchaseClaimsSearchParams,
  NormalizedMarketplaceReturn,
  NormalizedPostPurchaseClaim,
  SyncParams,
  MarketplaceItemSearchStatus,
  MarketplaceItemsBatchResult,
  MarketplaceItemsPage,
} from "../base/marketplace.types";
import {
  classifyMarketplaceFailureFromUnknown,
} from "../marketplace-failure-classifier";
import { ShopeeOAuthService } from "./shopee-oauth.service";
import { ShopeeProxyService } from "./shopee-proxy.service";
import { ShopeeRateLimiter } from "./shopee-rate-limiter";
import { normalizeBrazilStateCode } from "../../shared/utils/brazil-state.utils";
import {
  SHOPEE_DEFAULT_API_BASE_URL,
  SHOPEE_ENDPOINT_PATHS,
  type ShopeeEndpointFamily,
} from "./shopee.constants";
import { buildShopeeShopSign } from "./shopee-signature";
import { ShopeeRateLimitError } from "./errors/shopee-rate-limit.error";
import { resolveShopeeOrderFinancials } from "./shopee-order-financials";
import {
  MarketplaceAccountActionRequiredError,
  MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS,
} from "../base/marketplace-account-action-required.error";

interface ShopeeEnvelope<T> {
  error?: string;
  message?: string;
  response?: T;
  request_id?: string;
}

interface ShopeeOrderListResponse {
  more?: boolean;
  next_cursor?: string;
  order_list?: Array<{ order_sn?: string; order_status?: string }>;
}

interface ShopeeOrderDetailResponse {
  order_list?: ShopeeOrderDetail[];
}

interface ShopeeOrderDetail {
  order_sn?: string;
  region?: string;
  currency?: string;
  cod?: boolean;
  total_amount?: number;
  order_status?: string;
  create_time?: number;
  update_time?: number;
  pay_time?: number;
  buyer_user_id?: number;
  buyer_username?: string;
  actual_shipping_fee?: number;
  estimated_shipping_fee?: number;
  shipping_carrier?: string;
  payment_method?: string;
  item_list?: ShopeeOrderItem[];
  package_list?: Array<{ package_number?: string; logistics_status?: string }>;
  invoice_data?: unknown;
  payment_info?: unknown;
  recipient_address?: {
    state?: string;
    region?: string;
  };
}

interface ShopeeOrderItem {
  item_id?: number;
  item_name?: string;
  item_sku?: string;
  model_id?: number;
  model_name?: string;
  model_sku?: string;
  model_quantity_purchased?: number;
  model_original_price?: number;
  model_discounted_price?: number;
  wholesale?: boolean;
  weight?: number;
  add_on_deal?: boolean;
  main_item?: boolean;
  image_info?: { image_url?: string };
}

interface ShopeeEscrowResponse {
  order_income?: ShopeeOrderIncome;
}

interface ShopeeOrderIncome {
  escrow_amount?: number;
  escrow_amount_after_adjustment?: number;
  order_original_price?: number;
  order_discounted_price?: number;
  order_selling_price?: number;
  cost_of_goods_sold?: number;
  seller_discount?: number;
  shopee_discount?: number;
  voucher_from_seller?: number;
  voucher_from_shopee?: number;
  commission_fee?: number;
  service_fee?: number;
  seller_transaction_fee?: number;
  order_ams_commission_fee?: number;
  campaign_fee?: number;
  final_shipping_fee?: number;
  actual_shipping_fee?: number;
  estimated_shipping_fee?: number;
  buyer_paid_shipping_fee?: number;
  shopee_shipping_rebate?: number;
  seller_shipping_discount?: number;
  shipping_fee_discount_from_3pl?: number;
  items?: Array<{
    item_id?: number;
    model_id?: number;
    quantity_purchased?: number;
    selling_price?: number;
    discounted_price?: number;
    original_price?: number;
    commission_fee?: number;
    service_fee?: number;
    seller_transaction_fee?: number;
  }>;
}

interface ShopeeItemListResponse {
  item?: Array<{ item_id?: number; item_status?: string; update_time?: number }>;
  total_count?: number;
  has_next_page?: boolean;
  next_offset?: number;
}

interface ShopeeItemBaseInfoResponse {
  item_list?: ShopeeItemBaseInfo[];
}

interface ShopeeItemBaseInfo {
  item_id?: number;
  category_id?: number;
  item_name?: string;
  description?: string;
  item_sku?: string;
  create_time?: number;
  update_time?: number;
  price_info?: Array<{ current_price?: number; original_price?: number }>;
  image?: { image_url_list?: string[] };
  item_status?: string;
  has_model?: boolean;
  stock_info_v2?: {
    summary_info?: {
      total_available_stock?: number;
      total_reserved_stock?: number;
    };
  };
}

interface ShopeeModelListResponse {
  model?: ShopeeModelInfo[];
  tier_variation?: Array<{ name?: string; option_list?: Array<{ option?: string }> }>;
}

interface ShopeeModelInfo {
  model_id?: number;
  model_sku?: string;
  model_status?: string;
  price_info?: Array<{ current_price?: number; original_price?: number }>;
  stock_info_v2?: {
    summary_info?: {
      total_available_stock?: number;
      total_reserved_stock?: number;
    };
  };
}

const ORDER_OPTIONAL_FIELDS = [
  "buyer_user_id",
  "buyer_username",
  "estimated_shipping_fee",
  "actual_shipping_fee",
  "item_list",
  "pay_time",
  "package_list",
  "shipping_carrier",
  "payment_method",
  "total_amount",
  "invoice_data",
  "payment_info",
  "recipient_address",
].join(",");

const ITEM_STATUSES = [
  "NORMAL",
  "UNLIST",
  "BANNED",
  "REVIEWING",
  "SELLER_DELETE",
  "SHOPEE_DELETE",
] as const;

@Injectable()
export class ShopeeApiService {
  constructor(
    private readonly proxy: ShopeeProxyService,
    private readonly rateLimiter: ShopeeRateLimiter,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly oauthService: ShopeeOAuthService,
  ) {}

  async getValidToken(marketplaceAccountId: string): Promise<string> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      throw new NotFoundException(`MarketplaceAccount ${marketplaceAccountId} não encontrada`);
    }
    if (!account.isActive || account.tokenStatus === "invalid") {
      throw new UnauthorizedException("Conta Shopee desconectada");
    }

    const refreshWindowMs = 15 * 60 * 1000;
    if (account.tokenExpiresAt.getTime() - Date.now() > refreshWindowMs) {
      return account.accessToken;
    }

    if (account.isRefreshing) {
      const refreshed = await this.waitForRefresh(marketplaceAccountId);
      if (refreshed) return refreshed;
    }

    const claimed = await this.accountRepository.tryClaimTokenRefresh(
      marketplaceAccountId,
      account.refreshToken,
    );
    if (!claimed) {
      const refreshed = await this.waitForRefresh(marketplaceAccountId);
      if (refreshed) return refreshed;
      throw new ServiceUnavailableException(
        "Timeout aguardando refresh do token da Shopee",
      );
    }

    try {
      const tokens = await this.oauthService.refreshAccessToken(
        account.refreshToken,
        account.id,
        account.externalId,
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
    } catch (error) {
      const isInvalid = this.isInvalidTokenError(error);
      await this.accountRepository.update(marketplaceAccountId, {
        isRefreshing: false,
        ...(isInvalid ? { isActive: false, tokenStatus: "invalid" } : {}),
      });
      throw error;
    }
  }

  async getSellerInfo(
    accessToken: string,
    marketplaceAccountId?: string,
    externalSellerId?: string,
  ): Promise<NormalizedSeller> {
    const shopId = await this.resolveShopId(marketplaceAccountId, externalSellerId);
    const response = await this.shopGet<Record<string, unknown>>(
      SHOPEE_ENDPOINT_PATHS.getShopInfo,
      accessToken,
      shopId,
      {},
      marketplaceAccountId,
      "shop",
      "get_shop_info",
    );

    return {
      externalId: shopId,
      marketplace: Marketplace.SHOPEE,
      nickname: String(response.shop_name ?? `Shopee ${shopId}`),
      reputation: response.status
        ? { level: String(response.status) }
        : undefined,
    };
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
    const marketplaceAccountId = this.requireMarketplaceAccountId(params.marketplaceAccountId);
    const shopId = params.sellerId;
    const dateFrom = params.dateFrom ?? new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const dateTo = params.dateTo ?? new Date();
    const orderSns = await this.listOrderSns(
      accessToken,
      shopId,
      marketplaceAccountId,
      dateFrom,
      dateTo,
      params.orderDateFilter === "date_last_updated" ? "update_time" : "create_time",
    );

    const rows: NormalizedOrder[] = [];
    const failures: OrdersBatchResult["failures"] = [];
    for (let i = 0; i < orderSns.length; i += 50) {
      const batch = orderSns.slice(i, i + 50);
      try {
        const details = await this.getOrderDetails(
          accessToken,
          shopId,
          marketplaceAccountId,
          batch,
        );
        for (const detail of details) {
          try {
            const escrow = await this.getEscrowDetailSafe(
              accessToken,
              shopId,
              marketplaceAccountId,
              this.requireOrderSn(detail),
            );
            rows.push(this.mapOrder(detail, escrow));
          } catch (error) {
            if (
              error instanceof ShopeeRateLimitError ||
              error instanceof MarketplaceAccountActionRequiredError
            ) {
              throw error;
            }
            const resolution = classifyMarketplaceFailureFromUnknown(
              Marketplace.SHOPEE,
              error,
            );
            const orderSn = this.requireOrderSn(detail);
            failures.push({
              externalId: orderSn,
              statusCode: resolution.statusCode ?? null,
              error: resolution.errorMessage,
              retryable: resolution.retryable,
            });
            rows.push(this.mapOrder(detail, null));
          }
        }
      } catch (error) {
        if (
          error instanceof ShopeeRateLimitError ||
          error instanceof MarketplaceAccountActionRequiredError
        ) {
          throw error;
        }
        const resolution = classifyMarketplaceFailureFromUnknown(
          Marketplace.SHOPEE,
          error,
        );
        failures.push(
          ...batch.map((orderSn) => ({
            externalId: orderSn,
            statusCode: resolution.statusCode ?? null,
            error: resolution.errorMessage,
            retryable: resolution.retryable,
          })),
        );
      }
    }

    return { rows, failures };
  }

  async getSingleOrder(
    accessToken: string,
    orderId: string,
    marketplaceAccountId?: string,
    context?: { source?: "webhook" | "manual" | "scheduler" },
  ): Promise<NormalizedOrder> {
    const accountId = this.requireMarketplaceAccountId(marketplaceAccountId);
    const shopId = await this.resolveShopId(accountId);
    const [detail] = await this.getOrderDetails(
      accessToken,
      shopId,
      accountId,
      [orderId],
    );
    if (!detail) {
      throw createShopeeMissingOrderError(orderId, context?.source);
    }
    const escrow = await this.getEscrowDetailSafe(
      accessToken,
      shopId,
      accountId,
      orderId,
    );
    return this.mapOrder(detail, escrow);
  }

  async getOrderDiscounts(
    marketplaceAccountId: string,
    orderId: string,
  ): Promise<MarketplaceOrderDiscounts | null> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return null;
    const token = await this.getValidToken(marketplaceAccountId);
    const escrow = await this.getEscrowDetailSafe(
      token,
      account.externalId,
      marketplaceAccountId,
      orderId,
    );
    return escrow ? { orderId, raw: escrow } : null;
  }

  async getItems(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<NormalizedItem[]> {
    const itemIds = await this.searchItemsScan(accessToken, externalSellerId, accountId);
    const rows: NormalizedItem[] = [];
    for (let i = 0; i < itemIds.length; i += 50) {
      const result = await this.getItemsBatch(
        accessToken,
        itemIds.slice(i, i + 50),
        accountId,
      );
      rows.push(...(Array.isArray(result) ? result : result.rows));
    }
    return rows;
  }

  async searchItemsPage(
    accessToken: string,
    externalSellerId: string,
    status: MarketplaceItemSearchStatus,
    offset: number,
    _order?: string,
    accountId?: string,
  ): Promise<{ itemIds: string[]; total: number; limit: number }> {
    if (!status) {
      return this.searchCombinedItemsPage(
        accessToken,
        externalSellerId,
        offset,
        accountId,
      );
    }

    return this.getItemListPage(
      accessToken,
      externalSellerId,
      this.toShopeeItemStatus(status),
      offset,
      accountId,
    );
  }

  private async searchCombinedItemsPage(
    accessToken: string,
    externalSellerId: string,
    offset: number,
    accountId?: string,
  ): Promise<MarketplaceItemsPage> {
    const pageSize = 100;
    const itemIds: string[] = [];
    let total = 0;
    let remainingOffset = offset;

    for (const status of ITEM_STATUSES) {
      const firstPage = await this.getItemListPage(
        accessToken,
        externalSellerId,
        status,
        0,
        accountId,
      );
      total += firstPage.total;

      if (itemIds.length >= pageSize) continue;
      if (remainingOffset >= firstPage.total) {
        remainingOffset -= firstPage.total;
        continue;
      }

      const page =
        remainingOffset === 0
          ? firstPage
          : await this.getItemListPage(
              accessToken,
              externalSellerId,
              status,
              remainingOffset,
              accountId,
            );
      itemIds.push(...page.itemIds.slice(0, pageSize - itemIds.length));
      remainingOffset = 0;
    }

    return { itemIds, total, limit: pageSize };
  }

  private async getItemListPage(
    accessToken: string,
    externalSellerId: string,
    itemStatus: string,
    offset: number,
    accountId?: string,
  ): Promise<MarketplaceItemsPage> {
    const pageSize = 100;
    const response = await this.shopGet<ShopeeItemListResponse>(
      SHOPEE_ENDPOINT_PATHS.getItemList,
      accessToken,
      externalSellerId,
      {
        item_status: itemStatus,
        offset,
        page_size: pageSize,
      },
      accountId,
      "items_list",
      "get_item_list",
    );
    return {
      itemIds: (response.item ?? [])
        .map((item) => item.item_id)
        .filter((id): id is number => typeof id === "number")
        .map(String),
      total: response.total_count ?? offset + (response.item?.length ?? 0),
      limit: pageSize,
    };
  }

  async searchItemsScan(
    accessToken: string,
    externalSellerId: string,
    accountId?: string,
  ): Promise<string[]> {
    const ids = new Set<string>();
    for (const status of ITEM_STATUSES) {
      let offset = 0;
      while (true) {
        const page = await this.getItemListPage(
          accessToken,
          externalSellerId,
          status,
          offset,
          accountId,
        );
        page.itemIds.forEach((id) => ids.add(id));
        offset += page.limit;
        if (page.itemIds.length === 0 || offset >= page.total) break;
      }
    }
    return [...ids];
  }

  async getItemsBatch(
    accessToken: string,
    itemIds: string[],
    accountId?: string,
  ): Promise<MarketplaceItemsBatchResult> {
    if (itemIds.length === 0) return { rows: [], failures: [] };
    const marketplaceAccountId = this.requireMarketplaceAccountId(accountId);
    const shopId = await this.resolveShopId(marketplaceAccountId);
    const rows: NormalizedItem[] = [];
    const failures: MarketplaceItemsBatchResult["failures"] = [];

    try {
      const response = await this.shopGet<ShopeeItemBaseInfoResponse>(
        SHOPEE_ENDPOINT_PATHS.getItemBaseInfo,
        accessToken,
        shopId,
        {
          item_id_list: itemIds.join(","),
          need_tax_info: true,
        },
        marketplaceAccountId,
        "items_detail",
        "get_item_base_info",
      );

      for (const item of response.item_list ?? []) {
        try {
          const models = item.has_model
            ? await this.getModelList(accessToken, shopId, marketplaceAccountId, item)
            : [];
          rows.push(this.mapItem(item, models));
        } catch (error) {
          if (
            error instanceof ShopeeRateLimitError ||
            error instanceof MarketplaceAccountActionRequiredError
          ) {
            throw error;
          }
          const resolution = classifyMarketplaceFailureFromUnknown(
            Marketplace.SHOPEE,
            error,
          );
          failures.push({
            externalId: String(item.item_id ?? "unknown"),
            statusCode: resolution.statusCode ?? null,
            error: resolution.errorMessage,
            retryable: resolution.retryable,
          });
        }
      }
    } catch (error) {
      if (
        error instanceof ShopeeRateLimitError ||
        error instanceof MarketplaceAccountActionRequiredError
      ) {
        throw error;
      }
      const resolution = classifyMarketplaceFailureFromUnknown(Marketplace.SHOPEE, error);
      failures.push(
        ...itemIds.map((itemId) => ({
          externalId: itemId,
          statusCode: resolution.statusCode ?? null,
          error: resolution.errorMessage,
          retryable: resolution.retryable,
        })),
      );
    }

    return { rows, failures };
  }

  async getSingleItem(
    accessToken: string,
    itemId: string,
    marketplaceAccountId?: string,
  ): Promise<NormalizedItem> {
    const result = await this.getItemsBatch(accessToken, [itemId], marketplaceAccountId);
    const rows = Array.isArray(result) ? result : result.rows;
    const item = rows[0];
    if (!item) throw new NotFoundException(`Item Shopee ${itemId} não encontrado`);
    return item;
  }

  getItemVisitsTimeWindow(
    _accessToken: string,
    _itemIds: string[],
    _params: { last: number; unit: "day"; ending?: string },
    _accountId?: string,
  ): Promise<ItemVisitTimeWindow[]> {
    return Promise.resolve([]);
  }

  getAccountVisitsTimeWindow(
    _accessToken: string,
    _externalSellerId: string,
    _params: { last: number; unit: "day"; ending?: string },
    _accountId?: string,
  ): Promise<AccountVisitTimeWindow> {
    return Promise.resolve({ results: [] });
  }

  updateItemSellerSkus(
    _marketplaceAccountId: string,
    _externalItemId: string,
    _data: MarketplaceItemSkuUpdate,
  ): Promise<void> {
    throw new NotImplementedException("Atualização de SKU Shopee não suportada no v1");
  }

  listAutomatedPricingItemIds(
    _marketplaceAccountId: string,
    _externalSellerId: string,
  ): Promise<Set<string>> {
    return Promise.resolve(new Set());
  }

  getListingPriceState(
    _marketplaceAccountId: string,
    _externalItemId: string,
  ): Promise<MarketplaceListingPriceState> {
    throw new NotImplementedException("Preço Shopee não suportado no v1");
  }

  updateItemListingPrice(
    _marketplaceAccountId: string,
    _externalItemId: string,
    _price: number,
  ): Promise<MarketplaceListingPriceUpdateResult> {
    throw new NotImplementedException("Preço Shopee não suportado no v1");
  }

  getAdvertiserId(
    _accessToken: string,
    _marketplaceAccountId?: string,
  ): Promise<AdvertiserInfo | null> {
    return Promise.resolve(null);
  }

  getAdsDailyMetrics(
    _accessToken: string,
    _advertiserId: string,
    _siteId: string,
    _params: SyncParams,
    _marketplaceAccountId?: string,
  ): Promise<NormalizedAdsMetrics[]> {
    return Promise.resolve([]);
  }

  getAdsItemMetrics(
    _accessToken: string,
    _advertiserId: string,
    _siteId: string,
    _params: SyncParams,
    _marketplaceAccountId?: string,
  ): Promise<AdsItemMetricsResult> {
    return Promise.resolve({ rows: [], failures: [] });
  }

  listUserPromotions(
    _marketplaceAccountId: string,
    _externalSellerId: string,
  ): Promise<MarketplacePromotionListResponse> {
    return Promise.resolve({ results: [], paging: { offset: 0, limit: 0, total: 0 } });
  }

  getPromotionDetails(
    _marketplaceAccountId: string,
    _promotionId: string,
    _promotionType?: string,
  ): Promise<MarketplacePromotion> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  getPromotionCandidate(
    _marketplaceAccountId: string,
    _candidateId: string,
  ): Promise<MarketplacePromotionCandidate> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  getPromotionOffer(
    _marketplaceAccountId: string,
    _offerId: string,
  ): Promise<MarketplacePromotionOffer> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  getPromotionItems(
    _marketplaceAccountId: string,
    _promotionId: string,
    _promotionType?: string,
    _options?: MarketplacePromotionItemsQuery,
  ): Promise<MarketplacePromotionItemsPage> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  createSellerCampaign(
    _marketplaceAccountId: string,
    _data: { name: string; start_date: string; finish_date: string },
  ): Promise<MarketplacePromotion> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  updateSellerCampaign(
    _marketplaceAccountId: string,
    _promotionId: string,
    _data: Partial<{ name: string; start_date: string; finish_date: string }>,
  ): Promise<MarketplacePromotion> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  deleteSellerCampaign(
    _marketplaceAccountId: string,
    _promotionId: string,
  ): Promise<void> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  addItemToPromotion(
    _marketplaceAccountId: string,
    _mlItemId: string,
    _data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  updateItemInPromotion(
    _marketplaceAccountId: string,
    _mlItemId: string,
    _data: MarketplacePromotionItemMutationPayload,
  ): Promise<{ price: number; original_price: number }> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  removeItemFromPromotion(
    _marketplaceAccountId: string,
    _mlItemId: string,
    _input: MarketplacePromotionItemRemovalInput,
  ): Promise<void> {
    throw new NotImplementedException("Promoções Shopee não suportadas no v1");
  }

  getPostPurchaseClaim(
    _marketplaceAccountId: string,
    _claimId: string,
  ): Promise<NormalizedPostPurchaseClaim> {
    throw new NotImplementedException("Pós-venda Shopee não suportado no v1");
  }

  getPostPurchaseClaimReturns(
    _marketplaceAccountId: string,
    _claimId: string,
  ): Promise<NormalizedMarketplaceReturn[]> {
    throw new NotImplementedException("Pós-venda Shopee não suportado no v1");
  }

  searchPostPurchaseClaims(
    _marketplaceAccountId: string,
    _params: PostPurchaseClaimsSearchParams,
  ): Promise<PostPurchaseClaimsSearchPage> {
    throw new NotImplementedException("Pós-venda Shopee não suportado no v1");
  }

  private async listOrderSns(
    accessToken: string,
    shopId: string,
    marketplaceAccountId: string,
    dateFrom: Date,
    dateTo: Date,
    timeRangeField: "create_time" | "update_time",
  ): Promise<string[]> {
    const result: string[] = [];
    for (const window of this.splitWindows(dateFrom, dateTo, 15)) {
      let cursor: string | undefined;
      do {
        const response = await this.shopGet<ShopeeOrderListResponse>(
          SHOPEE_ENDPOINT_PATHS.getOrderList,
          accessToken,
          shopId,
          {
            time_range_field: timeRangeField,
            time_from: this.unix(window.from),
            time_to: this.unix(window.to),
            page_size: 100,
            ...(cursor ? { cursor } : {}),
          },
          marketplaceAccountId,
          "orders_list",
          "get_order_list",
        );
        for (const order of response.order_list ?? []) {
          if (order.order_sn) result.push(order.order_sn);
        }
        cursor = response.more ? response.next_cursor : undefined;
      } while (cursor);
    }
    return [...new Set(result)];
  }

  private async getOrderDetails(
    accessToken: string,
    shopId: string,
    marketplaceAccountId: string,
    orderSns: string[],
  ): Promise<ShopeeOrderDetail[]> {
    const response = await this.shopGet<ShopeeOrderDetailResponse>(
      SHOPEE_ENDPOINT_PATHS.getOrderDetail,
      accessToken,
      shopId,
      {
        order_sn_list: orderSns.join(","),
        response_optional_fields: ORDER_OPTIONAL_FIELDS,
      },
      marketplaceAccountId,
      "orders_detail",
      "get_order_detail",
    );
    return response.order_list ?? [];
  }

  private async getEscrowDetailSafe(
    accessToken: string,
    shopId: string,
    marketplaceAccountId: string,
    orderSn: string,
  ): Promise<ShopeeOrderIncome | null> {
    const response = await this.shopGet<ShopeeEscrowResponse>(
      SHOPEE_ENDPOINT_PATHS.getEscrowDetail,
      accessToken,
      shopId,
      { order_sn: orderSn },
      marketplaceAccountId,
      "escrow",
      "get_escrow_detail",
    );
    return response.order_income ?? null;
  }

  private async getModelList(
    accessToken: string,
    shopId: string,
    marketplaceAccountId: string,
    item: ShopeeItemBaseInfo,
  ): Promise<ShopeeModelInfo[]> {
    if (!item.item_id) return [];
    const response = await this.shopGet<ShopeeModelListResponse>(
      SHOPEE_ENDPOINT_PATHS.getModelList,
      accessToken,
      shopId,
      { item_id: item.item_id },
      marketplaceAccountId,
      "items_detail",
      "get_model_list",
    );
    return response.model ?? [];
  }

  private async shopGet<T>(
    path: string,
    accessToken: string,
    shopId: string,
    params: Record<string, unknown>,
    marketplaceAccountId: string | undefined,
    endpoint: ShopeeEndpointFamily,
    requestName: string,
  ): Promise<T> {
    const accountKey = marketplaceAccountId ?? `shop:${shopId}`;
    await this.rateLimiter.throttle(accountKey, endpoint);
    const partnerId = this.partnerId();
    const timestamp = this.timestamp();
    const sign = buildShopeeShopSign({
      partnerId,
      path,
      timestamp,
      accessToken,
      shopId,
      partnerKey: this.partnerKey(),
    });
    try {
      const response = await this.proxy.get<ShopeeEnvelope<T>>(
        `${this.baseUrl()}${path}`,
        {
          params: {
            partner_id: partnerId,
            timestamp,
            access_token: accessToken,
            shop_id: shopId,
            sign,
            ...params,
          },
        },
        { requestName, marketplaceAccountId },
      );
      return this.unwrap(response.data, requestName);
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 429) {
        throw new ShopeeRateLimitError(requestName);
      }
      throw error;
    }
  }

  private unwrap<T>(body: ShopeeEnvelope<T>, requestName: string): T {
    if (body.error) {
      if (body.error === "error_rate_limit" || body.error === "error_limit") {
        throw new ShopeeRateLimitError(requestName);
      }
      if (body.error === "error_kyc_auth") {
        throw new MarketplaceAccountActionRequiredError(
          MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS.SHOPEE_SELLER_REGISTRATION_REQUIRED,
          body.error,
          body.message ?? "Cadastro do Vendedor pendente na Shopee",
        );
      }
      if (
        body.error === "error_auth" ||
        body.error === "error_api_permission" ||
        body.error === "error_partner_key_expired" ||
        body.error === "source_ip_undeclared"
      ) {
        throw new UnauthorizedException(body.message ?? body.error);
      }
      throw new BadGatewayException(body.message ?? body.error);
    }
    return (body.response ?? (body as unknown)) as T;
  }

  private mapOrder(
    detail: ShopeeOrderDetail,
    escrow: ShopeeOrderIncome | null,
  ): NormalizedOrder {
    const items = detail.item_list ?? [];
    const totalRevenue = items.reduce(
      (sum, item) =>
        sum +
        this.money(item.model_discounted_price ?? item.model_original_price) *
          this.quantity(item.model_quantity_purchased),
      0,
    );
    const totalFees = this.sumFees(escrow);
    const financials = resolveShopeeOrderFinancials({
      itemSubtotal: totalRevenue,
      orderSellingPrice: escrow?.order_selling_price,
      costOfGoodsSold: escrow?.cost_of_goods_sold,
      escrowAmount: escrow?.escrow_amount,
      escrowAmountAfterAdjustment: escrow?.escrow_amount_after_adjustment,
      buyerPaidShippingFee: escrow?.buyer_paid_shipping_fee,
      actualShippingFee: escrow?.actual_shipping_fee,
      shopeeShippingRebate: escrow?.shopee_shipping_rebate,
      shippingFeeDiscountFrom3pl: escrow?.shipping_fee_discount_from_3pl,
      finalShippingFee: escrow?.final_shipping_fee,
    });

    return {
      externalId: this.requireOrderSn(detail),
      marketplace: Marketplace.SHOPEE,
      buyerId: detail.buyer_user_id != null ? String(detail.buyer_user_id) : undefined,
      buyerNickname: detail.buyer_username,
      status: this.mapOrderStatus(detail.order_status),
      totalAmount: financials.grossProductAmount,
      taxesAmount: 0,
      shippingCost: financials.netSellerShippingCost,
      shippingId: detail.package_list?.[0]?.package_number ?? null,
      destinationStateCode: normalizeBrazilStateCode(
        detail.recipient_address?.state,
        detail.recipient_address?.region,
      ),
      currencyId: detail.currency ?? "BRL",
      orderItems: items.map((item) =>
        this.mapOrderItem(item, detail.currency ?? "BRL", totalRevenue, totalFees),
      ),
      financialDetails: escrow ? { order_income: escrow } : undefined,
      financialSyncedAt: escrow ? new Date() : null,
      marketplaceFeeAmount: totalFees,
      sellerDiscountAmount: this.money(
        (escrow?.seller_discount ?? 0) + (escrow?.voucher_from_seller ?? 0),
      ),
      marketplaceDiscountAmount: this.money(
        (escrow?.shopee_discount ?? 0) + (escrow?.voucher_from_shopee ?? 0),
      ),
      escrowAmount: financials.payoutAmount,
      dateCreated: this.dateFromUnix(detail.create_time) ?? new Date(),
      dateClosed: this.dateFromUnix(detail.pay_time),
      dateLastUpdated:
        this.dateFromUnix(detail.update_time) ??
        this.dateFromUnix(detail.create_time) ??
        new Date(),
    };
  }

  private mapOrderItem(
    item: ShopeeOrderItem,
    currencyId: string,
    totalRevenue: number,
    totalFees: number,
  ) {
    const quantity = this.quantity(item.model_quantity_purchased);
    const unitPrice = this.money(item.model_discounted_price ?? item.model_original_price);
    const fullUnitPrice = this.money(item.model_original_price ?? unitPrice);
    const lineRevenue = unitPrice * quantity;
    const allocatedFee =
      totalRevenue > 0 && quantity > 0
        ? this.round((totalFees * (lineRevenue / totalRevenue)) / quantity)
        : 0;
    return {
      itemId: String(item.item_id ?? ""),
      title: item.item_name ?? item.model_name ?? "Produto Shopee",
      quantity,
      unitPrice,
      fullUnitPrice,
      variationId:
        item.model_id != null && item.model_id !== 0 ? String(item.model_id) : null,
      sellerSku: item.model_sku ?? item.item_sku ?? null,
      currencyId,
      saleFee: allocatedFee,
      discountAmount: this.round(Math.max(fullUnitPrice - unitPrice, 0) * quantity),
      thumbnail: item.image_info?.image_url ?? null,
      marketplace: Marketplace.SHOPEE,
      raw: item,
    };
  }

  private mapItem(
    item: ShopeeItemBaseInfo,
    models: ShopeeModelInfo[],
  ): NormalizedItem {
    const price = this.resolveItemPrice(item.price_info);
    return {
      externalId: String(item.item_id ?? ""),
      marketplace: Marketplace.SHOPEE,
      title: item.item_name ?? "Produto Shopee",
      price,
      currencyId: "BRL",
      status: this.mapItemStatus(item.item_status),
      thumbnail: item.image?.image_url_list?.[0],
      categoryId: item.category_id != null ? String(item.category_id) : undefined,
      permalink: undefined,
      availableQty:
        item.stock_info_v2?.summary_info?.total_available_stock ??
        models.reduce(
          (sum, model) =>
            sum + (model.stock_info_v2?.summary_info?.total_available_stock ?? 0),
          0,
        ),
      soldQty: 0,
      visits: 0,
      sku: this.resolveParentSku(item, models),
      variations: models.map((model) => this.mapModel(item, model)),
    };
  }

  /**
   * Na Shopee o SKU do vendedor quase sempre vive em model_sku (variação).
   * item_sku do pai costuma vir vazio; se houver um único model, promocionamos.
   */
  private resolveParentSku(
    item: ShopeeItemBaseInfo,
    models: ShopeeModelInfo[],
  ): string | null {
    const parentSku = item.item_sku?.trim() || null;
    if (parentSku) return parentSku;

    const modelSkus = models
      .map((model) => model.model_sku?.trim())
      .filter((sku): sku is string => Boolean(sku));

    if (modelSkus.length === 1) return modelSkus[0]!;
    return null;
  }

  private mapModel(
    item: ShopeeItemBaseInfo,
    model: ShopeeModelInfo,
  ): NormalizedItemVariation {
    return {
      externalVariationId: String(model.model_id ?? ""),
      sku: model.model_sku ?? null,
      sellerCustomField: model.model_sku ?? null,
      attributeCombinations: [],
      availableQty: model.stock_info_v2?.summary_info?.total_available_stock ?? 0,
      soldQty: 0,
      price: this.resolveItemPrice(model.price_info),
      pictureIds: [],
      inventoryId: null,
      userProductId: item.item_id != null ? String(item.item_id) : null,
    };
  }

  private sumFees(escrow: ShopeeOrderIncome | null): number {
    if (!escrow) return 0;
    return this.money(
      (escrow.commission_fee ?? 0) +
        (escrow.service_fee ?? 0) +
        (escrow.seller_transaction_fee ?? 0) +
        (escrow.order_ams_commission_fee ?? 0) +
        (escrow.campaign_fee ?? 0),
    );
  }

  private resolveItemPrice(
    priceInfo: Array<{ current_price?: number; original_price?: number }> | undefined,
  ): number {
    const first = priceInfo?.[0];
    return this.money(first?.current_price ?? first?.original_price ?? 0);
  }

  private mapOrderStatus(status: string | undefined): string {
    switch (status) {
      case "UNPAID":
        return "payment_required";
      case "READY_TO_SHIP":
      case "PROCESSED":
      case "SHIPPED":
      case "TO_CONFIRM_RECEIVE":
        return "paid";
      case "COMPLETED":
        return "delivered";
      case "IN_CANCEL":
        return "pending_cancel";
      case "CANCELLED":
        return "cancelled";
      default:
        return status ? status.toLowerCase() : "in_process";
    }
  }

  private mapItemStatus(status: string | undefined): string {
    switch (status) {
      case "NORMAL":
        return "active";
      case "SELLER_DELETE":
      case "SHOPEE_DELETE":
        return "closed";
      default:
        return "paused";
    }
  }

  private toShopeeItemStatus(status: MarketplaceItemSearchStatus): string {
    switch (status) {
      case "paused":
      case "unlist":
        return "UNLIST";
      case "closed":
        return "SELLER_DELETE";
      case "banned":
        return "BANNED";
      case "reviewing":
        return "REVIEWING";
      default:
        return "NORMAL";
    }
  }

  private splitWindows(from: Date, to: Date, maxDays: number) {
    const windows: Array<{ from: Date; to: Date }> = [];
    let cursor = new Date(from);
    while (cursor < to) {
      const end = new Date(cursor.getTime() + maxDays * 24 * 60 * 60 * 1000 - 1000);
      windows.push({ from: new Date(cursor), to: end < to ? end : to });
      cursor = new Date(end.getTime() + 1000);
    }
    return windows;
  }

  private async resolveShopId(
    marketplaceAccountId?: string,
    externalSellerId?: string,
  ): Promise<string> {
    if (externalSellerId) return externalSellerId;
    const accountId = this.requireMarketplaceAccountId(marketplaceAccountId);
    const account = await this.accountRepository.findById(accountId);
    if (!account) throw new NotFoundException(`MarketplaceAccount ${accountId} não encontrada`);
    return account.externalId;
  }

  private requireMarketplaceAccountId(value?: string): string {
    if (!value) throw new BadGatewayException("marketplaceAccountId Shopee ausente");
    return value;
  }

  private requireOrderSn(detail: ShopeeOrderDetail): string {
    if (!detail.order_sn) throw new BadGatewayException("Pedido Shopee sem order_sn");
    return detail.order_sn;
  }

  private isInvalidTokenError(error: unknown): boolean {
    if (error instanceof UnauthorizedException) return true;
    if (!axios.isAxiosError(error)) return false;
    const body = error.response?.data as Record<string, unknown> | undefined;
    return (
      error.response?.status === 401 ||
      error.response?.status === 403 ||
      body?.error === "error_auth" ||
      body?.error === "error_api_permission"
    );
  }

  private async waitForRefresh(marketplaceAccountId: string): Promise<string | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      const account = await this.accountRepository.findById(marketplaceAccountId);
      if (
        account &&
        !account.isRefreshing &&
        account.tokenExpiresAt.getTime() > Date.now() + 60_000
      ) {
        return account.accessToken;
      }
    }
    return null;
  }

  private dateFromUnix(value?: number): Date | null {
    return typeof value === "number" && value > 0 ? new Date(value * 1000) : null;
  }

  private unix(value: Date): number {
    return Math.floor(value.getTime() / 1000);
  }

  private quantity(value?: number): number {
    return typeof value === "number" && value > 0 ? value : 1;
  }

  private money(value: number | undefined): number {
    return this.round(typeof value === "number" && Number.isFinite(value) ? value : 0);
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private timestamp(): number {
    return Math.floor(Date.now() / 1000);
  }

  private partnerId(): string {
    const value = process.env.SHOPEE_PARTNER_ID?.trim();
    if (!value) throw new BadGatewayException("SHOPEE_PARTNER_ID não configurado");
    return value;
  }

  private partnerKey(): string {
    const value = process.env.SHOPEE_PARTNER_KEY?.trim();
    if (!value) throw new BadGatewayException("SHOPEE_PARTNER_KEY não configurado");
    return value;
  }

  private baseUrl(): string {
    return (
      process.env.SHOPEE_API_BASE_URL?.trim() ?? SHOPEE_DEFAULT_API_BASE_URL
    ).replace(/\/+$/, "");
  }
}
