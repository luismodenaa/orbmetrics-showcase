import { Injectable, Logger } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  IntegrationsService,
  MarketplaceAccountService,
  UsersService,
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
} from "@orbmetrics/core";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

const CURRENT_TTL_SECONDS = 26 * 60 * 60;
const HISTORY_TTL_SECONDS = 26 * 60 * 60;
const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AdsLiveCostCachePoint {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  amount: number;
  currency: string;
  capturedAt: string;
  sourceDate: string;
}

@Injectable()
export class AdsLiveCostSyncService {
  private readonly logger = new Logger(AdsLiveCostSyncService.name);

  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly integrationsService: IntegrationsService,
    private readonly usersService: UsersService,
    private readonly cacheService: CacheService,
  ) {}

  async refreshCurrentCost(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<AdsLiveCostCachePoint> {
    const account = await this.marketplaceAccountService.findById(
      marketplaceAccountId,
    );
    if (!account || account.marketplace !== marketplace) {
      throw new Error(`Conta ${marketplaceAccountId} inválida para live cost`);
    }
    if (!account.isActive || account.actionRequiredReason) {
      await this.clearCache(marketplaceAccountId);
      return this.emptyPoint(marketplaceAccountId, marketplace);
    }

    if (!account.hasProductAds || !account.advertiserId || !account.advertiserSiteId) {
      await this.clearCache(marketplaceAccountId);
      return this.emptyPoint(marketplaceAccountId, marketplace);
    }

    const user = await this.usersService.findById(account.userId);
    const timezone = user?.timezone ?? "America/Sao_Paulo";
    const sourceDate = format(toZonedTime(new Date(), timezone), "yyyy-MM-dd");
    const currentDate = new Date(`${sourceDate}T12:00:00.000Z`);

    const integration = this.integrationsService.resolve(marketplace);
    const accessToken = await integration.getValidToken(marketplaceAccountId);
    const metrics = await integration.getAdsDailyMetrics(
      accessToken,
      account.advertiserId,
      account.advertiserSiteId,
      {
        sellerId: account.externalId,
        dateFrom: currentDate,
        dateTo: currentDate,
        marketplaceAccountId,
      },
      marketplaceAccountId,
    );

    const amount = metrics.reduce((sum, row) => sum + (row.cost ?? 0), 0);
    const payload: AdsLiveCostCachePoint = {
      marketplaceAccountId,
      marketplace,
      amount,
      currency: "BRL",
      capturedAt: new Date().toISOString(),
      sourceDate,
    };

    await Promise.all([
      this.cacheService.set(
        this.currentKey(marketplaceAccountId),
        payload,
        CURRENT_TTL_SECONDS,
      ),
      this.updateHistory(marketplaceAccountId, payload),
    ]);

    this.logger.log(
      `[ads-live-cost] conta=${marketplaceAccountId} sourceDate=${sourceDate} amount=${amount.toFixed(2)}`,
    );

    return payload;
  }

  private async updateHistory(
    marketplaceAccountId: string,
    payload: AdsLiveCostCachePoint,
  ): Promise<void> {
    const historyKey = this.historyKey(marketplaceAccountId);
    const history =
      (await this.cacheService.get<AdsLiveCostCachePoint[]>(historyKey)) ?? [];
    const cutoff = Date.now() - HISTORY_WINDOW_MS;

    const nextHistory = history
      .filter((point) => Date.parse(point.capturedAt) >= cutoff)
      .concat(payload)
      .sort(
        (left, right) =>
          Date.parse(left.capturedAt) - Date.parse(right.capturedAt),
      );

    await this.cacheService.set(historyKey, nextHistory, HISTORY_TTL_SECONDS);
  }

  private async clearCache(marketplaceAccountId: string): Promise<void> {
    await this.cacheService.del(
      this.currentKey(marketplaceAccountId),
      this.historyKey(marketplaceAccountId),
    );
  }

  private emptyPoint(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): AdsLiveCostCachePoint {
    return {
      marketplaceAccountId,
      marketplace,
      amount: 0,
      currency: "BRL",
      capturedAt: new Date().toISOString(),
      sourceDate: format(new Date(), "yyyy-MM-dd"),
    };
  }

  private currentKey(marketplaceAccountId: string): string {
    return adsLiveCostCurrentKey(marketplaceAccountId);
  }

  private historyKey(marketplaceAccountId: string): string {
    return adsLiveCostHistoryKey(marketplaceAccountId);
  }
}
