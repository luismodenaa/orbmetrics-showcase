import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { Queue } from "bullmq";
import { SYNC_QUEUES } from "@orbmetrics/core";
import { resolveAdsClosedDayKey } from "../ads-date.helpers";
import {
  SYNC_BACKPRESSURE_LIMITS,
  SYNC_QUEUE_BACKOFF_MS,
} from "../sync-timing.config";

export interface AdsQueuePressure {
  refresh: number;
  audit: number;
  backfill: number;
}

export interface AdsRefreshEnqueueResult {
  enqueued: boolean;
  jobId: string;
  targetDateKey: string;
  pressure?: AdsQueuePressure;
}

@Injectable()
export class AdsRefreshQueueService {
  constructor(
    @InjectQueue(SYNC_QUEUES.ADS_RECONCILE)
    private readonly refreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_AUDIT)
    private readonly auditQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_ADS)
    private readonly backfillQueue: Queue,
  ) {}

  async getPressure(): Promise<AdsQueuePressure> {
    const [refresh, audit, backfill] = await Promise.all([
      this.getQueueLoad(this.refreshQueue),
      this.getQueueLoad(this.auditQueue),
      this.getQueueLoad(this.backfillQueue),
    ]);
    return { refresh, audit, backfill };
  }

  isRefreshBackpressured(pressure: AdsQueuePressure): boolean {
    return (
      pressure.refresh > SYNC_BACKPRESSURE_LIMITS.adsRefresh ||
      pressure.refresh + pressure.audit + pressure.backfill >
        SYNC_BACKPRESSURE_LIMITS.adsCombined
    );
  }

  async enqueueClosedDayRefresh(
    account: { id: string; marketplace: Marketplace },
    options?: { delayMs?: number; enforceBackpressure?: boolean },
  ): Promise<AdsRefreshEnqueueResult> {
    const targetDateKey = resolveAdsClosedDayKey(1);
    const jobId = `ads-refresh-${targetDateKey}-${account.id}`;
    const existing = await this.refreshQueue.getJob(jobId);
    if (existing) {
      const existingState = await existing.getState();
      if (existingState !== "failed" && existingState !== "unknown") {
        return { enqueued: true, jobId, targetDateKey };
      }
      if (existingState === "failed") {
        await existing.remove();
      }
    }
    const pressure = options?.enforceBackpressure
      ? await this.getPressure()
      : undefined;
    if (pressure && this.isRefreshBackpressured(pressure)) {
      return { enqueued: false, jobId, targetDateKey, pressure };
    }

    await this.refreshQueue.add(
      SYNC_QUEUES.ADS_RECONCILE,
      {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
      },
      {
        jobId,
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: SYNC_QUEUE_BACKOFF_MS.adsRefresh,
        },
        removeOnComplete: { age: 3 * 24 * 60 * 60, count: 50_000 },
        removeOnFail: { age: 7 * 24 * 60 * 60, count: 10_000 },
        delay: options?.delayMs ?? 0,
      },
    );

    return { enqueued: true, jobId, targetDateKey, pressure };
  }

  private async getQueueLoad(queue: Queue): Promise<number> {
    const counts = await queue.getJobCounts("active", "waiting", "delayed");
    return counts.active + counts.waiting + counts.delayed;
  }
}
