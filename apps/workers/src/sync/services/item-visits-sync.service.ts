import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { addDays, format } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import {
  classifyMlFailure,
  CacheService,
  extractMlFailureSignals,
  IntegrationsService,
  ItemRepository,
  MarketplaceAccountRepository,
  MlRateLimitError,
  SnapshotRepository,
  UsersService,
} from "@orbmetrics/core";
import type { Marketplace, MarketplaceAccount } from "@prisma/client";
import { ITEM_DIAGNOSTIC_VISIT_BUDGET } from "../sync-timing.config";

export interface ItemVisitSyncFailure {
  externalId: string;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
  classification: string;
  mode:
    | "closed_day"
    | "today_hot"
    | "account_closed_day"
    | "account_today"
    | "account_range";
  targetDateKey: string;
}

@Injectable()
export class ItemVisitsSyncService {
  private readonly logger = new Logger(ItemVisitsSyncService.name);

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly itemRepository: ItemRepository,
    private readonly snapshotRepository: SnapshotRepository,
    private readonly usersService: UsersService,
    private readonly cacheService: CacheService,
  ) {}

  async syncHotVisitsForItems(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    itemIds: string[];
    targetDateKey?: string;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
  }> {
    return this.syncVisitsForItemIds({
      marketplaceAccountId: params.marketplaceAccountId,
      marketplace: params.marketplace,
      itemIds: params.itemIds,
      mode: "today_hot",
      targetDateKey: params.targetDateKey,
    });
  }

  async syncClosedDayForItems(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    itemIds: string[];
    targetDateKey?: string;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
  }> {
    return this.syncVisitsForItemIds({
      marketplaceAccountId: params.marketplaceAccountId,
      marketplace: params.marketplace,
      itemIds: params.itemIds,
      mode: "closed_day",
      targetDateKey: params.targetDateKey,
    });
  }

  async syncCandidateItemVisits(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    mode: "closed_day" | "today_hot";
    limit: number;
    targetDateKey?: string;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
  }> {
    const itemIds = await this.itemRepository.findItemVisitRefreshCandidates(
      params.marketplaceAccountId,
      params.limit,
    );

    if (itemIds.length === 0) {
      return {
        processed: 0,
        failures: [],
        targetDateKey: params.targetDateKey ?? format(new Date(), "yyyy-MM-dd"),
      };
    }

    return this.syncVisitsForItemIds({
      marketplaceAccountId: params.marketplaceAccountId,
      marketplace: params.marketplace,
      itemIds,
      mode: params.mode,
      targetDateKey: params.targetDateKey,
    });
  }

  async syncDiagnosticPage(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    mode: "closed_day" | "today_hot";
    scanRunKey?: string;
    scanDayKey?: string;
    remainingBudget: number;
    dailyLimit: number;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
    hasMore: boolean;
    requestsMade: number;
  }> {
    const referenceTime = params.scanRunKey
      ? new Date(`${params.scanRunKey}:00:00.000Z`)
      : new Date();
    const account = await this.accountRepository.findById(params.marketplaceAccountId);
    const timezone = account
      ? (await this.usersService.findById(account.userId))?.timezone ?? "America/Sao_Paulo"
      : "America/Sao_Paulo";
    const window = this.resolveWindow(timezone, params.mode, undefined, referenceTime, 3);
    const empty = {
      processed: 0,
      failures: [] as ItemVisitSyncFailure[],
      targetDateKey: window.targetDateKey,
      hasMore: false,
      requestsMade: 0,
    };
    if (!account?.isActive || params.remainingBudget <= 0 || params.dailyLimit <= 0) return empty;

    // Um job atrasado ou em retry consome o orçamento do dia em que chama o ML.
    const dayKey = format(toZonedTime(new Date(Date.now()), "America/Sao_Paulo"), "yyyy-MM-dd");
    const prefix = `item-visits:diagnostics:${params.marketplaceAccountId}`;
    const lockKey = `${prefix}:lock`;
    const lockOwner = randomUUID();
    const locked = await this.cacheService.setIfAbsentRaw(lockKey, lockOwner, 15 * 60);
    if (!locked) return empty;

    try {
      const localStart = format(toZonedTime(referenceTime, timezone), "yyyy-MM-dd");
      const collectionState = await this.itemRepository.getOrCreateItemVisitCollectionState(
        params.marketplaceAccountId,
        new Date(`${localStart}T00:00:00.000Z`),
      );
      const coverageStartKey = collectionState.coverageStartDate.toISOString().slice(0, 10);
      if (window.targetDateKey < coverageStartKey) return empty;

      const page = await this.itemRepository.findActiveVisitScanPage(
        params.marketplaceAccountId,
        collectionState.cursor,
        ITEM_DIAGNOSTIC_VISIT_BUDGET.pageSize,
      );
      if (page.itemIds.length === 0) {
        await this.itemRepository.updateItemVisitCollectionCursor(params.marketplaceAccountId, null);
        return empty;
      }

      const integration = this.integrationsService.resolve(params.marketplace);
      const token = await integration.getValidToken(params.marketplaceAccountId);
      const failures: ItemVisitSyncFailure[] = [];
      let processed = 0;
      let requestsMade = 0;
      let exhausted = false;
      const lowerBound = this.shiftDateKey(
        window.targetDateKey,
        1 - ITEM_DIAGNOSTIC_VISIT_BUDGET.lookbackDays,
      );
      const fromKey = coverageStartKey > lowerBound ? coverageStartKey : lowerBound;

      for (const itemId of page.itemIds) {
        const measured = await this.snapshotRepository.findMeasuredItemVisitDates(
          params.marketplaceAccountId,
          itemId,
          new Date(`${fromKey}T00:00:00.000Z`),
          new Date(`${window.targetDateKey}T00:00:00.000Z`),
        );
        const measuredKeys = new Set(measured.map((day) => day.toISOString().slice(0, 10)));
        let firstMissingKey: string | null = null;
        for (let dayKey = fromKey; dayKey <= window.targetDateKey; dayKey = this.shiftDateKey(dayKey, 1)) {
          if (!measuredKeys.has(dayKey)) {
            firstMissingKey = dayKey;
            break;
          }
        }

        if (firstMissingKey) {
          if (requestsMade >= params.remainingBudget) {
            exhausted = true;
            break;
          }
          const accountUsed = await this.cacheService.incr(
            `${prefix}:budget:${dayKey}`,
            ITEM_DIAGNOSTIC_VISIT_BUDGET.redisTtlSeconds,
          );
          const appUsed = await this.cacheService.incr(
            `item-visits:diagnostics:app-budget:${dayKey}`,
            ITEM_DIAGNOSTIC_VISIT_BUDGET.redisTtlSeconds,
          );
          if (accountUsed > params.dailyLimit || appUsed > ITEM_DIAGNOSTIC_VISIT_BUDGET.appDaily) {
            exhausted = true;
            break;
          }
          requestsMade++;
          const expectedKeys: string[] = [];
          for (let key = firstMissingKey; key <= window.targetDateKey; key = this.shiftDateKey(key, 1)) {
            expectedKeys.push(key);
          }
          let points: Map<string, number> | undefined;
          try {
            const results = await integration.getItemVisitsTimeWindow(
              token,
              [itemId],
              { last: expectedKeys.length, unit: "day", ending: window.endingKey },
              params.marketplaceAccountId,
            );
            points = new Map(
              (results.find((row) => row.externalId === itemId)?.results ?? [])
                .map((point) => [point.date.toISOString().slice(0, 10), point.visits]),
            );
          } catch (error) {
            if (error instanceof MlRateLimitError) throw error;
            const resolution = classifyMlFailure(extractMlFailureSignals(error));
            if (resolution.category === "auth") throw error;
            failures.push({
              externalId: itemId,
              statusCode: resolution.statusCode ?? null,
              error: resolution.errorMessage,
              retryable: resolution.retryable,
              classification: resolution.classification,
              mode: params.mode,
              targetDateKey: firstMissingKey,
            });
          }
          if (points) {
            const availablePoints = points;
            const missingKey = expectedKeys.find((key) => !measuredKeys.has(key) && !availablePoints.has(key));
            if (missingKey) {
              failures.push({
                externalId: itemId,
                error: "Mercado Livre não informou todos os dias de visitas solicitados",
                retryable: true,
                classification: "transient_provider",
                mode: params.mode,
                targetDateKey: missingKey,
              });
            }
            const rows = [...availablePoints]
              .filter(([key]) => key >= firstMissingKey && key <= window.targetDateKey && !measuredKeys.has(key))
              .map(([key, visits]) => ({
                marketplaceAccountId: params.marketplaceAccountId,
                userId: account.userId,
                externalId: itemId,
                marketplace: params.marketplace,
                date: new Date(`${key}T00:00:00.000Z`),
                visits,
                measuredAt: this.isVisitDayFinal(key, timezone) ? new Date() : null,
              }));
            if (rows.length > 0) {
              const batchSize = ITEM_DIAGNOSTIC_VISIT_BUDGET.persistenceBatchSize;
              for (let offset = 0; offset < rows.length; offset += batchSize) {
                await this.snapshotRepository.upsertItemVisits(rows.slice(offset, offset + batchSize));
              }
              await this.invalidateDashboardCache(account.userId);
              processed++;
            }
          }
        }
        // Lacunas continuam no snapshot e voltam na próxima volta do catálogo.
        await this.itemRepository.updateItemVisitCollectionCursor(params.marketplaceAccountId, itemId);
        await this.cacheService.expireIfMatchesRaw(lockKey, lockOwner, 15 * 60);
      }

      if (!exhausted && page.nextCursor === null) {
        await this.itemRepository.updateItemVisitCollectionCursor(params.marketplaceAccountId, null);
      }
      return {
        processed,
        failures,
        targetDateKey: window.targetDateKey,
        hasMore: !exhausted && page.nextCursor !== null,
        requestsMade,
      };
    } finally {
      try {
        await this.cacheService.deleteIfMatchesRaw(lockKey, lockOwner);
      } catch {
        this.logger.warn(`Falha ao liberar lock de visitas da conta ${params.marketplaceAccountId}`);
      }
    }
  }

  async syncAccountVisits(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    mode: "account_closed_day" | "account_today";
    targetDateKey?: string;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
  }> {
    const account = await this.accountRepository.findById(params.marketplaceAccountId);
    if (!account) {
      return {
        processed: 0,
        failures: [],
        targetDateKey: params.targetDateKey ?? format(new Date(), "yyyy-MM-dd"),
      };
    }

    const user = await this.usersService.findById(account.userId);
    const timezone = user?.timezone ?? "America/Sao_Paulo";
    const window = this.resolveWindow(
      timezone,
      params.mode === "account_closed_day" ? "closed_day" : "today_hot",
      params.targetDateKey,
    );
    return this.syncAccountVisitsRangeForAccount({
      account,
      marketplace: params.marketplace,
      dateFromKey: window.targetDateKey,
      dateToKey: window.targetDateKey,
      failureMode: params.mode,
    });
  }

  async syncAccountVisitsRange(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    dateFromKey: string;
    dateToKey: string;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
    dateFromKey: string;
    dateToKey: string;
  }> {
    const account = await this.accountRepository.findById(params.marketplaceAccountId);
    if (!account) {
      return {
        processed: 0,
        failures: [],
        targetDateKey: params.dateToKey,
        dateFromKey: params.dateFromKey,
        dateToKey: params.dateToKey,
      };
    }

    return this.syncAccountVisitsRangeForAccount({
      account,
      marketplace: params.marketplace,
      dateFromKey: params.dateFromKey,
      dateToKey: params.dateToKey,
      failureMode: "account_range",
    });
  }

  async syncRecentAccountVisits(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    daysBack: number;
    includeToday: boolean;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
    dateFromKey: string;
    dateToKey: string;
  }> {
    const account = await this.accountRepository.findById(params.marketplaceAccountId);
    if (!account) {
      const fallbackKey = format(new Date(), "yyyy-MM-dd");
      return {
        processed: 0,
        failures: [],
        targetDateKey: fallbackKey,
        dateFromKey: fallbackKey,
        dateToKey: fallbackKey,
      };
    }

    const user = await this.usersService.findById(account.userId);
    const timezone = user?.timezone ?? "America/Sao_Paulo";
    const nowInTz = toZonedTime(new Date(), timezone);
    const safeDaysBack = Math.max(1, Math.min(Math.floor(params.daysBack), 150));
    const dateTo = params.includeToday ? nowInTz : addDays(nowInTz, -1);
    const dateFrom = addDays(dateTo, -(safeDaysBack - 1));
    const dateFromKey = format(dateFrom, "yyyy-MM-dd");
    const dateToKey = format(dateTo, "yyyy-MM-dd");

    return this.syncAccountVisitsRangeForAccount({
      account,
      marketplace: params.marketplace,
      dateFromKey,
      dateToKey,
      failureMode: "account_range",
    });
  }

  private async syncVisitsForItemIds(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    itemIds: string[];
    mode: "closed_day" | "today_hot";
    targetDateKey?: string;
    referenceTime?: Date;
    closedDayLag?: number;
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
  }> {
    const uniqueIds = [
      ...new Set(params.itemIds.filter((itemId) => itemId.trim().length > 0)),
    ].slice(0, 100);
    const account = await this.accountRepository.findById(params.marketplaceAccountId);
    if (!account || uniqueIds.length === 0) {
      return {
        processed: 0,
        failures: [],
        targetDateKey:
          params.targetDateKey ?? format(new Date(), "yyyy-MM-dd"),
      };
    }

    const user = await this.usersService.findById(account.userId);
    const timezone = user?.timezone ?? "America/Sao_Paulo";
    const window = this.resolveWindow(timezone, params.mode, params.targetDateKey, params.referenceTime, params.closedDayLag);
    const integration = this.integrationsService.resolve(params.marketplace);
    const token = await integration.getValidToken(params.marketplaceAccountId);
    const rows: Array<{
      marketplaceAccountId: string;
      userId: string;
      externalId: string;
      marketplace: Marketplace;
      date: Date;
      visits: number;
      measuredAt: Date | null;
    }> = [];
    const failures: ItemVisitSyncFailure[] = [];

    for (const itemId of uniqueIds) {
      try {
        const results = await integration.getItemVisitsTimeWindow(
          token,
          [itemId],
          {
            last: 1,
            unit: "day",
            ending: window.endingKey,
          },
          params.marketplaceAccountId,
        );
        const point = results[0]?.results.find(
          (candidate) => candidate.date.toISOString().slice(0, 10) === window.targetDateKey,
        );
        if (!point) {
          failures.push({
            externalId: itemId,
            error: "Mercado Livre não informou visitas para o dia solicitado",
            retryable: true,
            classification: "transient_provider",
            mode: params.mode,
            targetDateKey: window.targetDateKey,
          });
          continue;
        }
        rows.push({
          marketplaceAccountId: params.marketplaceAccountId,
          userId: account.userId,
          externalId: itemId,
          marketplace: params.marketplace,
          date: new Date(window.targetDateKey + "T00:00:00.000Z"),
          visits: point.visits,
          // O provedor pode levar até 48h para consolidar visitas. Uma leitura
          // recente pode ser útil operacionalmente, mas não prova dia completo.
          measuredAt: this.isVisitDayFinal(window.targetDateKey, timezone)
            ? new Date()
            : null,
        });
      } catch (error) {
        if (error instanceof MlRateLimitError) {
          throw error;
        }
        const resolution = classifyMlFailure(extractMlFailureSignals(error));
        failures.push({
          externalId: itemId,
          statusCode: resolution.statusCode ?? null,
          error: resolution.errorMessage,
          retryable: resolution.retryable,
          classification: resolution.classification,
          mode: params.mode,
          targetDateKey: window.targetDateKey,
        });
      }
    }

    await this.snapshotRepository.upsertItemVisits(rows);
    await this.invalidateDashboardCache(account.userId);

    return {
      processed: rows.length,
      failures,
      targetDateKey: window.targetDateKey,
    };
  }

  private resolveWindow(
    timezone: string,
    mode: "closed_day" | "today_hot",
    targetDateKey?: string,
    referenceTime = new Date(),
    closedDayLag = 1,
  ): {
    targetDateKey: string;
    endingKey: string;
  } {
    if (targetDateKey) {
      return {
        targetDateKey,
        endingKey: this.shiftDateKey(targetDateKey, 1),
      };
    }

    const nowInTz = toZonedTime(referenceTime, timezone);
    if (mode === "closed_day") {
      const closedDay = addDays(nowInTz, -closedDayLag);
      return {
        targetDateKey: format(closedDay, "yyyy-MM-dd"),
        endingKey: format(addDays(closedDay, 1), "yyyy-MM-dd"),
      };
    }

    return {
      targetDateKey: format(nowInTz, "yyyy-MM-dd"),
      endingKey: format(addDays(nowInTz, 1), "yyyy-MM-dd"),
    };
  }

  private isVisitDayFinal(targetDateKey: string, timezone: string): boolean {
    const endKey = this.shiftDateKey(targetDateKey, 1);
    const dayEnd = fromZonedTime(`${endKey}T00:00:00`, timezone);
    return Date.now() >= dayEnd.getTime() + 48 * 60 * 60 * 1000;
  }

  private shiftDateKey(dateKey: string, days: number): string {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  }

  private async syncAccountVisitsRangeForAccount(params: {
    account: MarketplaceAccount;
    marketplace: Marketplace;
    dateFromKey: string;
    dateToKey: string;
    failureMode: ItemVisitSyncFailure["mode"];
  }): Promise<{
    processed: number;
    failures: ItemVisitSyncFailure[];
    targetDateKey: string;
    dateFromKey: string;
    dateToKey: string;
  }> {
    const days = this.countInclusiveDays(params.dateFromKey, params.dateToKey);
    if (days <= 0) {
      return {
        processed: 0,
        failures: [
          {
            externalId: params.account.externalId,
            error: "Janela de visitas inválida",
            retryable: false,
            classification: "provider_contract",
            mode: params.failureMode,
            targetDateKey: params.dateToKey,
          },
        ],
        targetDateKey: params.dateToKey,
        dateFromKey: params.dateFromKey,
        dateToKey: params.dateToKey,
      };
    }

    const integration = this.integrationsService.resolve(params.marketplace);
    const token = await integration.getValidToken(params.account.id);
    const allRows: Array<{
      marketplaceAccountId: string;
      userId: string;
      marketplace: Marketplace;
      date: Date;
      visits: number;
    }> = [];

    try {
      for (const chunk of this.chunkDateWindow(params.dateFromKey, params.dateToKey, 150)) {
        const result = await integration.getAccountVisitsTimeWindow(
          token,
          params.account.externalId,
          {
            last: this.countInclusiveDays(chunk.dateFromKey, chunk.dateToKey),
            unit: "day",
            ending: this.shiftDateKey(chunk.dateToKey, 1),
          },
          params.account.id,
        );
        const visitsByDate = new Map(
          result.results.map((point) => [
            point.date.toISOString().slice(0, 10),
            point.visits,
          ]),
        );

        for (const dateKey of this.eachDateKey(chunk.dateFromKey, chunk.dateToKey)) {
          allRows.push({
            marketplaceAccountId: params.account.id,
            userId: params.account.userId,
            marketplace: params.marketplace,
            date: new Date(dateKey + "T00:00:00.000Z"),
            visits: visitsByDate.get(dateKey) ?? 0,
          });
        }
      }

      await this.snapshotRepository.upsertDailyVisits(allRows);
      await this.invalidateDashboardCache(params.account.userId);
      return {
        processed: allRows.length,
        failures: [],
        targetDateKey: params.dateToKey,
        dateFromKey: params.dateFromKey,
        dateToKey: params.dateToKey,
      };
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        throw error;
      }
      const resolution = classifyMlFailure(extractMlFailureSignals(error));
      return {
        processed: 0,
        failures: [
          {
            externalId: params.account.externalId,
            statusCode: resolution.statusCode ?? null,
            error: resolution.errorMessage,
            retryable: resolution.retryable,
            classification: resolution.classification,
            mode: params.failureMode,
            targetDateKey: params.dateToKey,
          },
        ],
        targetDateKey: params.dateToKey,
        dateFromKey: params.dateFromKey,
        dateToKey: params.dateToKey,
      };
    }
  }

  private countInclusiveDays(dateFromKey: string, dateToKey: string): number {
    const from = this.dateKeyToUtcMs(dateFromKey);
    const to = this.dateKeyToUtcMs(dateToKey);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
    return Math.floor((to - from) / 86_400_000) + 1;
  }

  private dateKeyToUtcMs(dateKey: string): number {
    const [year, month, day] = dateKey.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  }

  private eachDateKey(dateFromKey: string, dateToKey: string): string[] {
    const days = this.countInclusiveDays(dateFromKey, dateToKey);
    return Array.from({ length: days }, (_, index) =>
      this.shiftDateKey(dateFromKey, index),
    );
  }

  private chunkDateWindow(
    dateFromKey: string,
    dateToKey: string,
    maxDays: number,
  ): Array<{ dateFromKey: string; dateToKey: string }> {
    const chunks: Array<{ dateFromKey: string; dateToKey: string }> = [];
    let cursor = dateFromKey;
    while (this.countInclusiveDays(cursor, dateToKey) > 0) {
      const chunkTo = this.countInclusiveDays(cursor, dateToKey) > maxDays
        ? this.shiftDateKey(cursor, maxDays - 1)
        : dateToKey;
      chunks.push({ dateFromKey: cursor, dateToKey: chunkTo });
      cursor = this.shiftDateKey(chunkTo, 1);
    }
    return chunks;
  }

  private async invalidateDashboardCache(userId: string): Promise<void> {
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.del(`dashboard:${userId}`);
  }
}
