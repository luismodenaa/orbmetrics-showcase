export const SHOPEE_DEFAULT_API_BASE_URL =
  "https://openplatform.shopee.com.br";

export const SHOPEE_ENDPOINT_PATHS = {
  authPartner: "/api/v2/shop/auth_partner",
  getAccessToken: "/api/v2/auth/token/get",
  refreshAccessToken: "/api/v2/auth/access_token/get",
  getShopInfo: "/api/v2/shop/get_shop_info",
  getOrderList: "/api/v2/order/get_order_list",
  getOrderDetail: "/api/v2/order/get_order_detail",
  getEscrowDetail: "/api/v2/payment/get_escrow_detail",
  getItemList: "/api/v2/product/get_item_list",
  getItemBaseInfo: "/api/v2/product/get_item_base_info",
  getModelList: "/api/v2/product/get_model_list",
  getShopeeIpRanges: "/api/v2/public/get_shopee_ip_ranges",
} as const;

export type ShopeeEndpointFamily =
  | "auth"
  | "shop"
  | "orders_list"
  | "orders_detail"
  | "escrow"
  | "items_list"
  | "items_detail";
