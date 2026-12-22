import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import {
  buildShopeeAdsJobId,
  resolveShopeeAdsOnboardingRange,
  SHOPEE_ADS_JOB_RETRY,
  SHOPEE_ADS_STAGES,
  SYNC_QUEUES,
  type ShopeeAdsJobData,
} from "@orbmetrics/core";
import type { IShopeeAdsOnboardingQueueService } from "./interfaces/i-shopee-ads-onboarding-queue.service";

@Injectable()
export class ShopeeAdsOnboardingQueueService implements IShopeeAdsOnboardingQueueService {
  constructor(
    @InjectQueue(SYNC_QUEUES.SHOPEE_ADS_AUDIT)
    private readonly auditQueue: Queue,
  ) {}

  async enqueue(
    marketplaceAccountId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const data: ShopeeAdsJobData = {
      marketplaceAccountId,
      ...resolveShopeeAdsOnboardingRange(now),
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
      workflowId: randomUUID(),
    };

    await this.auditQueue.add(SYNC_QUEUES.SHOPEE_ADS_AUDIT, data, {
      jobId: buildShopeeAdsJobId(SYNC_QUEUES.SHOPEE_ADS_AUDIT, data),
      attempts: SHOPEE_ADS_JOB_RETRY.attempts,
      backoff: {
        type: "exponential",
        delay: SHOPEE_ADS_JOB_RETRY.backoffMs,
      },
      removeOnComplete: 100,
      removeOnFail: 200,
    });
  }
}
