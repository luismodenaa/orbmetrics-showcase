import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { Marketplace, type MarketplaceAccount } from "@prisma/client";
import { SYNC_QUEUES } from "@orbmetrics/core";
import { SYNC_QUEUE_BACKOFF_MS } from "../sync-timing.config";

@Injectable()
export class ItemVisitsQueueService {
  constructor(
    @InjectQueue(SYNC_QUEUES.ITEM_VISITS_REFRESH)
    private readonly itemVisitsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.VISITS_RECONCILE)
    private readonly visitsQueue: Queue,
  ) {}

  async enqueueDiagnosticScan(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    mode: "closed_day" | "today_hot";
    runKey: string;
    dayKey: string;
    batchIndex?: number;
    remainingBudget: number;
    dailyLimit: number;
    delayMs?: number;
  }): Promise<void> {
    await this.itemVisitsQueue.add(
      SYNC_QUEUES.ITEM_VISITS_REFRESH,
      {
        marketplaceAccountId: params.marketplaceAccountId,
        marketplace: params.marketplace,
        mode: params.mode,
        scanDayKey: params.dayKey,
        scanBatchIndex: params.batchIndex ?? 0,
        scanRemainingBudget: params.remainingBudget,
        scanDailyLimit: params.dailyLimit,
        scanRunKey: params.runKey,
        triggerSource: "diagnostics",
      },
      {
        jobId: [
          "item-visits-diagnostics",
          params.mode,
          params.marketplaceAccountId,
          params.dayKey,
          params.batchIndex ?? 0,
        ].join("-"),
        attempts: 3,
        backoff: { type: "exponential", delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh },
        removeOnComplete: 100,
        removeOnFail: 20,
        delay: params.delayMs,
      },
    );
  }

  async enqueueItemRefresh(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    mode: "closed_day" | "today_hot";
    itemIds?: string[];
    limit?: number;
    targetDateKey?: string;
    triggerSource: "top_items" | "item_detail" | "manual" | "webhook_hint";
    jobKey?: string;
    delayMs?: number;
  }): Promise<void> {
    const uniqueIds = [
      ...new Set((params.itemIds ?? []).filter((itemId) => itemId.trim().length > 0)),
    ];
    const batches = uniqueIds.length > 0
      ? Array.from({ length: Math.ceil(uniqueIds.length / 20) }, (_, index) =>
          uniqueIds.slice(index * 20, index * 20 + 20),
        )
      : [undefined];

    for (let index = 0; index < batches.length; index++) {
      const batch = batches[index];
      await this.itemVisitsQueue.add(
        SYNC_QUEUES.ITEM_VISITS_REFRESH,
        {
          marketplaceAccountId: params.marketplaceAccountId,
          marketplace: params.marketplace,
          mode: params.mode,
          itemIds: batch,
          limit: batch ? undefined : params.limit,
          targetDateKey: params.targetDateKey,
          triggerSource: params.triggerSource,
        },
        {
          jobId: [
            "item-visits-refresh",
            params.triggerSource,
            params.mode,
            params.marketplaceAccountId,
            params.targetDateKey ?? "runtime",
            params.jobKey ?? Date.now(),
            index,
          ].join("-"),
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh,
          },
          removeOnComplete: 30,
          removeOnFail: 20,
          delay: params.delayMs,
        },
      );
    }
  }

  async enqueueAccountClosedDayRoot(params: {
    account: Pick<MarketplaceAccount, "id" | "marketplace">;
    runKey: string;
    delayMs: number;
  }): Promise<void> {
    await this.visitsQueue.add(
      SYNC_QUEUES.VISITS_RECONCILE,
      {
        marketplaceAccountId: params.account.id,
        marketplace: params.account.marketplace,
        mode: "closed_day",
        triggerSource: "scheduler",
      },
      {
        jobId: `visits-reconcile-${params.runKey}-${params.account.id}`,
        attempts: 2,
        backoff: {
          type: "exponential",
          delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh,
        },
        removeOnComplete: 30,
        removeOnFail: 20,
        delay: params.delayMs,
      },
    );
  }

  async enqueueAccountRecentDays(params: {
    account: Pick<MarketplaceAccount, "id" | "marketplace">;
    daysBack: number;
    includeToday: boolean;
    triggerSource: "onboarding" | "admin_backfill";
    jobKey?: string;
    delayMs?: number;
  }): Promise<void> {
    await this.visitsQueue.add(
      SYNC_QUEUES.VISITS_RECONCILE,
      {
        marketplaceAccountId: params.account.id,
        marketplace: params.account.marketplace,
        mode: "recent_days",
        daysBack: params.daysBack,
        includeToday: params.includeToday,
        triggerSource: params.triggerSource,
      },
      {
        jobId: [
          "visits-recent-days",
          params.triggerSource,
          params.account.id,
          params.daysBack,
          params.includeToday ? "with-today" : "closed",
          params.jobKey ?? Date.now(),
        ].join("-"),
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: SYNC_QUEUE_BACKOFF_MS.itemVisitsRefresh,
        },
        removeOnComplete: 30,
        removeOnFail: 20,
        delay: params.delayMs,
      },
    );
  }
}
