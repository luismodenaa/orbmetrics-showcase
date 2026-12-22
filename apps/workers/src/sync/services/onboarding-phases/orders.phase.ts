import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import { subDays } from "date-fns";
import {
  classifyMarketplaceFailure,
  IMarketplaceIntegration,
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import type { MarketplaceOnboardingProgressJob } from "../onboarding-orchestrator.service";
import { OperationalFailureReporterService } from "../operational-failure-reporter.service";
import { OrdersSyncService } from "../orders-sync.service";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../../sync-observability";

@Injectable()
export class OnboardingOrdersPhase {
  private readonly logger = new Logger(OnboardingOrdersPhase.name);

  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly ordersSyncService: OrdersSyncService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
  ) {}

  async run(params: {
    job: MarketplaceOnboardingProgressJob;
    account: MarketplaceAccount;
    integration: IMarketplaceIntegration;
    onboardingState: MarketplaceOnboardingState;
    syncStartTime: Date;
    totalHistoryDays: number;
    totalBatches: number;
    batchDays: number;
  }): Promise<{
    state: MarketplaceOnboardingState;
    hadPartialFailures: boolean;
  }> {
    const {
      job,
      account,
      integration,
      onboardingState,
      syncStartTime,
      totalHistoryDays,
      totalBatches,
      batchDays,
    } = params;
    let state = onboardingState;
    let hadPartialFailures = false;

    for (let i = state.ordersWindowIndex; i < totalBatches; i++) {
      const consumedDays = i * batchDays;
      const remainingDays = Math.max(totalHistoryDays - consumedDays, 0);
      const currentWindowDays = Math.min(batchDays, remainingDays);
      if (currentWindowDays <= 0) break;

      const dateTo = subDays(syncStartTime, consumedDays);
      const dateFrom = subDays(syncStartTime, consumedDays + currentWindowDays);
      const token = await integration.getValidToken(account.id);
      const result = await this.ordersSyncService.syncHistoricalOrdersWindow({
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        sellerId: account.externalId,
        userId: account.userId,
        token,
        dateFrom,
        dateTo,
      });

      if (result.failures.length > 0) {
        hadPartialFailures = true;
        await this.failureReporter.reportUnitPartialFailures({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          phase: ONBOARDING_PHASES.ORDERS,
          message: `${result.failures.length} pedido(s) ficaram pendentes na etapa orders`,
          context: {
            windowIndex: i + 1,
            totalBatches,
            currentWindowDays,
          },
          failures: result.failures.map((failure) => {
            const resolution = classifyMarketplaceFailure(account.marketplace, {
              statusCode: failure.statusCode ?? null,
              errorMessage: failure.error,
            });
            return {
              resourceType: "order",
              resourceId: failure.externalId,
              classification: resolution.classification,
              retryable: resolution.retryable,
              errorCode: failure.statusCode ? String(failure.statusCode) : null,
              errorMessage: resolution.errorMessage,
              retryPayload: {
                __queueName: SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
                marketplaceAccountId: account.id,
                marketplace: account.marketplace,
                manualRetry: {
                  resourceType: "order",
                  orderId: failure.externalId,
                },
              },
              metadata: {
                windowIndex: i + 1,
                totalBatches,
                currentWindowDays,
              },
            };
          }),
        });
      }

      const progress = Math.floor(((i + 1) / totalBatches) * 90);
      await this.marketplaceAccountService.updateSyncProgress(account.id, progress);
      await job.updateProgress(progress);
      state = await this.onboardingStateService.checkpoint(account.id, {
        currentPhase:
          i + 1 >= totalBatches
            ? ONBOARDING_PHASES.ITEMS_SEARCH
            : ONBOARDING_PHASES.ORDERS,
        ordersWindowIndex: i + 1,
      });
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] checkpoint phase=orders account=${account.id} window=${i + 1}/${totalBatches} days=${currentWindowDays}`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
        phase:
          i + 1 >= totalBatches
            ? ONBOARDING_PHASES.ITEMS_SEARCH
            : ONBOARDING_PHASES.ORDERS,
        status: SYNC_EVENT_STATUSES.RUNNING,
        metadata: buildSyncMetadata({
          windowIndex: i + 1,
          totalBatches,
          currentWindowDays,
          processed: result.processed,
          failures: result.failures.length,
        }),
      });
    }

    return {
      state,
      hadPartialFailures,
    };
  }
}
