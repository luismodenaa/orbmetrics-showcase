import {
  MarketplaceAdsCampaignDailyPerformance,
  MarketplaceAdsCampaignHourlyPerformance,
  MarketplaceAdsCampaignSetting,
  MarketplaceAdsCampaignType,
  MarketplaceAdsDailyPerformance,
  MarketplaceAdsGmsCampaignPerformance,
  MarketplaceAdsGmsItemPerformance,
  MarketplaceAdsHourlyPerformance,
  MarketplaceAdsMetricValues,
} from "../base/marketplace-ads.interface";
import { ShopeeAdsApiError } from "./errors/shopee-ads-api.error";

export type ShopeeAdsRecord = Record<string, unknown>;

export function mapShopeeAdsPerformance(
  record: ShopeeAdsRecord,
): MarketplaceAdsMetricValues {
  const spend = numberValue(record.expense) ?? 0;
  const clicks = numberValue(record.clicks) ?? 0;
  return {
    spend,
    impressions: numberValue(record.impression) ?? 0,
    clicks,
    ctr: numberValue(record.ctr),
    costPerConversion: numberValue(record.cost_per_conversion ?? record.cpc),
    directGmv: numberValue(record.direct_gmv),
    broadGmv: numberValue(record.broad_gmv),
    directOrders: numberValue(record.direct_order),
    broadOrders: numberValue(record.broad_order),
    directItemsSold: numberValue(
      record.direct_item_sold ?? record.direct_order_amount,
    ),
    broadItemsSold: numberValue(
      record.broad_item_sold ?? record.broad_order_amount,
    ),
    availability: {
      spend: hasMetric(record, "expense"),
      impressions: hasMetric(record, "impression"),
      clicks: hasMetric(record, "clicks"),
      ctr: hasMetric(record, "ctr"),
      directGmv: hasMetric(record, "direct_gmv"),
      broadGmv: hasMetric(record, "broad_gmv"),
      directOrders: hasMetric(record, "direct_order"),
      broadOrders: hasMetric(record, "broad_order"),
      directItemsSold:
        hasMetric(record, "direct_item_sold") ||
        hasMetric(record, "direct_order_amount"),
      broadItemsSold:
        hasMetric(record, "broad_item_sold") ||
        hasMetric(record, "broad_order_amount"),
      costPerConversion:
        hasMetric(record, "cost_per_conversion") || hasMetric(record, "cpc"),
    },
    attribution: "DIRECT_BROAD_INCLUSIVE",
  };
}

export function mapShopeeAdsDailyPerformance(
  record: ShopeeAdsRecord,
  endpoint: string,
): MarketplaceAdsDailyPerformance {
  const dayKey = normalizeDayKey(stringValue(record.date));
  if (!dayKey) throw new ShopeeAdsApiError("MISSING_DATE", endpoint, false);
  return {
    dayKey,
    ...mapShopeeAdsPerformance(record),
  };
}

export function mapShopeeAdsHourlyPerformance(
  record: ShopeeAdsRecord,
  endpoint: string,
): MarketplaceAdsHourlyPerformance {
  const hour = numberValue(record.hour);
  if (hour === null || !Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new ShopeeAdsApiError("MISSING_HOUR", endpoint, false);
  }
  return {
    ...mapShopeeAdsDailyPerformance(record, endpoint),
    hour,
  };
}

export function mapShopeeAdsCampaignSetting(
  record: ShopeeAdsRecord,
  endpoint: string,
): MarketplaceAdsCampaignSetting {
  const campaignId = requiredId(record.campaign_id, endpoint, "campaign_id");
  const common = recordValue(record.common_info);
  const autoBidding = recordValue(record.auto_bidding_info);
  const campaignStatus = common?.campaign_status ?? record.campaign_status;
  const campaignStatusRecord = recordValue(campaignStatus);
  const commonItemIds = [
    ...arrayValue(common?.item_id_list),
    ...arrayValue(record.item_id_list),
  ];
  const autoProductItemIds = recordList(record.auto_product_ads_info).map(
    (product) => product.item_id,
  );
  return {
    campaignId,
    campaignType: mapShopeeAdsCampaignType(
      common?.ad_type ?? record.ad_type,
      common ?? record,
    ),
    name: requiredText(common?.ad_name ?? record.ad_name, endpoint, "ad_name"),
    status: normalizeShopeeAdsCampaignStatus(
      requiredText(
        campaignStatusRecord?.status ?? campaignStatus,
        endpoint,
        "campaign_status",
      ),
    ),
    strategy: stringValue(common?.bidding_method ?? record.bidding_method),
    budget: numberValue(common?.campaign_budget ?? record.campaign_budget),
    roasTarget: numberValue(autoBidding?.roas_target ?? record.roas_target),
    itemIds: [
      ...new Set(
        [...commonItemIds, ...autoProductItemIds]
          .map(stringValue)
          .filter((value): value is string => value !== null),
      ),
    ],
  };
}

