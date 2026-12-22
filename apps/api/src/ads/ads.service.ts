import { BadRequestException, Injectable } from "@nestjs/common";
import {
  AdsGoalRepository,
  type AdsAccountGoalRow,
  type AdsCampaignGoalRow,
  CacheService,
  MarketplaceAccountScopeService,
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
  adsLiveCostSourceDateKey,
} from "@orbmetrics/core";
import { AdsOverviewQuery } from "@orbmetrics/core/ads-analytics/queries/ads-overview.query";
import { AdsCampaignsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaigns.query";
import { AdsCampaignDetailQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaign-detail.query";
import { AdsItemsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-items.query";
import {
  AdsFilters,
  AdsOverviewResponse,
  AdsOverviewResult,
  AdsCampaignsResponse,
  AdsCampaignDetailResponse,
  AdsItemsResponse,
  AdsLiveCostPoint,
  AdsLiveCostResponse,
  AdsLiveCostCurrencyBreakdown,
  AdsLiveCostSeriesPoint,
  AdsGoalDto,
  AdsCampaignGoalDto,
  AdsGoalsResponse,
} from "@orbmetrics/core/ads-analytics/interfaces/i-ads.service";
import { type BillingAccessPlan } from "@orbmetrics/core/billing/billing-features";
import { projectAdsOverviewForPlan } from "./ads-overview-access";
import type {
  UpdateAdsAccountGoalDto,
  UpdateAdsCampaignGoalDto,
} from "./dto/update-ads-goal.dto";

const CACHE_TTL = 5 * 60;
const LIVE_COST_UPDATE_INTERVAL_MINUTES = 60;
const LIVE_COST_STALE_AFTER_MS = 90 * 60 * 1000;
const LIVE_COST_DISCLAIMER =
  "Dado intradiário atualizado por hora. Pode mudar ao longo do dia e não substitui a visão consolidada D-1.";

@Injectable()
export class AdsService {
  constructor(
    private readonly adsOverviewQuery: AdsOverviewQuery,
    private readonly adsCampaignsQuery: AdsCampaignsQuery,
    private readonly adsCampaignDetailQuery: AdsCampaignDetailQuery,
    private readonly adsItemsQuery: AdsItemsQuery,
    private readonly cacheService: CacheService,
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly adsGoalRepository: AdsGoalRepository,
  ) {}

  async getGoals(
    userId: string,
    filters: Pick<AdsFilters, "companyId" | "marketplace" | "marketplaceAccountId">,
  ): Promise<AdsGoalsResponse> {
    const accountIds = await this.scopeService.resolve(
      userId,
      filters,
    );
    const [accountGoals, campaignGoals] = await Promise.all([
      this.adsGoalRepository.findAccountGoalsByAccountIds(userId, accountIds),
      this.adsGoalRepository.findCampaignGoalsByAccountIds(userId, accountIds),
    ]);

    return {
      accountGoals: accountGoals.map(toAccountGoalDto),
      campaignGoals: campaignGoals.map(toCampaignGoalDto),
    };
  }

  async updateAccountGoal(
    userId: string,
    input: UpdateAdsAccountGoalDto,
  ): Promise<AdsGoalDto> {
    this.assertAccountGoalPatch(input);
    await this.scopeService.resolve(userId, {
      marketplaceAccountId: input.marketplaceAccountId,
    });
    const goal = await this.adsGoalRepository.upsertAccountGoal(
      userId,
      input.marketplaceAccountId,
      {
        acosTarget: input.acosTarget,
        roasTarget: input.roasTarget,
        tacosTarget: input.tacosTarget,
      },
    );
    await this.invalidateAdsCache(userId);
    return toAccountGoalDto(goal);
  }

  async deleteAccountGoal(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<void> {
    this.assertMarketplaceAccountId(marketplaceAccountId);
    await this.scopeService.resolve(userId, { marketplaceAccountId });
    await this.adsGoalRepository.deleteAccountGoal(userId, marketplaceAccountId);
    await this.invalidateAdsCache(userId);
  }

  async updateCampaignGoal(
    userId: string,
    campaignId: string,
    input: UpdateAdsCampaignGoalDto,
  ): Promise<AdsCampaignGoalDto> {
    this.assertCampaignGoalPatch(input);
    await this.scopeService.resolve(userId, {
      marketplaceAccountId: input.marketplaceAccountId,
    });
    const goal = await this.adsGoalRepository.upsertCampaignGoal(
      userId,
      input.marketplaceAccountId,
      campaignId,
      {
        campaignName: input.campaignName,
        acosTarget: input.acosTarget,
        roasTarget: input.roasTarget,
      },
    );
    await this.invalidateAdsCache(userId);
    return toCampaignGoalDto(goal);
  }

  async deleteCampaignGoal(
    userId: string,
    marketplaceAccountId: string,
    campaignId: string,
  ): Promise<void> {
    this.assertMarketplaceAccountId(marketplaceAccountId);
    await this.scopeService.resolve(userId, { marketplaceAccountId });
    await this.adsGoalRepository.deleteCampaignGoal(
      userId,
      marketplaceAccountId,
      campaignId,
    );
    await this.invalidateAdsCache(userId);
  }

  async getOverview(
    userId: string,
    filters: AdsFilters,
    accessPlan: BillingAccessPlan,
  ): Promise<AdsOverviewResult> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: AdsFilters = { ...filters, accountIds };
    const scopeKey = this.scopeKey(filters);
    const rangeKey = filters.dateFrom && filters.dateTo
      ? `custom:${filters.dateFrom}:${filters.dateTo}`
      : (filters.period ?? "30d");
    const cacheKey = `ads:${userId}:${scopeKey}:${rangeKey}:overview:v2`;
    const cached = await this.cacheService.get<AdsOverviewResponse>(cacheKey);
    if (cached) return projectAdsOverviewForPlan(cached, accessPlan);
    const result = await this.adsOverviewQuery.execute(userId, resolvedFilters);
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return projectAdsOverviewForPlan(result, accessPlan);
  }

  async getCampaigns(userId: string, filters: AdsFilters): Promise<AdsCampaignsResponse> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: AdsFilters = { ...filters, accountIds };
    const scopeKey = this.scopeKey(filters);
    const rangeKey = filters.dateFrom && filters.dateTo
      ? `custom:${filters.dateFrom}:${filters.dateTo}`
      : (filters.period ?? "30d");
    const cacheKey = `ads:${userId}:${scopeKey}:${rangeKey}:campaigns:v2`;
    const cached = await this.cacheService.get<AdsCampaignsResponse>(cacheKey);
    if (cached) return cached;
    const result = await this.adsCampaignsQuery.execute(userId, resolvedFilters);
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getCampaignDetail(
    userId: string,
    campaignId: string,
    filters: AdsFilters,
  ): Promise<AdsCampaignDetailResponse> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: AdsFilters = { ...filters, accountIds };
    const scopeKey = this.scopeKey(filters);
    const rangeKey = filters.dateFrom && filters.dateTo
      ? `custom:${filters.dateFrom}:${filters.dateTo}`
      : (filters.period ?? "30d");
    const cacheKey = `ads:${userId}:${scopeKey}:${rangeKey}:campaign:${campaignId}:v2`;
    const cached = await this.cacheService.get<AdsCampaignDetailResponse>(cacheKey);
    if (cached) return cached;
    const result = await this.adsCampaignDetailQuery.execute(userId, campaignId, resolvedFilters);
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getItems(
    userId: string,
    filters: AdsFilters & { campaignId?: string },
  ): Promise<AdsItemsResponse> {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const resolvedFilters: AdsFilters & { campaignId?: string } = { ...filters, accountIds };
    const scopeKey = this.scopeKey(filters);
    const rangeKey = filters.dateFrom && filters.dateTo
      ? `custom:${filters.dateFrom}:${filters.dateTo}`
      : (filters.period ?? "30d");
    const cacheKey = `ads:${userId}:${scopeKey}:${rangeKey}:items:${filters.campaignId ?? "all"}:v2`;
    const cached = await this.cacheService.get<AdsItemsResponse>(cacheKey);
    if (cached) return cached;
    const result = await this.adsItemsQuery.execute(userId, resolvedFilters);
    await this.cacheService.set(cacheKey, result, CACHE_TTL);
    return result;
  }

  async getLiveCost(
    userId: string,
    filters: Pick<AdsFilters, "companyId" | "marketplace" | "marketplaceAccountId">,
  ): Promise<AdsLiveCostResponse> {
    const accountIds = await this.scopeService.resolve(
      userId,
      filters,
    );

    if (accountIds.length === 0) {
      return this.emptyLiveCost(0);
    }

    const records = await Promise.all(
      accountIds.map(async (accountId) => {
        let current = await this.cacheService.get<AdsLiveCostPoint>(
          this.liveCostCurrentKey(accountId),
        );
        const sourceDate = current?.sourceDate ??
          (await this.cacheService.get<string>(adsLiveCostSourceDateKey(accountId)));
        if (!current && sourceDate) {
          current = await this.cacheService.get<AdsLiveCostPoint>(
            adsLiveCostCurrentKey(accountId, sourceDate),
          );
        }
        const datedHistory = sourceDate
          ? await this.cacheService.get<AdsLiveCostPoint[]>(
              adsLiveCostHistoryKey(accountId, sourceDate),
            )
          : null;
        const history = datedHistory ??
          (await this.cacheService.get<AdsLiveCostPoint[]>(
            this.liveCostHistoryKey(accountId),
          ));
        return { current, history };
      }),
    );
    const currentRecords = records.map((record) => record.current);
    const historyRecords = records.map((record) => record.history);

    const currentPoints = currentRecords.filter(
      (record): record is AdsLiveCostPoint => record !== null,
    );
    const historyPoints = historyRecords.flatMap((records) => records ?? []);

    if (currentPoints.length === 0 && historyPoints.length === 0) {
      return this.emptyLiveCost(accountIds.length);
    }

    const latestCurrent = currentPoints.reduce<AdsLiveCostPoint | null>((latest, point) => {
      if (!latest) return point;
      return Date.parse(point.capturedAt) > Date.parse(latest.capturedAt)
        ? point
        : latest;
    }, null);

    const sourceDate = latestCurrent?.sourceDate ?? this.latestSourceDate(historyPoints);
    const currentDayPoints = currentPoints.filter(
      (point) => point.sourceDate === sourceDate,
    );
    const currencies = new Set(currentDayPoints.map((point) => point.currency));
    const currencyBreakdown = this.currencyBreakdown(currentDayPoints);
    const hasSingleCurrency = currencies.size === 1;
    const successfulAccountIds = new Set(
      currentDayPoints
        .filter((point) => point.coverage !== "unknown")
        .map((point) => point.marketplaceAccountId),
    );
    const unsupportedAccountIds = new Set(
      currentDayPoints
        .filter((point) => point.coverage === "unknown")
        .map((point) => point.marketplaceAccountId),
    );
    const successfulAccounts = successfulAccountIds.size;
    const unsupportedAccounts = unsupportedAccountIds.size;
    const failedAccounts = Math.max(
      0,
      accountIds.length - successfulAccounts - unsupportedAccounts,
    );
    const aggregatedHistory = this.aggregateHistory(
      historyPoints.filter((point) => point.sourceDate === sourceDate),
      hasSingleCurrency ? currentDayPoints[0]?.currency ?? null : null,
    );
    const series = this.buildLiveCostSeries(
      historyPoints.filter((point) => point.sourceDate === sourceDate),
    );
    const lastHistoryPoint =
      aggregatedHistory.length > 0
        ? aggregatedHistory[aggregatedHistory.length - 1]
        : null;
    const capturedAt = latestCurrent?.capturedAt ?? lastHistoryPoint?.capturedAt ?? null;
    const isStale = capturedAt
      ? Date.now() - Date.parse(capturedAt) > LIVE_COST_STALE_AFTER_MS
      : true;

    return {
      mode: "intraday_cumulative",
      hasData: currentDayPoints.length > 0 || aggregatedHistory.length > 0,
      amount: hasSingleCurrency && currentDayPoints.length > 0
        ? currentDayPoints.reduce((sum, point) => sum + point.amount, 0)
        : null,
      currency: hasSingleCurrency
        ? currentDayPoints[0]?.currency ?? lastHistoryPoint?.currency ?? null
        : null,
      capturedAt,
      sourceDate,
      isStale,
      freshness: currentDayPoints.length === 0
        ? "unavailable"
        : isStale
          ? "stale"
          : "current",
      coverage: {
        expectedAccounts: accountIds.length,
        successfulAccounts,
        failedAccounts,
        unsupportedAccounts,
      },
      updateIntervalMinutes: LIVE_COST_UPDATE_INTERVAL_MINUTES,
      disclaimer: LIVE_COST_DISCLAIMER,
      history: aggregatedHistory,
      series,
      currencyBreakdown,
    };
  }

  private aggregateHistory(
    points: AdsLiveCostPoint[],
    currency: string | null,
  ): AdsLiveCostPoint[] {
    const latestByAccountAndHour = new Map<string, AdsLiveCostPoint>();
    for (const point of points) {
      if (currency === null || point.currency !== currency) continue;
      const parsed = Date.parse(point.capturedAt);
      if (Number.isNaN(parsed)) continue;
      const bucketDate = new Date(parsed);
      bucketDate.setUTCMinutes(0, 0, 0);
      const key = `${point.marketplaceAccountId}:${bucketDate.toISOString()}`;
      const existing = latestByAccountAndHour.get(key);
      if (!existing || Date.parse(existing.capturedAt) < parsed) {
        latestByAccountAndHour.set(key, point);
      }
    }

    const buckets = new Map<string, AdsLiveCostPoint>();
    const latestCapture = new Map<string, number>();

    for (const point of latestByAccountAndHour.values()) {
      const parsed = Date.parse(point.capturedAt);
      const bucketDate = new Date(parsed);
      bucketDate.setUTCMinutes(0, 0, 0);
      const bucketKey = bucketDate.toISOString();
      const current = buckets.get(bucketKey);

      if (!current) {
        buckets.set(bucketKey, {
          ...point,
          marketplaceAccountId: "aggregated",
          capturedAt: bucketKey,
        });
        latestCapture.set(bucketKey, parsed);
        continue;
      }

      current.amount += point.amount;
      const prevLatest = latestCapture.get(bucketKey) ?? 0;
      if (parsed > prevLatest) {
        current.sourceDate = point.sourceDate;
        latestCapture.set(bucketKey, parsed);
      }
    }

    return Array.from(buckets.values()).sort(
      (left, right) => Date.parse(left.capturedAt) - Date.parse(right.capturedAt),
    );
  }

  private latestSourceDate(points: AdsLiveCostPoint[]): string | null {
    let latest: AdsLiveCostPoint | null = null;
    for (const point of points) {
      if (!latest || Date.parse(point.capturedAt) > Date.parse(latest.capturedAt)) {
        latest = point;
      }
    }
    return latest?.sourceDate ?? null;
  }

  private buildLiveCostSeries(
    points: AdsLiveCostPoint[],
  ): AdsLiveCostSeriesPoint[] {
    const latestByAccountHourCurrency = new Map<string, AdsLiveCostPoint>();
    for (const point of points) {
      const parsed = Date.parse(point.capturedAt);
      if (Number.isNaN(parsed)) continue;
      const bucket = new Date(parsed);
      bucket.setUTCMinutes(0, 0, 0);
      const key = [
        point.marketplaceAccountId,
        bucket.toISOString(),
        point.currency,
      ].join(":");
      const current = latestByAccountHourCurrency.get(key);
      if (!current || Date.parse(current.capturedAt) < parsed) {
        latestByAccountHourCurrency.set(key, point);
      }
    }

    const buckets = new Map<string, AdsLiveCostSeriesPoint>();
    for (const point of latestByAccountHourCurrency.values()) {
      const bucket = new Date(point.capturedAt);
      bucket.setUTCMinutes(0, 0, 0);
      const bucketStart = bucket.toISOString();
      const key = `${bucketStart}:${point.currency}`;
      const current = buckets.get(key) ?? {
        bucketStart,
        amount: 0,
        currency: point.currency,
        breakdown: [],
      };
      current.amount += point.amount;
      current.breakdown.push({
        marketplaceAccountId: point.marketplaceAccountId,
        marketplace: point.marketplace,
        amount: point.amount,
        currency: point.currency,
      });
      buckets.set(key, current);
    }
    return [...buckets.values()].sort((left, right) =>
      left.bucketStart.localeCompare(right.bucketStart) ||
      left.currency.localeCompare(right.currency),
    );
  }

  private currencyBreakdown(
    points: AdsLiveCostPoint[],
  ): AdsLiveCostCurrencyBreakdown[] {
    const groups = new Map<string, AdsLiveCostCurrencyBreakdown>();
    for (const point of points) {
      const current = groups.get(point.currency) ?? {
        currency: point.currency,
        amount: 0,
        accountCount: 0,
      };
      current.amount += point.amount;
      current.accountCount += 1;
      groups.set(point.currency, current);
    }
    return [...groups.values()].sort((left, right) =>
      left.currency.localeCompare(right.currency),
    );
  }

  private emptyLiveCost(expectedAccounts: number): AdsLiveCostResponse {
    return {
      mode: "intraday_cumulative",
      hasData: false,
      amount: null,
      currency: null,
      capturedAt: null,
      sourceDate: null,
      isStale: true,
      freshness: "unavailable",
      coverage: {
        expectedAccounts,
        successfulAccounts: 0,
        failedAccounts: expectedAccounts,
        unsupportedAccounts: 0,
      },
      updateIntervalMinutes: LIVE_COST_UPDATE_INTERVAL_MINUTES,
      disclaimer: LIVE_COST_DISCLAIMER,
      history: [],
      series: [],
      currencyBreakdown: [],
    };
  }

  private liveCostCurrentKey(marketplaceAccountId: string): string {
    return adsLiveCostCurrentKey(marketplaceAccountId);
  }

  private liveCostHistoryKey(marketplaceAccountId: string): string {
    return adsLiveCostHistoryKey(marketplaceAccountId);
  }

  private assertAccountGoalPatch(input: {
    acosTarget?: number | null;
    roasTarget?: number | null;
    tacosTarget?: number | null;
  }): void {
    if (
      input.acosTarget === undefined &&
      input.roasTarget === undefined &&
      input.tacosTarget === undefined
    ) {
      throw new BadRequestException("Informe acosTarget, roasTarget ou tacosTarget.");
    }
  }

  private assertCampaignGoalPatch(input: {
    acosTarget?: number | null;
    roasTarget?: number | null;
  }): void {
    if (input.acosTarget === undefined && input.roasTarget === undefined) {
      throw new BadRequestException("Informe acosTarget ou roasTarget.");
    }
  }

  private assertMarketplaceAccountId(marketplaceAccountId: string | undefined): asserts marketplaceAccountId is string {
    if (!marketplaceAccountId) {
      throw new BadRequestException("Informe marketplaceAccountId.");
    }
  }

  private async invalidateAdsCache(userId: string): Promise<void> {
    await this.cacheService.delPattern(`ads:${userId}:*`);
  }

  private scopeKey(filters: Pick<AdsFilters, "companyId" | "marketplace" | "marketplaceAccountId">): string {
    if (filters.marketplaceAccountId) return `account:${filters.marketplaceAccountId}`;
    if (filters.companyId && filters.marketplace) {
      return `company:${filters.companyId}:marketplace:${filters.marketplace}`;
    }
    if (filters.companyId) return `company:${filters.companyId}`;
    if (filters.marketplace) return `marketplace:${filters.marketplace}`;
    return "all";
  }
}

function toAccountGoalDto(goal: AdsAccountGoalRow): AdsGoalDto {
  return {
    id: goal.id,
    userId: goal.userId,
    marketplaceAccountId: goal.marketplaceAccountId,
    acosTarget: goal.acosTarget,
    roasTarget: goal.roasTarget,
    tacosTarget: goal.tacosTarget,
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  };
}

function toCampaignGoalDto(goal: AdsCampaignGoalRow): AdsCampaignGoalDto {
  return {
    id: goal.id,
    userId: goal.userId,
    marketplaceAccountId: goal.marketplaceAccountId,
    acosTarget: goal.acosTarget,
    roasTarget: goal.roasTarget,
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
    campaignId: goal.campaignId,
    campaignName: goal.campaignName,
  };
}
