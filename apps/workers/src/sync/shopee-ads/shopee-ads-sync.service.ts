import { Injectable, Logger } from "@nestjs/common";
import { AdsAuditRunKind, Marketplace } from "@prisma/client";
import {
  AdsSnapshotRepository,
  CacheService,
  IntegrationsService,
  MarketplaceAccountRepository,
  MarketplaceAdsCampaignDailyPerformance,
  MarketplaceAdsCampaignSetting,
  MarketplaceAdsConnectionRepository,
  MarketplaceAdsDailyPerformance,
  MarketplaceAdsGmsCampaignPerformance,
  MarketplaceAdsGmsItemPerformance,
  MarketplaceAdsMetricValues,
  MarketplaceRateLimitError,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
  adsLiveCostSourceDateKey,
  UpsertDailyAdCampaignSnapshotData,
  UpsertDailyAdItemSnapshotData,
  UpsertDailyAdSnapshotData,
} from "@orbmetrics/core";
import { fromZonedTime } from "date-fns-tz";
import { SHOPEE_ADS_QUEUE_OPTIONS } from "./shopee-ads.config";
import {
  parseShopeeAdsDayKey,
  validateShopeeAdsBackfillRange,
} from "./shopee-ads-date.helpers";
import {
  SHOPEE_ADS_QUEUES,
  SHOPEE_ADS_STAGES,
  ShopeeAdsJobData,
  ShopeeAdsQueueName,
  ShopeeAdsRunIds,
  ShopeeAdsStageResult,
} from "./shopee-ads.types";

type ShopeeAdsConnection = NonNullable<
  Awaited<
    ReturnType<
      MarketplaceAdsConnectionRepository["findActiveByMarketplaceAccountId"]
    >
  >
>;

type ShopeeAdsIntegration = NonNullable<
  ReturnType<IntegrationsService["resolve"]>["ads"]
>;

interface EligibleShopeeAdsAccount {
  account: NonNullable<
    Awaited<ReturnType<MarketplaceAccountRepository["findById"]>>
  >;
  connection: ShopeeAdsConnection;
  ads: ShopeeAdsIntegration;
}

interface CampaignMetricRow {
  performance: MarketplaceAdsCampaignDailyPerformance;
  gms?: MarketplaceAdsGmsCampaignPerformance;
  setting?: MarketplaceAdsCampaignSetting;
  settingsOnly?: boolean;
}

type ShopeeAdsMetricAvailabilityStatus =
  "available" | "unavailable" | "partial" | "derived";

type ShopeeAdsSnapshotMetricKey =
  | "adSpend"
  | "impressions"
  | "clicks"
  | "ctr"
  | "cpc"
  | "acos"
  | "roas"
  | "cvr"
  | "totalAttributedRevenue"
  | "directGmv"
  | "broadGmv"
  | "indirectAmount"
  | "attributedOrders"
  | "attributedItemsSold"
  | "organicUnits"
  | "organicRevenue"
  | "sov"
  | "financials";

interface ShopeeAdsLiveCostPoint {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  amount: number;
  currency: "BRL";
  capturedAt: string;
  sourceDate: string;
  sourceMetricFamily: "shopee.account.hourly";
  coverage: "partial";
}

type ObservedStageResult = ShopeeAdsStageResult & {
  liveCostOutcome?: "skipped_ineligible" | "cache_written";
  liveCostCapturedAt?: string;
};

