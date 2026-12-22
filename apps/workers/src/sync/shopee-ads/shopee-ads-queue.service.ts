import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Queue } from "bullmq";
import {
  buildShopeeAdsJobId,
  resolveShopeeAdsOnboardingRange,
} from "@orbmetrics/core";
import {
  SHOPEE_ADS_QUEUES,
  SHOPEE_ADS_STAGES,
  ShopeeAdsJobData,
  ShopeeAdsQueueName,
} from "./shopee-ads.types";
import {
  ShopeeAdsDateRange,
  splitShopeeAdsBackfillRange,
  validateShopeeAdsBackfillRequestRange,
} from "./shopee-ads-date.helpers";

@Injectable()
export class ShopeeAdsQueueService {
  constructor(
    @InjectQueue(SHOPEE_ADS_QUEUES.RECONCILE)
    private readonly reconcileQueue: Queue,
    @InjectQueue(SHOPEE_ADS_QUEUES.AUDIT)
    private readonly auditQueue: Queue,
    @InjectQueue(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH)
    private readonly liveCostQueue: Queue,
    @InjectQueue(SHOPEE_ADS_QUEUES.BACKFILL)
    private readonly backfillQueue: Queue,
  ) {}

  async enqueue(
    queueName: ShopeeAdsQueueName,
    data: ShopeeAdsJobData,
    delay = 0,
  ): Promise<void> {
    await this.resolveQueue(queueName).add(queueName, data, {
      jobId: this.buildJobId(queueName, data),
      delay,
    });
  }

  async pending(queueName: ShopeeAdsQueueName): Promise<number> {
    const counts = await this.resolveQueue(queueName).getJobCounts(
      "active",
      "waiting",
      "delayed",
    );
    return counts.active + counts.waiting + counts.delayed;
  }

  async pendingForAccount(
    queueName: ShopeeAdsQueueName,
    marketplaceAccountId: string,
  ): Promise<boolean> {
    const jobs = await this.resolveQueue(queueName).getJobs([
      "active",
      "waiting",
      "delayed",
    ]);
    return jobs.some(
      (job) =>
        (job.data as Partial<ShopeeAdsJobData>).marketplaceAccountId ===
        marketplaceAccountId,
    );
  }

  async enqueueOnboardingAudit(
    marketplaceAccountId: string,
    stageOrNow: ShopeeAdsJobData["stage"] | Date = SHOPEE_ADS_STAGES.ACCOUNT,
    nowUtc: Date = new Date(),
  ): Promise<void> {
    const stage =
      stageOrNow instanceof Date ? SHOPEE_ADS_STAGES.ACCOUNT : stageOrNow;
    const effectiveNow = stageOrNow instanceof Date ? stageOrNow : nowUtc;
    const range = resolveShopeeAdsOnboardingRange(effectiveNow);
    await this.enqueue(SHOPEE_ADS_QUEUES.AUDIT, {
      marketplaceAccountId,
      ...range,
      stage,
    });
  }

  async enqueueAdministrativeBackfill(
    marketplaceAccountId: string,
    range: ShopeeAdsDateRange,
    nowUtc: Date = new Date(),
  ): Promise<number> {
    validateShopeeAdsBackfillRequestRange(range, nowUtc);
    const chunks = splitShopeeAdsBackfillRange(range);
    for (const chunk of chunks) {
      await this.enqueue(SHOPEE_ADS_QUEUES.BACKFILL, {
        marketplaceAccountId,
        ...chunk,
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      });
    }
    return chunks.length;
  }

  buildJobId(queueName: ShopeeAdsQueueName, data: ShopeeAdsJobData): string {
    return buildShopeeAdsJobId(queueName, data);
  }

  private resolveQueue(queueName: ShopeeAdsQueueName): Queue {
    switch (queueName) {
      case SHOPEE_ADS_QUEUES.RECONCILE:
        return this.reconcileQueue;
      case SHOPEE_ADS_QUEUES.AUDIT:
        return this.auditQueue;
      case SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH:
        return this.liveCostQueue;
      case SHOPEE_ADS_QUEUES.BACKFILL:
        return this.backfillQueue;
    }
  }
}
