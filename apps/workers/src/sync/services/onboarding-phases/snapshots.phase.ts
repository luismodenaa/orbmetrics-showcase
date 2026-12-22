import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import {
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  SnapshotService,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../../sync-observability";

@Injectable()
export class OnboardingSnapshotsPhase {
  private readonly logger = new Logger(OnboardingSnapshotsPhase.name);

  constructor(
    private readonly snapshotService: SnapshotService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly syncEventService: SyncEventService,
  ) {}

  async run(account: MarketplaceAccount): Promise<MarketplaceOnboardingState> {
    this.logger.debug(`[${SYNC_QUEUES.ONBOARDING_CORE}] snapshots:start account=${account.id}`);
    await this.snapshotService.buildSnapshotsForAccount(account.id);
    const state = await this.onboardingStateService.checkpoint(account.id, {
      currentPhase: ONBOARDING_PHASES.PROMOTIONS,
      snapshotsCompleted: true,
    });
    this.logger.debug(`[${SYNC_QUEUES.ONBOARDING_CORE}] snapshots:done account=${account.id}`);
    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
      phase: ONBOARDING_PHASES.PROMOTIONS,
      status: SYNC_EVENT_STATUSES.RUNNING,
      metadata: {
        snapshotsCompleted: true,
      },
    });
    return state;
  }
}
