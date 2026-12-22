import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import {
  classifyMarketplaceFailure,
  IMarketplaceIntegration,
  ItemRepository,
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import { SYNC_CONTINUATION_CONFIG } from "../../sync-timing.config";
import { OperationalFailureReporterService } from "../operational-failure-reporter.service";
import { parseItemIdsBuffer } from "./onboarding-phase.helpers";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../../sync-observability";

@Injectable()
export class OnboardingItemsMultigetPhase {
  private readonly logger = new Logger(OnboardingItemsMultigetPhase.name);

  constructor(
    private readonly itemRepository: ItemRepository,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
  ) {}

  async run(
    account: MarketplaceAccount,
    integration: IMarketplaceIntegration,
    onboardingState: MarketplaceOnboardingState,
  ): Promise<{
    state: MarketplaceOnboardingState;
    continuationRequested: boolean;
    hadPartialFailures: boolean;
  }> {
    const itemIds = parseItemIdsBuffer(onboardingState.itemIdsBuffer);
    const totalBatches = Math.ceil(itemIds.length / 20);
    let state = onboardingState;
    let hadPartialFailures = false;
    const startBatchIndex = state.itemsMultigetIndex;
    const maxBatchExclusive = Math.min(
      totalBatches,
      startBatchIndex +
        SYNC_CONTINUATION_CONFIG.itemsMultigetBatchesPerExecution,
    );

    for (let batchIndex = startBatchIndex; batchIndex < maxBatchExclusive; batchIndex++) {
      const batch = itemIds.slice(batchIndex * 20, batchIndex * 20 + 20);
      const token = await integration.getValidToken(account.id);
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] items_multiget:request account=${account.id} batch=${batchIndex + 1}/${totalBatches} ids=${batch.join(",")}`,
      );
      const batchResult = await integration.getItemsBatch(token, batch, account.id);
      const items = Array.isArray(batchResult) ? batchResult : batchResult.rows;
      const failures = Array.isArray(batchResult) ? [] : batchResult.failures;

      if (items.length > 0) {
        await this.itemRepository.upsertMany(
          items.map((i) => ({
            externalId: i.externalId,
            marketplace: i.marketplace,
            marketplaceAccountId: account.id,
            userId: account.userId,
            title: i.title,
            price: i.price,
            currencyId: i.currencyId,
            status: i.status,
            thumbnail: i.thumbnail,
            categoryId: i.categoryId,
            permalink: i.permalink,
            availableQty: i.availableQty,
            soldQty: i.soldQty,
            visits: i.visits,
            healthScore: i.healthScore,
            sku: i.sku,
            variations: i.variations,
          })),
        );
      }

      if (failures.length > 0) {
        hadPartialFailures = true;
        await this.failureReporter.reportUnitPartialFailures({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          phase: ONBOARDING_PHASES.ITEMS_MULTIGET,
          message: `${failures.length} item(ns) ficaram pendentes na etapa items_multiget`,
          context: {
            batchIndex: batchIndex + 1,
            totalBatches,
          },
          failures: failures.map((failure) => {
            const resolution = classifyMarketplaceFailure(account.marketplace, {
              statusCode: failure.statusCode ?? null,
              errorMessage: failure.error,
            });
            return {
              resourceType: "item",
              resourceId: failure.externalId,
              classification: resolution.classification,
              retryable: resolution.retryable,
              errorCode: failure.statusCode ? String(failure.statusCode) : null,
              errorMessage: resolution.errorMessage,
              retryPayload: {
                __queueName: SYNC_QUEUES.ITEMS_RECONCILE,
                marketplaceAccountId: account.id,
                marketplace: account.marketplace,
                manualRetry: {
                  resourceType: "item",
                  itemId: failure.externalId,
                },
              },
              metadata: {
                batchIndex: batchIndex + 1,
                totalBatches,
              },
            };
          }),
        });
      }

      state = await this.onboardingStateService.checkpoint(account.id, {
        currentPhase:
          batchIndex + 1 >= totalBatches
            ? ONBOARDING_PHASES.SNAPSHOTS
            : ONBOARDING_PHASES.ITEMS_MULTIGET,
        itemsMultigetIndex: batchIndex + 1,
      });
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] checkpoint phase=items_multiget account=${account.id} batch=${batchIndex + 1}/${totalBatches} requested=${batch.length} persisted=${items.length}`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
        phase:
          batchIndex + 1 >= totalBatches
            ? ONBOARDING_PHASES.SNAPSHOTS
            : ONBOARDING_PHASES.ITEMS_MULTIGET,
        status: SYNC_EVENT_STATUSES.RUNNING,
        metadata: buildSyncMetadata({
          batchIndex: batchIndex + 1,
          totalBatches,
          requested: batch.length,
          persisted: items.length,
          failures: failures.length,
        }),
      });
    }

    if (totalBatches === 0) {
      state = await this.onboardingStateService.checkpoint(account.id, {
        currentPhase: ONBOARDING_PHASES.SNAPSHOTS,
      });
    }

    if (state.currentPhase === ONBOARDING_PHASES.SNAPSHOTS) {
      await this.syncPriceAutomationState(account, integration);
    }

    const continuationRequested =
      totalBatches > 0 &&
      state.currentPhase === ONBOARDING_PHASES.ITEMS_MULTIGET &&
      state.itemsMultigetIndex < totalBatches;
    if (continuationRequested) {
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] items_multiget pausado por orçamento account=${account.id} nextBatch=${state.itemsMultigetIndex + 1}/${totalBatches}`,
      );
    }

    return { state, continuationRequested, hadPartialFailures };
  }

  private async syncPriceAutomationState(
    account: MarketplaceAccount,
    integration: IMarketplaceIntegration,
  ): Promise<void> {
    try {
      const automatedItemIds = await integration.listAutomatedPricingItemIds(
        account.id,
        account.externalId,
      );
      const result =
        await this.itemRepository.updatePriceAutomationStateForAccount(
          account.id,
          Array.from(automatedItemIds),
        );
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] price_automation account=${account.id} automated=${result.automatedItems}/${result.totalItems}`,
      );
    } catch (error) {
      this.logger.warn(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] price_automation: falha ao sincronizar automação de preço da conta ${account.id}; mantendo estado anterior. ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
