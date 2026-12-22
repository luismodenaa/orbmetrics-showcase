import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount } from "@prisma/client";
import { Queue } from "bullmq";
import { SYNC_QUEUES } from "@orbmetrics/core";
import {
  SYNC_CONTINUATION_CONFIG,
  SYNC_QUEUE_BACKOFF_MS,
} from "../../sync-timing.config";
import type { ShipmentEnrichJobData } from "../../sync-job.types";

type ShipmentHistoryRange = Required<
  Pick<ShipmentEnrichJobData, "dateFrom" | "dateTo">
>;

@Injectable()
export class OnboardingShipmentsHandoff {
  private readonly logger = new Logger(OnboardingShipmentsHandoff.name);
  private readonly activeJobStates = new Set([
    "active",
    "waiting",
    "waiting-children",
    "delayed",
    "prioritized",
  ]);

  constructor(
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
    private readonly shipmentsEnrichQueue: Queue,
  ) {}

  async enqueue(
    account: MarketplaceAccount,
    historyRange?: ShipmentHistoryRange,
  ): Promise<void> {
    const enrichDelayMs = SYNC_CONTINUATION_CONFIG.shipmentsInitialDelayMs;
    const baseJobId = `shipments-enrich-initial-${account.id}`;
    const existingJob = await this.shipmentsEnrichQueue.getJob(baseJobId);

    if (existingJob) {
      const existingState = await existingJob.getState();
      if (this.activeJobStates.has(existingState)) {
        this.logger.log(
          `[onboarding] Enriquecimento de frete já está ${existingState} para conta ${account.id} (jobId ${baseJobId})`,
        );
        return;
      }

      await existingJob.remove();
    }

    await this.shipmentsEnrichQueue.add(
      SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
      {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        passesRemaining: 200,
        ...(historyRange ?? {}),
      },
      {
        jobId: baseJobId,
        attempts: 3,
        backoff: { type: "exponential", delay: SYNC_QUEUE_BACKOFF_MS.shipmentsEnrich },
        removeOnComplete: 10,
        removeOnFail: false,
        delay: enrichDelayMs,
      },
    );
    this.logger.log(
      `[onboarding] Enriquecimento de frete enfileirado para conta ${account.id} (delay ${Math.round(enrichDelayMs / 60_000)}min)`,
    );
  }
}
