import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import { Queue } from "bullmq";
import {
  MarketplaceAccountRepository,
  OperationalEventsService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { SCHEDULER_JOB_NAMES, SchedulerRunResult } from "../sync-job.types";
import { SYNC_BACKPRESSURE_LIMITS } from "../sync-timing.config";

@Injectable()
export class OnboardingRecoveryScheduler {
  private readonly logger = new Logger(OnboardingRecoveryScheduler.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly operationalEventsService: OperationalEventsService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_CORE)
    private readonly onboardingQueue: Queue,
  ) {}

  async scheduleRecovery(): Promise<SchedulerRunResult> {
    const counts = await this.onboardingQueue.getJobCounts(
      "active",
      "waiting",
      "delayed",
    );
    const pendingJobs = counts.active + counts.waiting + counts.delayed;
    const availableSlots = Math.max(
      0,
      SYNC_BACKPRESSURE_LIMITS.onboardingRecovery - pendingJobs,
    );

    if (availableSlots === 0) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ONBOARDING_CORE} com ${pendingJobs} jobs pendentes — recovery adiado`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ONBOARDING_RECOVERY,
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        pendingJobs,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.onboardingRecovery,
      });
      return { status: "skipped", jobsEnqueued: 0, message };
    }

    const candidates =
      await this.accountRepository.findOnboardingRecoveryCandidates(
        availableSlots,
      );

    for (const account of candidates) {
      const checkpoint =
        account.onboardingState.lastCheckpointAt ??
        account.onboardingState.updatedAt;
      await this.onboardingQueue.add(
        SYNC_QUEUES.ONBOARDING_CORE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          strategy: "full",
        },
        {
          jobId: buildOnboardingRecoveryJobId({
            marketplaceAccountId: account.id,
            occurrence: account.actionRequiredOccurrence,
            currentPhase: account.onboardingState.currentPhase,
            checkpoint,
          }),
          attempts: 1,
          removeOnComplete: 10,
          removeOnFail: 5,
        },
      );
    }

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ONBOARDING_RECOVERY,
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      jobsEnqueued: candidates.length,
      accountsEvaluated: candidates.length,
      metadata: {
        pendingJobsBefore: pendingJobs,
        recoveryCandidatesEnqueued: candidates.length,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: candidates.length,
      metadata: {
        pendingJobsBefore: pendingJobs,
        recoveryCandidatesEnqueued: candidates.length,
      },
    };
  }
}

export function buildOnboardingRecoveryJobId(input: {
  marketplaceAccountId: string;
  occurrence: number;
  currentPhase: string;
  checkpoint: Date;
}): string {
  return [
    "onboarding-recovery",
    input.marketplaceAccountId,
    input.occurrence,
    input.currentPhase,
    input.checkpoint.getTime(),
  ].join("-");
}