export function mapShopeeAdsCampaignDailyPerformance(
  campaign: ShopeeAdsRecord,
  metric: ShopeeAdsRecord,
  endpoint: string,
): MarketplaceAdsCampaignDailyPerformance {
  return {
    campaignId: requiredId(campaign.campaign_id, endpoint, "campaign_id"),
    campaignType: mapShopeeAdsCampaignType(campaign.ad_type, campaign),
    status: normalizeNullableShopeeAdsCampaignStatus(
      campaign.campaign_status ?? campaign.status,
    ),
    name: stringValue(campaign.ad_name ?? campaign.name),
    ...mapShopeeAdsDailyPerformance(metric, endpoint),
  };
}

export function mapShopeeAdsCampaignHourlyPerformance(
  campaign: ShopeeAdsRecord,
  metric: ShopeeAdsRecord,
  endpoint: string,
): MarketplaceAdsCampaignHourlyPerformance {
  return {
    campaignId: requiredId(campaign.campaign_id, endpoint, "campaign_id"),
    campaignType: mapShopeeAdsCampaignType(campaign.ad_type, campaign),
    status: normalizeNullableShopeeAdsCampaignStatus(
      campaign.campaign_status ?? campaign.status,
    ),
    name: stringValue(campaign.ad_name ?? campaign.name),
    ...mapShopeeAdsHourlyPerformance(metric, endpoint),
  };
}

export function mapShopeeAdsGmsCampaignPerformance(
  response: ShopeeAdsRecord,
  endpoint: string,
  dayKey: string | null,
): MarketplaceAdsGmsCampaignPerformance {
  return {
    campaignId: requiredId(response.campaign_id, endpoint, "campaign_id"),
    campaignType: "SHOP_GMV_MAX",
    status: normalizeNullableShopeeAdsCampaignStatus(response.status),
    name: stringValue(response.name),
    dayKey,
    ...mapShopeeAdsPerformance(recordValue(response.report) ?? {}),
  };
}

export function mapShopeeAdsGmsItemPerformance(
  campaignId: string,
  result: ShopeeAdsRecord,
  dayKey: string,
  endpoint: string,
): MarketplaceAdsGmsItemPerformance {
  return {
    campaignId,
    campaignType: "SHOP_GMV_MAX",
    status: normalizeNullableShopeeAdsCampaignStatus(result.status),
    name: stringValue(result.name),
    dayKey,
    itemId: requiredId(result.item_id, endpoint, "item_id"),
    ...mapShopeeAdsPerformance(recordValue(result.report) ?? {}),
  };
}

export function mapShopeeAdsCampaignType(
  value: unknown,
  context: ShopeeAdsRecord = {},
): MarketplaceAdsCampaignType {
  const normalized = stringValue(value)?.toLowerCase() ?? "";
  const campaignKind =
    stringValue(
      context.campaign_type ?? context.product_selection,
    )?.toLowerCase() ?? "";
  if (
    normalized.includes("item_gmv") ||
    campaignKind.includes("item_gmv") ||
    campaignKind === "gmv_max"
  ) {
    return "ITEM_GMV_MAX";
  }
  if (normalized.includes("shop_gmv") || campaignKind.includes("shop_gmv")) {
    return "SHOP_GMV_MAX";
  }
  if (normalized === "manual") return "PRODUCT_MANUAL";
  if (normalized === "auto") return "PRODUCT_AUTO";
  return "UNKNOWN";
}

export function normalizeShopeeAdsCampaignStatus(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized === "ongoing" || normalized === "learning") return "active";
  if (normalized === "scheduled") return "paused";
  if (
    normalized === "ended" ||
    normalized === "deleted" ||
    normalized === "closed" ||
    normalized === "unavailable"
  ) {
    return "archived";
  }
  return normalized;
}

function normalizeNullableShopeeAdsCampaignStatus(
  value: unknown,
): string | null {
  const status = stringValue(value);
  return status === null ? null : normalizeShopeeAdsCampaignStatus(status);
}

export function recordValue(value: unknown): ShopeeAdsRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ShopeeAdsRecord)
    : null;
}

export function recordList(
  value: unknown,
  nestedKeys: string[] = [],
): ShopeeAdsRecord[] {
  if (Array.isArray(value)) {
    return value
      .map(recordValue)
      .filter((row): row is ShopeeAdsRecord => row !== null);
  }
  const record = recordValue(value);
  if (!record) return [];
  for (const key of nestedKeys) {
    if (Array.isArray(record[key])) return recordList(record[key]);
  }
  return [record];
}

export function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function booleanValue(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function normalizeDayKey(value: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return isValidDayKey(value) ? value : null;
  }
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
  if (!match) return null;
  const dayKey = `${match[3]}-${match[2]}-${match[1]}`;
  return isValidDayKey(dayKey) ? dayKey : null;
}

function isValidDayKey(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function requiredId(
  value: unknown,
  endpoint: string,
  field: string,
): string {
  const id = stringValue(value);
  if (!id)
    throw new ShopeeAdsApiError(
      `MISSING_${field.toUpperCase()}`,
      endpoint,
      false,
    );
  return id;
}

function requiredText(value: unknown, endpoint: string, field: string): string {
  const text = stringValue(value);
  if (!text)
    throw new ShopeeAdsApiError(
      `MISSING_${field.toUpperCase()}`,
      endpoint,
      false,
    );
  return text;
}

function hasMetric(record: ShopeeAdsRecord, key: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(record, key) &&
    numberValue(record[key]) !== null
  );
}