@Injectable()
export class ShopeeAdsSyncService {
  private readonly logger = new Logger(ShopeeAdsSyncService.name);

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly adsConnectionRepository: MarketplaceAdsConnectionRepository,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly cacheService: CacheService,
  ) {}

  async execute(
    queueName: ShopeeAdsQueueName,
    data: ShopeeAdsJobData,
  ): Promise<ObservedStageResult> {
    if (queueName === SHOPEE_ADS_QUEUES.BACKFILL) {
      validateShopeeAdsBackfillRange(data);
    }

    const eligible = await this.loadEligibleAccount(data.marketplaceAccountId);
    if (!eligible) return data.stage === SHOPEE_ADS_STAGES.LIVE_COST
      ? { rows: 0, liveCostOutcome: "skipped_ineligible" }
      : { rows: 0 };

    let result: ObservedStageResult;
    switch (data.stage) {
      case SHOPEE_ADS_STAGES.ACCOUNT:
        result = await this.syncAccount(queueName, data, eligible);
        break;
      case SHOPEE_ADS_STAGES.CAMPAIGNS:
        result = await this.syncCampaigns(queueName, data, eligible);
        break;
      case SHOPEE_ADS_STAGES.ITEMS:
        result = await this.syncItems(queueName, data, eligible);
        break;
      case SHOPEE_ADS_STAGES.LIVE_COST:
        result = await this.refreshLiveCost(data, eligible);
        break;
    }
    if (
      !result.nextStage &&
      queueName !== SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH
    ) {
      await this.adsConnectionRepository.update(eligible.account.id, {
        lastSyncAt: new Date(),
        lastErrorCode: null,
      });
    }
    return result;
  }

  async discardIncompleteRuns(data: ShopeeAdsJobData): Promise<void> {
    try {
      await this.adsSnapshotRepository.markIncompleteAuditRunsFailed({
        marketplaceAccountId: data.marketplaceAccountId,
        dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
        dateTo: parseShopeeAdsDayKey(data.dateToKey),
      });
    } catch (error) {
      this.logger.warn(
        `Shopee Ads staging scope cleanup failed account=${data.marketplaceAccountId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const runIds = new Set(
      [
        data.runId,
        data.runIds?.account,
        data.runIds?.campaigns,
        data.runIds?.items,
      ].filter((id): id is string => Boolean(id)),
    );
    await Promise.all(
      [...runIds].map(async (runId) => {
        try {
          await this.adsSnapshotRepository.markAuditRunFailed(runId);
        } catch (error) {
          this.logger.warn(
            `Shopee Ads staging cleanup failed run=${runId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }),
    );
  }

  async recordTerminalFailure(
    data: ShopeeAdsJobData,
    error: unknown,
  ): Promise<void> {
    await this.discardIncompleteRuns(data);
    await this.recordRetryingFailure(data, error);
  }

  async recordRetryingFailure(
    data: ShopeeAdsJobData,
    error: unknown,
  ): Promise<void> {
    const errorCode =
      error instanceof ShopeeAdsApiError ||
      error instanceof ShopeeAdsAuthenticationError
        ? error.code
        : error instanceof MarketplaceRateLimitError
          ? "RATE_LIMIT"
          : "SHOPEE_ADS_SYNC_FAILED";
    try {
      await this.adsConnectionRepository.update(data.marketplaceAccountId, {
        lastErrorCode: errorCode,
      });
    } catch (persistenceError) {
      this.logger.warn(
        `Shopee Ads failure state persistence failed account=${data.marketplaceAccountId}: ${
          persistenceError instanceof Error
            ? persistenceError.message
            : String(persistenceError)
        }`,
      );
    }
  }

  private async syncAccount(
    queueName: ShopeeAdsQueueName,
    data: ShopeeAdsJobData,
    eligible: EligibleShopeeAdsAccount,
  ): Promise<ShopeeAdsStageResult> {
    const rows = await eligible.ads.getAccountDailyPerformance(
      eligible.account.id,
      { dateFrom: data.dateFromKey, dateTo: data.dateToKey },
    );
    const snapshotRows = rows.map((row) =>
      this.toAccountSnapshot(eligible.account, row),
    );

    if (this.usesAtomicPromotion(queueName)) {
      const run = await this.adsSnapshotRepository.getOrCreateAuditRun({
        id: data.runIds?.account ?? data.runId,
        marketplaceAccountId: eligible.account.id,
        kind: AdsAuditRunKind.ACCOUNT,
        dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
        dateTo: parseShopeeAdsDayKey(data.dateToKey),
      });
      await this.adsSnapshotRepository.stageAccountAuditPage(
        run.id,
        snapshotRows,
        null,
      );
      const result = this.advanceOrPromote(snapshotRows.length, {
        ...data.runIds,
        account: run.id,
      });
      if (!result.nextStage) {
        await this.promoteCompletedRun(data, result.runIds);
      }
      return result;
    } else {
      await this.adsSnapshotRepository.upsertMany(snapshotRows);
    }

    return {
      rows: snapshotRows.length,
      nextStage: SHOPEE_ADS_STAGES.CAMPAIGNS,
      nextCursor: 0,
    };
  }

  private async syncCampaigns(
    queueName: ShopeeAdsQueueName,
    data: ShopeeAdsJobData,
    eligible: EligibleShopeeAdsAccount,
  ): Promise<ShopeeAdsStageResult> {
    const offset = data.cursor ?? 0;
    const campaignPage = await eligible.ads.listCampaignIds(
      eligible.account.id,
      {
        adType: "all",
        offset,
        limit: SHOPEE_ADS_QUEUE_OPTIONS.pageLimit,
      },
    );
    const settings =
      campaignPage.campaignIds.length > 0
        ? await eligible.ads.getCampaignSettings(eligible.account.id, {
            campaignIds: campaignPage.campaignIds,
          })
        : [];
    const performance =
      campaignPage.campaignIds.length > 0
        ? await eligible.ads.getCampaignDailyPerformance(eligible.account.id, {
            campaignIds: campaignPage.campaignIds,
            dateFrom: data.dateFromKey,
            dateTo: data.dateToKey,
          })
        : [];
    const gmsRows = await this.loadGmsCampaignRows(eligible, data);
    // GMS can contain campaigns which are absent from the CPC listing. Include
    // the complete GMS family once, on the first page, so those rows are not
    // discarded and later CPC pages cannot duplicate standalone GMS rows.
    const currentCampaignIds = new Set(campaignPage.campaignIds);
    const scopedGmsRows =
      offset === 0
        ? gmsRows
        : gmsRows.filter((row) => currentCampaignIds.has(row.campaignId));
    const merged = this.mergeCampaignRows(
      performance,
      scopedGmsRows,
      settings,
      data.dateToKey,
    );
    const snapshotRows = merged.map((row) =>
      this.toCampaignSnapshot(eligible.account, row),
    );
    const linkedItemRows = [
      ...merged.flatMap((row) => {
        const itemIds = [...new Set(row.setting?.itemIds ?? [])];
        return itemIds.length === 1
          ? [
              this.toSingleItemCampaignSnapshot(
                eligible.account,
                row,
                itemIds[0]!,
              ),
            ]
          : [];
      }),
      ...settings.flatMap((setting) => {
        const itemIds = [...new Set(setting.itemIds ?? [])];
        return itemIds.length === 1
          ? []
          : itemIds.map((itemId) =>
              this.toLinkedItemSnapshot(
                eligible.account,
                setting,
                itemId,
                data.dateToKey,
              ),
            );
      }),
    ];
    const nextOffset = campaignPage.hasNextPage
      ? campaignPage.nextOffset
      : null;

    let runId: string | undefined;
    let linkedItemRunId = data.runIds?.items;
    if (this.usesAtomicPromotion(queueName)) {
      const run = await this.adsSnapshotRepository.getOrCreateAuditRun({
        id: data.runIds?.campaigns ?? data.runId,
        marketplaceAccountId: eligible.account.id,
        kind: AdsAuditRunKind.CAMPAIGN,
        dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
        dateTo: parseShopeeAdsDayKey(data.dateToKey),
      });
      runId = run.id;
      await this.adsSnapshotRepository.stageCampaignAuditPage(
        run.id,
        snapshotRows,
        nextOffset,
      );
      if (linkedItemRows.length > 0) {
        const itemRun = await this.adsSnapshotRepository.getOrCreateAuditRun({
          id: linkedItemRunId,
          marketplaceAccountId: eligible.account.id,
          kind: AdsAuditRunKind.ITEM,
          dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
          dateTo: parseShopeeAdsDayKey(data.dateToKey),
        });
        linkedItemRunId = itemRun.id;
        // O run permanece FETCHING até terminar a paginação de campanhas e,
        // quando disponível, a paginação real de itens GMV Max.
        await this.adsSnapshotRepository.stageItemAuditPage(
          itemRun.id,
          linkedItemRows,
          0,
        );
      }
    } else {
      await this.adsSnapshotRepository.upsertManyCampaigns(snapshotRows);
      if (linkedItemRows.length > 0) {
        await this.adsSnapshotRepository.upsertManyItems(linkedItemRows);
      }
    }

    const currentRunIds = {
      ...data.runIds,
      ...(runId ? { campaigns: runId } : {}),
      ...(linkedItemRunId ? { items: linkedItemRunId } : {}),
    };

    if (nextOffset !== null) {
      return {
        rows: snapshotRows.length,
        nextStage: SHOPEE_ADS_STAGES.CAMPAIGNS,
        nextCursor: nextOffset,
        runId,
        runIds: currentRunIds,
      };
    }
    return {
      rows: snapshotRows.length,
      nextStage: SHOPEE_ADS_STAGES.ITEMS,
      nextCursor: 0,
      runIds: currentRunIds,
    };
  }

  private async syncItems(
    queueName: ShopeeAdsQueueName,
    data: ShopeeAdsJobData,
    eligible: EligibleShopeeAdsAccount,
  ): Promise<ShopeeAdsStageResult> {
    const sourceDateKey = data.sourceDateKey ?? data.dateFromKey;
    const page = await eligible.ads.getGmsItemPerformance(eligible.account.id, {
      dateFrom: sourceDateKey,
      dateTo: sourceDateKey,
      offset: data.cursor ?? 0,
      limit: SHOPEE_ADS_QUEUE_OPTIONS.pageLimit,
    });
    const snapshotRows = page.rows.map((row) =>
      this.toItemSnapshot(eligible.account, row),
    );
    let runId: string | undefined;

    if (this.usesAtomicPromotion(queueName)) {
      const run = await this.adsSnapshotRepository.getOrCreateAuditRun({
        id: data.runIds?.items ?? data.runId,
        marketplaceAccountId: eligible.account.id,
        kind: AdsAuditRunKind.ITEM,
        dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
        dateTo: parseShopeeAdsDayKey(data.dateToKey),
      });
      runId = run.id;
      await this.adsSnapshotRepository.stageItemAuditPage(
        run.id,
        snapshotRows,
        page.hasNextPage ? page.nextOffset : null,
      );
    } else {
      await this.adsSnapshotRepository.upsertManyItems(snapshotRows);
    }

    return page.hasNextPage && page.nextOffset !== null
      ? {
          rows: snapshotRows.length,
          nextStage: SHOPEE_ADS_STAGES.ITEMS,
          nextCursor: page.nextOffset,
          sourceDateKey,
          runId,
          runIds: { ...data.runIds, items: runId },
        }
      : await this.advanceItemDayOrFinish(
          data,
          sourceDateKey,
          snapshotRows.length,
          { ...data.runIds, ...(runId ? { items: runId } : {}) },
        );
  }

  private async refreshLiveCost(
    data: ShopeeAdsJobData,
    eligible: EligibleShopeeAdsAccount,
  ): Promise<ObservedStageResult> {
    const hourly = await eligible.ads.getAccountHourlyPerformance(
      eligible.account.id,
      { performanceDate: data.dateFromKey },
    );
    let cumulativeSpend = 0;
    const points = [...hourly]
      .sort((left, right) => left.hour - right.hour)
      .map((row) => {
        cumulativeSpend += row.spend;
        return {
          hourKey: `${row.dayKey}T${String(row.hour).padStart(2, "0")}:00`,
          cumulativeSpend,
        };
      });
    const capturedAt = new Date().toISOString();
    const history: ShopeeAdsLiveCostPoint[] = points.map((point) => ({
      marketplaceAccountId: eligible.account.id,
      marketplace: Marketplace.SHOPEE,
      amount: point.cumulativeSpend,
      currency: "BRL",
      capturedAt: fromZonedTime(
        `${point.hourKey}:00`,
        "America/Sao_Paulo",
      ).toISOString(),
      sourceDate: data.dateFromKey,
      sourceMetricFamily: "shopee.account.hourly",
      coverage: "partial",
    }));
    const current: ShopeeAdsLiveCostPoint = {
      marketplaceAccountId: eligible.account.id,
      marketplace: Marketplace.SHOPEE,
      amount: cumulativeSpend,
      currency: "BRL",
      capturedAt,
      sourceDate: data.dateFromKey,
      sourceMetricFamily: "shopee.account.hourly",
      coverage: "partial",
    };
    await Promise.all([
      this.cacheService.set(
        adsLiveCostSourceDateKey(eligible.account.id),
        data.dateFromKey,
        SHOPEE_ADS_QUEUE_OPTIONS.liveCostTtlSeconds,
      ),
      this.cacheService.set(
        adsLiveCostCurrentKey(eligible.account.id, data.dateFromKey),
        current,
        SHOPEE_ADS_QUEUE_OPTIONS.liveCostTtlSeconds,
      ),
      this.cacheService.set(
        adsLiveCostHistoryKey(eligible.account.id, data.dateFromKey),
        history,
        SHOPEE_ADS_QUEUE_OPTIONS.liveCostTtlSeconds,
      ),
    ]);
    return {
      rows: hourly.length,
      liveCostOutcome: "cache_written",
      liveCostCapturedAt: capturedAt,
    };
  }

  private async loadEligibleAccount(
    marketplaceAccountId: string,
  ): Promise<EligibleShopeeAdsAccount | null> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (
      !account ||
      account.marketplace !== Marketplace.SHOPEE ||
      !account.isActive ||
      account.actionRequiredReason ||
      account.billingSuspendedAt
    ) {
      return null;
    }
    const connection =
      await this.adsConnectionRepository.findActiveByMarketplaceAccountId(
        marketplaceAccountId,
      );
    if (!connection?.isActive || connection.tokenStatus !== "healthy") {
      return null;
    }
    const ads = this.integrationsService.resolve(account.marketplace).ads;
    return ads ? { account, connection, ads } : null;
  }

  private advanceOrPromote(
    rows: number,
    runIds: ShopeeAdsRunIds,
  ): ShopeeAdsStageResult {
    return {
      rows,
      nextStage: SHOPEE_ADS_STAGES.CAMPAIGNS,
      nextCursor: 0,
      runIds,
    };
  }

  private async finishItems(
    data: ShopeeAdsJobData,
    rows: number,
    runIds: ShopeeAdsRunIds,
  ): Promise<ShopeeAdsStageResult> {
    await this.promoteCompletedRun(data, runIds);
    return { rows, runIds };
  }

  private async advanceItemDayOrFinish(
    data: ShopeeAdsJobData,
    sourceDateKey: string,
    rows: number,
    runIds: ShopeeAdsRunIds,
  ): Promise<ShopeeAdsStageResult> {
    if (sourceDateKey < data.dateToKey) {
      const nextDate = new Date(parseShopeeAdsDayKey(sourceDateKey));
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      return {
        rows,
        nextStage: SHOPEE_ADS_STAGES.ITEMS,
        nextCursor: 0,
        sourceDateKey: nextDate.toISOString().slice(0, 10),
        runIds,
      };
    }
    return this.finishItems(data, rows, runIds);
  }

  private async promoteCompletedRun(
    data: ShopeeAdsJobData,
    runIds: ShopeeAdsRunIds | undefined,
  ): Promise<void> {
    if (!runIds || Object.keys(runIds).length === 0) return;
    await this.adsSnapshotRepository.promoteShopeeAdsAuditBundle({
      marketplaceAccountId: data.marketplaceAccountId,
      dateFrom: parseShopeeAdsDayKey(data.dateFromKey),
      dateTo: parseShopeeAdsDayKey(data.dateToKey),
      runIds,
    });
  }

  private usesAtomicPromotion(queueName: ShopeeAdsQueueName): boolean {
    return (
      queueName === SHOPEE_ADS_QUEUES.RECONCILE ||
      queueName === SHOPEE_ADS_QUEUES.AUDIT ||
      queueName === SHOPEE_ADS_QUEUES.BACKFILL
    );
  }

  private mergeCampaignRows(
    performanceRows: MarketplaceAdsCampaignDailyPerformance[],
    gmsRows: MarketplaceAdsGmsCampaignPerformance[],
    settings: MarketplaceAdsCampaignSetting[],
    fallbackDayKey: string,
  ): CampaignMetricRow[] {
    const settingsById = new Map(settings.map((row) => [row.campaignId, row]));
    const performanceByKey = new Map(
      performanceRows.map((row) => [this.campaignMetricKey(row), row]),
    );
    const gmsByKey = new Map(
      gmsRows.map((row) => [this.campaignMetricKey(row), row]),
    );
    const campaignsWithMetrics = new Set(
      [...performanceRows, ...gmsRows].map((row) => row.campaignId),
    );
    const settingsOnlyKeys = new Set<string>();
    for (const setting of settings) {
      if (campaignsWithMetrics.has(setting.campaignId)) continue;
      const key = `${setting.campaignId}:${fallbackDayKey}`;
      settingsOnlyKeys.add(key);
      performanceByKey.set(key, {
        ...this.unavailableMetricValues(),
        campaignId: setting.campaignId,
        campaignType: setting.campaignType,
        status: setting.status,
        name: setting.name,
        dayKey: fallbackDayKey,
      });
    }
    const keys = new Set([...performanceByKey.keys(), ...gmsByKey.keys()]);
    return [...keys].map((key) => {
      const gms = gmsByKey.get(key);
      const performance = performanceByKey.get(key) ?? gms;
      if (!performance) {
        throw new Error(
          `Shopee Ads campaign metric ${key} has no performance row`,
        );
      }
      return {
        performance,
        gms,
        setting: settingsById.get(performance.campaignId),
        settingsOnly: settingsOnlyKeys.has(key),
      };
    });
  }

  private toAccountSnapshot(
    account: EligibleShopeeAdsAccount["account"],
    row: MarketplaceAdsDailyPerformance,
  ): UpsertDailyAdSnapshotData {
    const metrics = this.metricProjection(row);
    return {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      date: parseShopeeAdsDayKey(row.dayKey),
      ...metrics,
      organicUnitsAmount: 0,
      sov: 0,
      attributionModel: "DIRECT_BROAD_INCLUSIVE",
      sourceMetricFamily: "shopee.account.daily",
      metricAvailability: this.toSnapshotAvailability(row),
      attributedOrders: row.broadOrders ?? row.directOrders,
      attributedItemsSold: row.broadItemsSold ?? row.directItemsSold,
    };
  }

  private toCampaignSnapshot(
    account: EligibleShopeeAdsAccount["account"],
    row: CampaignMetricRow,
  ): UpsertDailyAdCampaignSnapshotData {
    const source = this.combineMetrics(row.performance, row.gms);
    const metrics = this.metricProjection(source);
    return {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      campaignId: row.performance.campaignId,
      campaignName: row.setting?.name ?? row.performance.campaignId,
      status: row.setting?.status ?? "unknown",
      campaignType: row.performance.campaignType,
      date: parseShopeeAdsDayKey(row.performance.dayKey),
      ...metrics,
      acosTarget: null,
      unitsQuantity: source.broadItemsSold ?? source.directItemsSold ?? 0,
      strategy: row.setting?.strategy ?? null,
      budget: row.setting?.budget ?? null,
      roasTarget: row.setting?.roasTarget ?? null,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity:
        source.broadItemsSold ?? source.directItemsSold ?? 0,
      sov: 0,
      attributionModel: "DIRECT_BROAD_INCLUSIVE",
      sourceMetricFamily: row.settingsOnly
        ? "shopee.campaign.setting"
        : row.gms
          ? "shopee.campaign.daily+gms"
          : "shopee.campaign.daily",
      metricAvailability: this.toSnapshotAvailability(source),
      attributedOrders: source.broadOrders ?? source.directOrders,
      attributedItemsSold: source.broadItemsSold ?? source.directItemsSold,
    };
  }

  private toItemSnapshot(
    account: EligibleShopeeAdsAccount["account"],
    row: MarketplaceAdsGmsItemPerformance,
  ): UpsertDailyAdItemSnapshotData {
    const metrics = this.itemMetricProjection(row);
    return {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      itemId: row.itemId,
      campaignId: row.campaignId,
      campaignType: row.campaignType,
      date: parseShopeeAdsDayKey(row.dayKey),
      ...metrics,
      unitsQuantity: row.broadItemsSold ?? row.directItemsSold ?? 0,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: row.broadItemsSold ?? row.directItemsSold ?? 0,
      attributionModel: "DIRECT_BROAD_INCLUSIVE",
      sourceMetricFamily: "shopee.gms.item",
      metricAvailability: this.toSnapshotAvailability(row),
      attributedOrders: row.broadOrders ?? row.directOrders,
      attributedItemsSold: row.broadItemsSold ?? row.directItemsSold,
    };
  }

  private toSingleItemCampaignSnapshot(
    account: EligibleShopeeAdsAccount["account"],
    row: CampaignMetricRow,
    itemId: string,
  ): UpsertDailyAdItemSnapshotData {
    const source = this.combineMetrics(row.performance, row.gms);
    return {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      itemId,
      campaignId: row.performance.campaignId,
      campaignType: row.performance.campaignType,
      date: parseShopeeAdsDayKey(row.performance.dayKey),
      ...this.itemMetricProjection(source),
      unitsQuantity: source.broadItemsSold ?? source.directItemsSold ?? 0,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity:
        source.broadItemsSold ?? source.directItemsSold ?? 0,
      attributionModel: "DIRECT_BROAD_INCLUSIVE",
      sourceMetricFamily: row.settingsOnly
        ? "shopee.campaign.setting.single-item"
        : row.gms
          ? "shopee.campaign.daily+gms.single-item"
          : "shopee.campaign.daily.single-item",
      metricAvailability: this.toSnapshotAvailability(source),
      attributedOrders: source.broadOrders ?? source.directOrders,
      attributedItemsSold: source.broadItemsSold ?? source.directItemsSold,
    };
  }

  private toLinkedItemSnapshot(
    account: EligibleShopeeAdsAccount["account"],
    setting: MarketplaceAdsCampaignSetting,
    itemId: string,
    dayKey: string,
  ): UpsertDailyAdItemSnapshotData {
    const source = this.unavailableMetricValues();
    return {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      itemId,
      campaignId: setting.campaignId,
      campaignType: setting.campaignType,
      date: parseShopeeAdsDayKey(dayKey),
      ...this.itemMetricProjection(source),
      unitsQuantity: 0,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: 0,
      attributionModel: "DIRECT_BROAD_INCLUSIVE",
      sourceMetricFamily: "shopee.campaign.setting",
      metricAvailability: this.toSnapshotAvailability(source),
      attributedOrders: null,
      attributedItemsSold: null,
    };
  }

  private unavailableMetricValues(): MarketplaceAdsMetricValues {
    return {
      spend: 0,
      impressions: 0,
      clicks: 0,
      ctr: null,
      costPerConversion: null,
      directGmv: null,
      broadGmv: null,
      directOrders: null,
      broadOrders: null,
      directItemsSold: null,
      broadItemsSold: null,
      availability: {
        spend: false,
        impressions: false,
        clicks: false,
        ctr: false,
        directGmv: false,
        broadGmv: false,
        directOrders: false,
        broadOrders: false,
        directItemsSold: false,
        broadItemsSold: false,
        costPerConversion: false,
      },
      attribution: "DIRECT_BROAD_INCLUSIVE",
    };
  }

  private metricProjection(row: MarketplaceAdsMetricValues) {
    const totalAmount = row.broadGmv ?? row.directGmv ?? 0;
    const directAmount = row.directGmv ?? 0;
    const attributedOrders = row.broadOrders ?? row.directOrders ?? 0;
    return {
      adSpend: row.spend,
      clicks: row.clicks,
      prints: row.impressions,
      ctr: row.ctr ?? 0,
      cpc: row.clicks > 0 ? row.spend / row.clicks : 0,
      acos: totalAmount > 0 ? (row.spend / totalAmount) * 100 : 0,
      roas: row.spend > 0 ? totalAmount / row.spend : 0,
      cvr: row.clicks > 0 ? (attributedOrders / row.clicks) * 100 : 0,
      directAmount,
      indirectAmount: 0,
      totalAmount,
    };
  }

  private itemMetricProjection(row: MarketplaceAdsMetricValues) {
    const metrics = this.metricProjection(row);
    return {
      adSpend: metrics.adSpend,
      clicks: metrics.clicks,
      prints: metrics.prints,
      ctr: metrics.ctr,
      cpc: metrics.cpc,
      acos: metrics.acos,
      roas: metrics.roas,
      directAmount: metrics.directAmount,
      indirectAmount: metrics.indirectAmount,
      totalAmount: metrics.totalAmount,
    };
  }

  private combineMetrics(
    performance: MarketplaceAdsMetricValues,
    gms?: MarketplaceAdsMetricValues,
  ): MarketplaceAdsMetricValues {
    if (!gms) return performance;
    return {
      spend: performance.spend,
      impressions: performance.impressions,
      clicks: performance.clicks,
      ctr: performance.ctr,
      directGmv: gms.availability.directGmv
        ? gms.directGmv
        : performance.directGmv,
      broadGmv: gms.availability.broadGmv ? gms.broadGmv : performance.broadGmv,
      directOrders: gms.availability.directOrders
        ? gms.directOrders
        : performance.directOrders,
      broadOrders: gms.availability.broadOrders
        ? gms.broadOrders
        : performance.broadOrders,
      directItemsSold: gms.availability.directItemsSold
        ? gms.directItemsSold
        : performance.directItemsSold,
      broadItemsSold: gms.availability.broadItemsSold
        ? gms.broadItemsSold
        : performance.broadItemsSold,
      costPerConversion: performance.availability.costPerConversion
        ? performance.costPerConversion
        : gms.costPerConversion,
      availability: {
        spend: performance.availability.spend,
        impressions: performance.availability.impressions,
        clicks: performance.availability.clicks,
        ctr: performance.availability.ctr,
        directGmv:
          gms.availability.directGmv || performance.availability.directGmv,
        broadGmv:
          gms.availability.broadGmv || performance.availability.broadGmv,
        directOrders:
          gms.availability.directOrders ||
          performance.availability.directOrders,
        broadOrders:
          gms.availability.broadOrders || performance.availability.broadOrders,
        directItemsSold:
          gms.availability.directItemsSold ||
          performance.availability.directItemsSold,
        broadItemsSold:
          gms.availability.broadItemsSold ||
          performance.availability.broadItemsSold,
        costPerConversion:
          performance.availability.costPerConversion ||
          gms.availability.costPerConversion,
      },
    };
  }

  private campaignMetricKey(row: {
    campaignId: string;
    dayKey: string;
  }): string {
    return `${row.campaignId}:${row.dayKey}`;
  }

  private toSnapshotAvailability(
    row: MarketplaceAdsMetricValues,
  ): Record<ShopeeAdsSnapshotMetricKey, ShopeeAdsMetricAvailabilityStatus> {
    const status = (available: boolean): ShopeeAdsMetricAvailabilityStatus =>
      available ? "available" : "unavailable";
    const revenueAvailable =
      row.availability.broadGmv || row.availability.directGmv;
    const ordersAvailable =
      row.availability.broadOrders || row.availability.directOrders;
    const itemsAvailable =
      row.availability.broadItemsSold || row.availability.directItemsSold;
    return {
      adSpend: status(row.availability.spend),
      impressions: status(row.availability.impressions),
      clicks: status(row.availability.clicks),
      ctr: row.availability.ctr
        ? "available"
        : row.availability.impressions && row.availability.clicks
          ? "derived"
          : "unavailable",
      cpc:
        row.availability.spend && row.availability.clicks
          ? "derived"
          : "unavailable",
      acos:
        row.availability.spend && revenueAvailable ? "derived" : "unavailable",
      roas:
        row.availability.spend && revenueAvailable ? "derived" : "unavailable",
      cvr:
        row.availability.clicks && ordersAvailable ? "derived" : "unavailable",
      totalAttributedRevenue: status(revenueAvailable),
      directGmv: status(row.availability.directGmv),
      broadGmv: status(row.availability.broadGmv),
      indirectAmount: "unavailable",
      attributedOrders: status(ordersAvailable),
      attributedItemsSold: status(itemsAvailable),
      organicUnits: "unavailable",
      organicRevenue: "unavailable",
      sov: "unavailable",
      financials: "unavailable",
    };
  }

  private async loadGmsCampaignRows(
    eligible: EligibleShopeeAdsAccount,
    data: ShopeeAdsJobData,
  ): Promise<MarketplaceAdsGmsCampaignPerformance[]> {
    const key = [
      "shopee-ads",
      "gms-campaign",
      eligible.account.id,
      data.dateFromKey,
      data.dateToKey,
    ].join(":");
    let cached: MarketplaceAdsGmsCampaignPerformance[] | null = null;
    try {
      cached =
        await this.cacheService.get<MarketplaceAdsGmsCampaignPerformance[]>(
          key,
        );
    } catch (error) {
      this.logger.warn(
        `Shopee Ads GMS cache read failed account=${eligible.account.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (cached) return cached;
    const rows: MarketplaceAdsGmsCampaignPerformance[] = [];
    let dayKey = data.dateFromKey;
    while (dayKey <= data.dateToKey) {
      rows.push(
        ...(await eligible.ads.getGmsCampaignPerformance(eligible.account.id, {
          dateFrom: dayKey,
          dateTo: dayKey,
        })),
      );
      const nextDate = new Date(parseShopeeAdsDayKey(dayKey));
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      dayKey = nextDate.toISOString().slice(0, 10);
    }
    try {
      await this.cacheService.set(
        key,
        rows,
        SHOPEE_ADS_QUEUE_OPTIONS.campaignMetricCacheTtlSeconds,
      );
    } catch (error) {
      this.logger.warn(
        `Shopee Ads GMS cache write failed account=${eligible.account.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return rows;
  }
}
