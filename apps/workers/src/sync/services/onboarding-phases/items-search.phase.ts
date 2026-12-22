import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import {
  IMarketplaceIntegration,
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import { SYNC_CONTINUATION_CONFIG } from "../../sync-timing.config";
import { parseItemIdsBuffer } from "./onboarding-phase.helpers";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../../sync-observability";

@Injectable()
export class OnboardingItemsSearchPhase {
  private readonly logger = new Logger(OnboardingItemsSearchPhase.name);

  constructor(
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly syncEventService: SyncEventService,
  ) {}

  async run(
    account: MarketplaceAccount,
    integration: IMarketplaceIntegration,
    onboardingState: MarketplaceOnboardingState,
  ): Promise<{
    state: MarketplaceOnboardingState;
    continuationRequested: boolean;
  }> {
    const itemIds = new Set(parseItemIdsBuffer(onboardingState.itemIdsBuffer));
    let state = onboardingState;
    let pagesProcessed = 0;
    const maxPages = SYNC_CONTINUATION_CONFIG.itemsSearchPagesPerExecution;

    const token = await integration.getValidToken(account.id);
    if (state.itemsSearchOffset === 0 && itemIds.size === 0) {
      const firstPage = await integration.searchItemsPage(
        token,
        account.externalId,
        undefined,
        0,
        "last_updated_desc",
        account.id,
      );
      if (firstPage.total > 1000) {
        const discovered = await integration.searchItemsScan(
          token,
          account.externalId,
          account.id,
        );
        discovered.forEach((itemId) => itemIds.add(itemId));
        state = await this.onboardingStateService.checkpoint(account.id, {
          currentPhase: ONBOARDING_PHASES.ITEMS_MULTIGET,
          itemsStatusIndex: 3,
          itemsSearchOffset: 0,
          itemIdsBuffer: Array.from(itemIds),
        });
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] checkpoint phase=items_search account=${account.id} mode=scan collected=${itemIds.size}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
          phase: ONBOARDING_PHASES.ITEMS_MULTIGET,
          status: SYNC_EVENT_STATUSES.RUNNING,
          metadata: buildSyncMetadata({
            mode: "scan",
            collected: itemIds.size,
          }),
        });
        return { state, continuationRequested: false };
      }

      let page = firstPage;
      let offset = 0;
      while (true) {
        const collectedBeforePage = itemIds.size;
        page.itemIds.forEach((itemId) => itemIds.add(itemId));
        const addedOnPage = itemIds.size - collectedBeforePage;
        const duplicateCount = page.itemIds.length - addedOnPage;
        const nextOffset = offset + page.limit;
        const isDone = nextOffset >= page.total;

        state = await this.onboardingStateService.checkpoint(account.id, {
          currentPhase: isDone
            ? ONBOARDING_PHASES.ITEMS_MULTIGET
            : ONBOARDING_PHASES.ITEMS_SEARCH,
          itemsStatusIndex: isDone ? 3 : 0,
          itemsSearchOffset: isDone ? 0 : nextOffset,
          itemIdsBuffer: Array.from(itemIds),
        });
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] checkpoint phase=items_search account=${account.id} mode=offset offset=${offset} pageSize=${page.itemIds.length} added=${addedOnPage} duplicates=${duplicateCount} nextOffset=${isDone ? 0 : nextOffset} collected=${itemIds.size}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
          phase: isDone
            ? ONBOARDING_PHASES.ITEMS_MULTIGET
            : ONBOARDING_PHASES.ITEMS_SEARCH,
          status: SYNC_EVENT_STATUSES.RUNNING,
          metadata: buildSyncMetadata({
            mode: "offset",
            offset,
            pageSize: page.itemIds.length,
            added: addedOnPage,
            duplicates: duplicateCount,
            nextOffset: isDone ? 0 : nextOffset,
            collected: itemIds.size,
          }),
        });
        pagesProcessed++;

        if (isDone) break;
        if (pagesProcessed >= maxPages) {
          this.logger.log(
            `[${SYNC_QUEUES.ONBOARDING_CORE}] items_search pausado por orçamento account=${account.id} nextOffset=${nextOffset} pagesProcessed=${pagesProcessed}`,
          );
          return { state, continuationRequested: true };
        }
        offset = nextOffset;
        page = await integration.searchItemsPage(
          token,
          account.externalId,
          undefined,
          offset,
          "last_updated_desc",
          account.id,
        );
      }

      return { state, continuationRequested: false };
    }

    let offset = state.itemsSearchOffset;
    while (true) {
      const collectedBeforePage = itemIds.size;
      const page = await integration.searchItemsPage(
        token,
        account.externalId,
        undefined,
        offset,
        "last_updated_desc",
        account.id,
      );
      page.itemIds.forEach((itemId) => itemIds.add(itemId));
      const addedOnPage = itemIds.size - collectedBeforePage;
      const duplicateCount = page.itemIds.length - addedOnPage;
      const nextOffset = offset + page.limit;
      const isDone = nextOffset >= page.total;

      state = await this.onboardingStateService.checkpoint(account.id, {
        currentPhase: isDone
          ? ONBOARDING_PHASES.ITEMS_MULTIGET
          : ONBOARDING_PHASES.ITEMS_SEARCH,
        itemsStatusIndex: isDone ? 3 : 0,
        itemsSearchOffset: isDone ? 0 : nextOffset,
        itemIdsBuffer: Array.from(itemIds),
      });
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] checkpoint phase=items_search account=${account.id} mode=offset offset=${offset} pageSize=${page.itemIds.length} added=${addedOnPage} duplicates=${duplicateCount} nextOffset=${isDone ? 0 : nextOffset} collected=${itemIds.size}`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
        phase: isDone
          ? ONBOARDING_PHASES.ITEMS_MULTIGET
          : ONBOARDING_PHASES.ITEMS_SEARCH,
        status: SYNC_EVENT_STATUSES.RUNNING,
        metadata: buildSyncMetadata({
          mode: "offset",
          offset,
          pageSize: page.itemIds.length,
          added: addedOnPage,
          duplicates: duplicateCount,
          nextOffset: isDone ? 0 : nextOffset,
          collected: itemIds.size,
        }),
      });
      pagesProcessed++;

      if (isDone) break;
      if (pagesProcessed >= maxPages) {
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] items_search pausado por orçamento account=${account.id} nextOffset=${nextOffset} pagesProcessed=${pagesProcessed}`,
        );
        return { state, continuationRequested: true };
      }
      offset = nextOffset;
    }

    return { state, continuationRequested: false };
  }
}
