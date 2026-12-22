import type { Marketplace, Prisma } from "@prisma/client";
import type { SnapshotFilters } from "./i-snapshot.repository";
import type {
  AdsAuditMetricsSummary,
  AdsMetricsSummary,
} from "../../integrations/base/marketplace.types";

// ─── DailyAdSnapshot (account-level) ──────────────────────────────────────────

export interface UpsertDailyAdSnapshotData {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  organicUnitsAmount: number;
  sov: number;
  attributionModel?: string | null;
  sourceMetricFamily?: string | null;
  metricAvailability?:
    Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  attributedOrders?: number | null;
  attributedItemsSold?: number | null;
}

export interface DailyAdSnapshotRow {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  organicUnitsAmount: number;
  sov: number;
  attributionModel: string | null;
  sourceMetricFamily: string | null;
  metricAvailability: unknown;
  attributedOrders: number | null;
  attributedItemsSold: number | null;
}

export interface DailyAdAccountRollup {
  userId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  organicUnitsAmount: number;
  sov: number;
  source: "campaigns" | "daily";
}

// ─── DailyAdCampaignSnapshot ──────────────────────────────────────────────────

export interface UpsertDailyAdCampaignSnapshotData {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  campaignId: string;
  campaignName: string;
  status: string;
  campaignType?: string | null;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  acosTarget: number | null;
  roas: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  strategy: string | null;
  budget: number | null;
  roasTarget: number | null;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
  cvr: number;
  sov: number;
  attributionModel?: string | null;
  sourceMetricFamily?: string | null;
  metricAvailability?:
    Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  attributedOrders?: number | null;
  attributedItemsSold?: number | null;
}

export interface DailyAdCampaignSnapshotRow {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  campaignId: string;
  campaignName: string;
  status: string;
  campaignType: string | null;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  acosTarget: number | null;
  roas: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  strategy: string | null;
  budget: number | null;
  roasTarget: number | null;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
  cvr: number;
  sov: number;
  attributionModel: string | null;
  sourceMetricFamily: string | null;
  metricAvailability: unknown;
  attributedOrders: number | null;
  attributedItemsSold: number | null;
}

// ─── DailyAdItemSnapshot ──────────────────────────────────────────────────────

export interface UpsertDailyAdItemSnapshotData {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  itemId: string;
  campaignId: string;
  campaignType?: string | null;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
  attributionModel?: string | null;
  sourceMetricFamily?: string | null;
  metricAvailability?:
    Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  attributedOrders?: number | null;
  attributedItemsSold?: number | null;
}

export interface DailyAdItemSnapshotRow {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  itemId: string;
  campaignId: string;
  campaignType: string | null;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  unitsQuantity: number;
  organicUnitsQuantity: number;
  organicUnitsAmount: number;
  organicItemsQuantity: number;
  advertisingItemsQuantity: number;
  attributionModel: string | null;
  sourceMetricFamily: string | null;
  metricAvailability: unknown;
  attributedOrders: number | null;
  attributedItemsSold: number | null;
}

export type AdsSnapshotMetricsSummary = AdsAuditMetricsSummary;

// ─── Repository Interface ─────────────────────────────────────────────────────

export interface IAdsSnapshotRepository {
  // Account-level
  upsertMany(data: UpsertDailyAdSnapshotData[]): Promise<void>;
  getByUserId(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<DailyAdSnapshotRow[]>;
  getByAccountId(
    marketplaceAccountId: string,
    filters: { dateFrom: Date; dateTo: Date },
  ): Promise<DailyAdSnapshotRow[]>;
  getDailyAccountRollupsByUserId(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<DailyAdAccountRollup[]>;
  getDailyAccountRollupsByAccountId(
    marketplaceAccountId: string,
    filters: { dateFrom: Date; dateTo: Date },
  ): Promise<DailyAdAccountRollup[]>;
  getSummary(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<AdsMetricsSummary>;
  deleteOlderThan(date: Date): Promise<void>;
  stageAccountAuditPage(
    runId: string,
    data: UpsertDailyAdSnapshotData[],
    nextOffset: number | null,
  ): Promise<unknown>;
  promoteAccountAuditRun(runId: string): Promise<unknown>;

  // Campaign-level
  upsertManyCampaigns(data: UpsertDailyAdCampaignSnapshotData[]): Promise<void>;
  rebuildAccountDailyTotalFromCampaigns(input: {
    marketplaceAccountId: string;
    userId: string;
    marketplace: Marketplace;
    date: Date;
  }): Promise<void>;
  rebuildAccountDailyTotalsFromCampaigns(input: {
    marketplaceAccountId: string;
    userId: string;
    marketplace: Marketplace;
    dateFrom: Date;
    dateTo: Date;
  }): Promise<number>;
  getCampaignSummaryByAccountAndDate(
    marketplaceAccountId: string,
    date: Date,
  ): Promise<AdsSnapshotMetricsSummary>;
  getCampaignsByUserId(
    userId: string,
    filters: SnapshotFilters & { campaignId?: string },
  ): Promise<DailyAdCampaignSnapshotRow[]>;
  getLatestCampaignsByUserId(
    userId: string,
    campaignId: string,
    filters: Pick<SnapshotFilters, "accountIds" | "marketplace">,
  ): Promise<DailyAdCampaignSnapshotRow[]>;
  promoteCampaignAuditRun(
    runId: string,
    options?: { rebuildAccountDaily?: boolean },
  ): Promise<unknown>;

  // Item-level
  upsertManyItems(data: UpsertDailyAdItemSnapshotData[]): Promise<void>;
  getItemSummaryByAccountAndDate(
    marketplaceAccountId: string,
    date: Date,
  ): Promise<AdsSnapshotMetricsSummary>;
  getItemsByUserId(
    userId: string,
    filters: SnapshotFilters & { campaignId?: string },
  ): Promise<DailyAdItemSnapshotRow[]>;
}
