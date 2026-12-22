export const SHOPEE_ADS_ENDPOINT_PATHS = {
  authPartner: "/api/v2/shop/auth_partner",
  getAccessToken: "/api/v2/auth/token/get",
  refreshAccessToken: "/api/v2/auth/access_token/get",
  getTotalBalance: "/api/v2/ads/get_total_balance",
  getShopToggleInfo: "/api/v2/ads/get_shop_toggle_info",
  getAdsFacilShopRate: "/api/v2/ads/get_ads_facil_shop_rate",
  getAllCpcAdsHourlyPerformance:
    "/api/v2/ads/get_all_cpc_ads_hourly_performance",
  getAllCpcAdsDailyPerformance: "/api/v2/ads/get_all_cpc_ads_daily_performance",
  getProductLevelCampaignIdList:
    "/api/v2/ads/get_product_level_campaign_id_list",
  getProductLevelCampaignSettingInfo:
    "/api/v2/ads/get_product_level_campaign_setting_info",
  getProductCampaignDailyPerformance:
    "/api/v2/ads/get_product_campaign_daily_performance",
  getProductCampaignHourlyPerformance:
    "/api/v2/ads/get_product_campaign_hourly_performance",
  getGmsCampaignPerformance: "/api/v2/ads/get_gms_campaign_performance",
  getGmsItemPerformance: "/api/v2/ads/get_gms_item_performance",
  listGmsUserDeletedItem: "/api/v2/ads/list_gms_user_deleted_item",
  checkCreateGmsProductCampaignEligibility:
    "/api/v2/ads/check_create_gms_product_campaign_eligibility",
  getRecommendedKeywordList: "/api/v2/ads/get_recommended_keyword_list",
  getRecommendedItemList: "/api/v2/ads/get_recommended_item_list",
  getCreateProductAdBudgetSuggestion:
    "/api/v2/ads/get_create_product_ad_budget_suggestion",
  getProductRecommendedRoiTarget:
    "/api/v2/ads/get_product_recommended_roi_target",
} as const;

export type ShopeeAdsEndpoint = keyof typeof SHOPEE_ADS_ENDPOINT_PATHS;

export const SHOPEE_ADS_DEFAULT_TIMEOUT_MS = 30_000;
export const SHOPEE_ADS_REFRESH_WINDOW_MS = 15 * 60 * 1000;
export const SHOPEE_ADS_REFRESH_CLAIM_TTL_MS = 2 * 60 * 1000;
