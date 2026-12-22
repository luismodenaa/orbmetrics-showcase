import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import { Queue } from "bullmq";
import {
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { SYNC_QUEUE_BACKOFF_MS } from "../../sync-timing.config";
import type { MarketplaceAdsBackfillJobData } from "../../sync-job.types";
import { AdsSyncService } from "../ads-sync.service";

type AdsHistoryRange = Required<
  Pick<MarketplaceAdsBackfillJobData, "dateFrom" | "dateTo">
>;

@Injectable()
export class OnboardingAdsHandoff {
  private readonly logger = new Logger(OnboardingAdsHandoff.name);
  private readonly activeJobStates = new Set([
    "active",
    "waiting",
    "waiting-children",
    "delayed",
    "prioritized",
  ]);

  constructor(
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly adsSyncService: AdsSyncService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_ADS)
    private readonly adsBackfillQueue: Queue,
  ) {}

  async enqueue(
    account: MarketplaceAccount,
    onboardingState: MarketplaceOnboardingState,
    historyRange?: AdsHistoryRange,
  ): Promise<boolean> {
    const discoveredAccount = await this.adsSyncService.ensureProductAdsIdentity(
      account.id,
      account.marketplace,
    );
    if (!discoveredAccount?.hasProductAds || !discoveredAccount.advertiserId) {
      return false;
    }

    await this.onboardingStateService.checkpoint(account.id, {
      currentPhase: ONBOARDING_PHASES.ADS_HISTORY,
      adsHistoryBatchIndex: onboardingState.adsHistoryBatchIndex,
      snapshotsCompleted: true,
    });

    const counts = await this.adsBackfillQueue.getJobCounts(
      "active",
      "waiting",
      "delayed",
    );
    const backlog = counts.active + counts.waiting + counts.delayed;
    const delayMs =
      backlog > 0 ? Math.min(backlog * 5 * 60_000, 6 * 60 * 60_000) : 0;
    const baseJobId = `ads-backfill-${discoveredAccount.id}`;
    const existingJob = await this.adsBackfillQueue.getJob(baseJobId);

    if (existingJob) {
      const existingState = await existingJob.getState();
      if (this.activeJobStates.has(existingState)) {
        this.logger.log(
          `[onboarding] Backfill de ads já está ${existingState} para conta ${discoveredAccount.id} (jobId ${baseJobId})`,
        );
        return true;
      }

      await existingJob.remove();
    }

    await this.adsBackfillQueue.add(
      SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
      {
        marketplaceAccountId: discoveredAccount.id,
        marketplace: discoveredAccount.marketplace,
        ...(historyRange ?? {}),
      },
      {
        jobId: baseJobId,
        attempts: 3,
        backoff: { type: "exponential", delay: SYNC_QUEUE_BACKOFF_MS.adsBackfill },
        removeOnComplete: 10,
        removeOnFail: 10,
        delay: delayMs,
      },
    );

    this.logger.log(
      `[onboarding] Backfill de ads enfileirado para conta ${discoveredAccount.id} backlog=${backlog} delayMs=${delayMs}`,
    );

    return true;
  }
}
