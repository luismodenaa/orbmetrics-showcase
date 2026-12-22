import { Marketplace } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import type {
  AdsAttributionModel,
  AdsMetricAvailabilityStatus,
  AdsMetricKey,
  AdsResponseMeta,
} from "../interfaces/i-ads.service";

type AdsMetaRow = {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  date: Date;
  attributionModel?: string | null;
  metricAvailability?: unknown;
};

const METRIC_KEYS: AdsMetricKey[] = [
  "adSpend",
  "impressions",
  "clicks",
  "ctr",
  "cpc",
  "acos",
  "roas",
  "cvr",
  "totalAttributedRevenue",
  "directGmv",
  "broadGmv",
  "indirectAmount",
  "attributedOrders",
  "attributedItemsSold",
  "organicUnits",
  "organicRevenue",
  "sov",
  "financials",
];

const LEGACY_ML_AVAILABILITY: Record<AdsMetricKey, AdsMetricAvailabilityStatus> = {
  adSpend: "available",
  impressions: "available",
  clicks: "available",
  ctr: "available",
  cpc: "available",
  acos: "available",
  roas: "available",
  cvr: "available",
  totalAttributedRevenue: "available",
  directGmv: "available",
  broadGmv: "unavailable",
  indirectAmount: "available",
  attributedOrders: "unavailable",
  attributedItemsSold: "available",
  organicUnits: "available",
  organicRevenue: "available",
  sov: "available",
  financials: "available",
};

export function buildAdsResponseMeta(
  rows: AdsMetaRow[],
  expectedAccountIds: string[] | undefined,
): AdsResponseMeta {
  const successfulAccountIds = new Set(
    rows.map((row) => row.marketplaceAccountId),
  );
  const expectedAccounts = expectedAccountIds?.length ?? successfulAccountIds.size;
  const successfulAccounts = successfulAccountIds.size;
  const latestByAccount = new Map<string, string>();
  for (const row of rows) {
    const dayKey = formatInTimeZone(row.date, "UTC", "yyyy-MM-dd");
    const current = latestByAccount.get(row.marketplaceAccountId);
    if (!current || dayKey > current) {
      latestByAccount.set(row.marketplaceAccountId, dayKey);
    }
  }
  const dataThrough = [...latestByAccount.values()].reduce<string | null>(
    (common, dayKey) => (common === null || dayKey < common ? dayKey : common),
    null,
  );
  const metricAvailability = Object.fromEntries(
    METRIC_KEYS.map((key) => [
      key,
      mergeAvailability(
        rows.map((row) => adsAvailabilityForRow(row)[key]),
      ),
    ]),
  ) as Record<AdsMetricKey, AdsMetricAvailabilityStatus>;
  const attributionModels = new Set<AdsAttributionModel>();
  for (const row of rows) {
    attributionModels.add(attributionModelForRow(row));
  }
  const failedAccounts = Math.max(0, expectedAccounts - successfulAccounts);

  return {
    dataThrough,
    freshness: rows.length === 0
      ? "unavailable"
      : failedAccounts > 0 || Object.values(metricAvailability).includes("partial")
        ? "partial"
        : "current",
    coverage: {
      expectedAccounts,
      successfulAccounts,
      failedAccounts,
      unsupportedAccounts: 0,
    },
    metricAvailability,
    attributionModels: [...attributionModels],
  };
}

export function adsAvailabilityForRow(
  row: AdsMetaRow,
): Record<AdsMetricKey, AdsMetricAvailabilityStatus> {
  const explicit = parseAvailability(row.metricAvailability);
  if (row.marketplace === Marketplace.SHOPEE) {
    const unavailable = Object.fromEntries(
      METRIC_KEYS.map((key) => [key, "unavailable"]),
    ) as Record<AdsMetricKey, AdsMetricAvailabilityStatus>;
    return explicit ? { ...unavailable, ...explicit } : unavailable;
  }
  if (explicit) return { ...LEGACY_ML_AVAILABILITY, ...explicit };
  return LEGACY_ML_AVAILABILITY;
}

function parseAvailability(
  value: unknown,
): Partial<Record<AdsMetricKey, AdsMetricAvailabilityStatus>> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const parsed: Partial<Record<AdsMetricKey, AdsMetricAvailabilityStatus>> = {};
  for (const key of METRIC_KEYS) {
    const status = (value as Record<string, unknown>)[key];
    if (
      status === "available" ||
      status === "unavailable" ||
      status === "partial" ||
      status === "derived"
    ) {
      parsed[key] = status;
    }
  }
  const provider = value as Record<string, unknown>;
  const providerStatus = (key: string): AdsMetricAvailabilityStatus | undefined =>
    typeof provider[key] === "boolean"
      ? provider[key]
        ? "available"
        : "unavailable"
      : undefined;
  parsed.adSpend ??= providerStatus("spend");
  parsed.impressions ??= providerStatus("impressions");
  parsed.clicks ??= providerStatus("clicks");
  parsed.ctr ??= providerStatus("ctr") ??
    derivedWhen(provider.impressions === true && provider.clicks === true);
  parsed.cpc ??= derivedWhen(provider.spend === true && provider.clicks === true);
  parsed.directGmv ??= providerStatus("directGmv");
  parsed.broadGmv ??= providerStatus("broadGmv");
  parsed.totalAttributedRevenue ??= availableWhenEither(
    provider.broadGmv,
    provider.directGmv,
  );
  parsed.acos ??= derivedWhen(
    provider.spend === true &&
      (provider.broadGmv === true || provider.directGmv === true),
  );
  parsed.roas ??= parsed.acos;
  parsed.cvr ??= derivedWhen(
    provider.clicks === true &&
      (provider.broadOrders === true || provider.directOrders === true),
  );
  parsed.attributedOrders ??= availableWhenEither(
    provider.broadOrders,
    provider.directOrders,
  );
  parsed.attributedItemsSold ??= availableWhenEither(
    provider.broadItemsSold,
    provider.directItemsSold,
  );
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function derivedWhen(condition: boolean): AdsMetricAvailabilityStatus {
  return condition ? "derived" : "unavailable";
}

function availableWhenEither(
  first: unknown,
  second: unknown,
): AdsMetricAvailabilityStatus | undefined {
  if (typeof first !== "boolean" && typeof second !== "boolean") return undefined;
  return first === true || second === true ? "available" : "unavailable";
}

function mergeAvailability(
  values: AdsMetricAvailabilityStatus[],
): AdsMetricAvailabilityStatus {
  if (values.length === 0) return "unavailable";
  const unique = new Set(values);
  if (unique.size === 1) return values[0] ?? "unavailable";
  return "partial";
}

function attributionModelForRow(row: AdsMetaRow): AdsAttributionModel {
  if (
    row.attributionModel === "DIRECT_BROAD_INCLUSIVE" ||
    row.attributionModel === "SHOPEE_BROAD"
  ) {
    return "DIRECT_BROAD_INCLUSIVE";
  }
  return "DIRECT_INDIRECT_ADDITIVE";
}
