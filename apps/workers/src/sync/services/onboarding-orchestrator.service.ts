import { Injectable, Logger } from "@nestjs/common";
import { MarketplaceAccount, MarketplaceOnboardingState } from "@prisma/client";
import { differenceInCalendarDays, subDays } from "date-fns";
import {
  classifyMarketplaceFailure,
  IMarketplaceIntegration,
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
  OrderRepository,
  PromotionsService,
  SnapshotService,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import { ShippingCostEnrichmentService } from "./shipping-cost-enrichment.service";
import { SyncCapacityService } from "./sync-capacity.service";
import {
  SYNC_CAPACITY_DELAY_MS,
  SYNC_CAPACITY_JITTER_MS,
  SYNC_CONTINUATION_CONFIG,
  SYNC_ONBOARDING_HISTORY_CONFIG,
} from "../sync-timing.config";
import { OnboardingItemsMultigetPhase } from "./onboarding-phases/items-multiget.phase";
import { OnboardingItemsSearchPhase } from "./onboarding-phases/items-search.phase";
import { parseItemIdsBuffer } from "./onboarding-phases/onboarding-phase.helpers";
import { OnboardingOrdersPhase } from "./onboarding-phases/orders.phase";
import { OnboardingShipmentsHandoff } from "./onboarding-handoffs/shipments.handoff";
import { OnboardingSnapshotsPhase } from "./onboarding-phases/snapshots.phase";
import { OperationalFailureReporterService } from "./operational-failure-reporter.service";
import { ItemVisitsQueueService } from "./item-visits-queue.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../sync-observability";

export interface MarketplaceOnboardingProgressJob {
  updateProgress(progress: number): Promise<void>;
}

export interface FullOnboardingResult {
  shipmentsQueued: boolean;
  continuationRequested: boolean;
  continuationDelayMs: number | null;
  continuationPhase: string | null;
  hadPartialFailures: boolean;
}

@Injectable()
export class OnboardingOrchestratorService {
  private readonly logger = new Logger(OnboardingOrchestratorService.name);

  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly orderRepository: OrderRepository,
    private readonly snapshotService: SnapshotService,
    private readonly shippingCostEnrichmentService: ShippingCostEnrichmentService,
    private readonly syncCapacityService: SyncCapacityService,
    private readonly syncEventService: SyncEventService,
    private readonly promotionsService: PromotionsService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly ordersPhase: OnboardingOrdersPhase,
    private readonly itemsSearchPhase: OnboardingItemsSearchPhase,
    private readonly itemsMultigetPhase: OnboardingItemsMultigetPhase,
    private readonly snapshotsPhase: OnboardingSnapshotsPhase,
    private readonly shipmentsHandoff: OnboardingShipmentsHandoff,
    private readonly itemVisitsQueueService: ItemVisitsQueueService,
  ) {}

  async runFullSync(
    job: MarketplaceOnboardingProgressJob,
    account: MarketplaceAccount,
    integration: IMarketplaceIntegration,
    onboardingState: MarketplaceOnboardingState,
    syncOverrides?: { dateFrom: string; dateTo: string },
  ): Promise<FullOnboardingResult> {
    const syncStartedAt = Date.now();
    let historyDays: number;
    let syncStartTime: Date;

    if (syncOverrides) {
      const fromDate = new Date(syncOverrides.dateFrom);
      const toDate = new Date(syncOverrides.dateTo);
      historyDays = Math.max(
        1,
        differenceInCalendarDays(toDate, fromDate) + 1,
      );
      syncStartTime = toDate;
    } else {
      historyDays = SYNC_ONBOARDING_HISTORY_CONFIG.totalDays;
      syncStartTime = onboardingState.anchorStartedAt ?? new Date();
    }

    const batchDays = SYNC_ONBOARDING_HISTORY_CONFIG.batchDays;
    const totalBatches = Math.ceil(historyDays / batchDays);
    const historyRange = syncOverrides
      ? { dateFrom: syncOverrides.dateFrom, dateTo: syncOverrides.dateTo }
      : undefined;
    let state = onboardingState;
    let continuationRequested = false;
    let continuationDelayMs: number | null = null;
    let continuationPhase: string | null = null;
    let hadPartialFailures = false;

    if (state.currentPhase === ONBOARDING_PHASES.ORDERS) {
      this.logPhaseStarted(account, ONBOARDING_PHASES.ORDERS, {
        totalHistoryDays: historyDays,
      });
      const phaseStartedAt = Date.now();
      const ordersPhaseResult = await this.ordersPhase.run({
        job,
        account,
        integration,
        onboardingState: state,
        syncStartTime,
        totalHistoryDays: historyDays,
        totalBatches,
        batchDays,
      });
      state = ordersPhaseResult.state;
      hadPartialFailures = hadPartialFailures || ordersPhaseResult.hadPartialFailures;
      this.logPhaseCompleted(account, ONBOARDING_PHASES.ORDERS, phaseStartedAt, {
        ordersWindowIndex: state.ordersWindowIndex,
      });
    }

    if (
      !continuationRequested &&
      state.currentPhase === ONBOARDING_PHASES.ITEMS_SEARCH
    ) {
      const domainLease = await this.syncCapacityService.acquireDomainLease(
        "items_family",
        `${SYNC_QUEUES.ONBOARDING_CORE}:${account.id}`,
      );
      if (!domainLease) {
        const delayMs = this.withAccountJitter(
          SYNC_CAPACITY_DELAY_MS.itemsFamilyDomain,
          account.id,
          SYNC_CAPACITY_JITTER_MS.itemsFamilyDomain,
        );
        continuationRequested = true;
        continuationDelayMs = delayMs;
        continuationPhase = state.currentPhase;
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] ${state.currentPhase} aguardando capacidade global da família de itens account=${account.id} delayMs=${delayMs}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
          phase: state.currentPhase,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          message: "Capacidade global da família de itens ocupada",
          metadata: { delayMs },
        });
      } else {
        try {
          this.logPhaseStarted(account, ONBOARDING_PHASES.ITEMS_SEARCH);
          const phaseStartedAt = Date.now();
          const itemsSearchResult = await this.itemsSearchPhase.run(
            account,
            integration,
            state,
          );
          state = itemsSearchResult.state;
          this.logPhaseCompleted(account, ONBOARDING_PHASES.ITEMS_SEARCH, phaseStartedAt, {
            discoveredItems: parseItemIdsBuffer(state.itemIdsBuffer).length,
          });
          if (itemsSearchResult.continuationRequested) {
            continuationRequested = true;
            continuationDelayMs = SYNC_CONTINUATION_CONFIG.itemsSearchDelayMs;
            continuationPhase = ONBOARDING_PHASES.ITEMS_SEARCH;
          }
        } finally {
          await this.syncCapacityService.releaseDomainLease(
            "items_family",
            domainLease,
            SYNC_CONTINUATION_CONFIG.itemsFamilyCooldownMs,
          );
        }
      }
    }

    if (!continuationRequested && state.currentPhase === ONBOARDING_PHASES.ITEMS_MULTIGET) {
      this.logPhaseStarted(account, ONBOARDING_PHASES.ITEMS_MULTIGET, {
        fromBatch: state.itemsMultigetIndex + 1,
      });
      const phaseStartedAt = Date.now();
      const multigetResult = await this.itemsMultigetPhase.run(
        account,
        integration,
        state,
      );
      state = multigetResult.state;
      hadPartialFailures = hadPartialFailures || multigetResult.hadPartialFailures;
      this.logPhaseCompleted(account, ONBOARDING_PHASES.ITEMS_MULTIGET, phaseStartedAt, {
        itemsMultigetIndex: state.itemsMultigetIndex,
      });
      if (multigetResult.continuationRequested) {
        continuationRequested = true;
        continuationDelayMs = SYNC_CONTINUATION_CONFIG.itemsMultigetDelayMs;
        continuationPhase = ONBOARDING_PHASES.ITEMS_MULTIGET;
      }
    }

    if (continuationRequested) {
      this.logger.log(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] job_completed_partial account=${account.id} phase=${continuationPhase} elapsedMs=${Date.now() - syncStartedAt}`,
      );
      return {
        shipmentsQueued: false,
        continuationRequested,
        continuationDelayMs,
        continuationPhase,
        hadPartialFailures,
      };
    }

    if (state.currentPhase === ONBOARDING_PHASES.ITEMS_MULTIGET) {
      await this.marketplaceAccountService.updateSyncProgress(account.id, 95);
      await job.updateProgress(95);
    }

    if (state.currentPhase === ONBOARDING_PHASES.SNAPSHOTS) {
      this.logPhaseStarted(account, ONBOARDING_PHASES.SNAPSHOTS);
      const phaseStartedAt = Date.now();
      state = await this.snapshotsPhase.run(account);
      if (integration.capabilities.visits) {
        await this.enqueueInitialVisitsBackfill(account, historyDays);
      }
      this.logPhaseCompleted(account, ONBOARDING_PHASES.SNAPSHOTS, phaseStartedAt);
    }

    // ── Fase: PROMOTIONS ──────────────────────────────────────────────────────
    if (state.currentPhase === ONBOARDING_PHASES.PROMOTIONS) {
      this.logPhaseStarted(account, ONBOARDING_PHASES.PROMOTIONS);
      const phaseStartedAt = Date.now();
      if (!integration.capabilities.promotions) {
        state = await this.onboardingStateService.checkpoint(account.id, {
          currentPhase: integration.capabilities.shipmentsHistory
            ? ONBOARDING_PHASES.SHIPMENTS_HISTORY
            : ONBOARDING_PHASES.DONE,
        });
        this.logPhaseCompleted(account, ONBOARDING_PHASES.PROMOTIONS, phaseStartedAt, {
          skipped: true,
          reason: "marketplace_capability_not_supported",
        });
      } else {
        // Promoções entram no onboarding para popular a base inicial.
        // Rate limit do marketplace precisa subir para o processor preservar o requeue.
        const promotionsResult = await this.promotionsService.syncAllFromML(account.id);
        if (promotionsResult.failures.length > 0) {
          hadPartialFailures = true;
          await this.failureReporter.reportUnitPartialFailures({
            marketplaceAccountId: account.id,
            userId: account.userId,
            marketplace: account.marketplace,
            source: "onboarding",
            queueName: SYNC_QUEUES.ONBOARDING_CORE,
            phase: ONBOARDING_PHASES.PROMOTIONS,
            message: `${promotionsResult.failures.length} promoção(ões) ficaram pendentes na etapa promotions`,
            failures: promotionsResult.failures.map((failure) => {
              const resolution = classifyMarketplaceFailure(account.marketplace, {
                statusCode: failure.statusCode ?? null,
                errorMessage: failure.error,
              });
              return {
                resourceType: "promotion",
                resourceId: failure.promotionId,
                classification: resolution.classification,
                retryable: resolution.retryable,
                errorCode: failure.statusCode ? String(failure.statusCode) : null,
                errorMessage: resolution.errorMessage,
                retryPayload: {
                  __queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
                  marketplaceAccountId: account.id,
                  marketplace: account.marketplace,
                  manualRetry: {
                    resourceType: "promotion",
                    promotionId: failure.promotionId,
                    promotionType: failure.promotionType ?? null,
                  },
                },
              };
            }),
          });
        }
        state = await this.onboardingStateService.checkpoint(account.id, {
          currentPhase: integration.capabilities.shipmentsHistory
            ? ONBOARDING_PHASES.SHIPMENTS_HISTORY
            : ONBOARDING_PHASES.DONE,
        });
        this.logPhaseCompleted(account, ONBOARDING_PHASES.PROMOTIONS, phaseStartedAt);
      }
    }

    let shipmentsQueued = false;
    if (
      state.currentPhase === ONBOARDING_PHASES.SHIPMENTS_HISTORY &&
      integration.capabilities.shipmentsHistory
    ) {
      await this.shipmentsHandoff.enqueue(account, historyRange);
      shipmentsQueued = true;
    } else if (state.currentPhase === ONBOARDING_PHASES.SHIPMENTS_HISTORY) {
      state = await this.onboardingStateService.checkpoint(account.id, {
        currentPhase: ONBOARDING_PHASES.DONE,
      });
    }

    await this.marketplaceAccountService.updateSyncProgress(account.id, 100);
    await job.updateProgress(100);
    this.logger.log(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] job_completed account=${account.id} elapsedMs=${Date.now() - syncStartedAt} shipmentsQueued=${shipmentsQueued}`,
    );
    return {
      shipmentsQueued,
      continuationRequested: false,
      continuationDelayMs: null,
      continuationPhase: null,
      hadPartialFailures,
    };
  }

  async runIncrementalSync(
    account: MarketplaceAccount,
    integration: IMarketplaceIntegration,
  ): Promise<void> {
    const dateFrom = account.lastSyncAt ?? subDays(new Date(), 2);
    const token = await integration.getValidToken(account.id);

    const orders = await integration.getOrders(token, {
      sellerId: account.externalId,
      dateFrom,
      dateTo: new Date(),
      marketplaceAccountId: account.id,
    });

    if (orders.length > 0) {
      await this.orderRepository.upsertMany(
        orders.map((o) => ({
          externalId: o.externalId,
          marketplace: o.marketplace,
          marketplaceAccountId: account.id,
          userId: account.userId,
          buyerId: o.buyerId ?? null,
          buyerNickname: o.buyerNickname ?? null,
          status: o.status,
          totalAmount: o.totalAmount,
          taxesAmount: o.taxesAmount ?? 0,
          shippingCost: o.shippingCost ?? 0,
          shippingId: o.shippingId ?? null,
          currencyId: o.currencyId,
          orderItems: o.orderItems,
          financialDetails: o.financialDetails,
          financialSyncedAt: o.financialSyncedAt ?? null,
          marketplaceFeeAmount: o.marketplaceFeeAmount ?? 0,
          sellerDiscountAmount: o.sellerDiscountAmount ?? 0,
          marketplaceDiscountAmount: o.marketplaceDiscountAmount ?? 0,
          escrowAmount: o.escrowAmount ?? null,
          dateCreated: o.dateCreated,
          dateClosed: o.dateClosed ?? null,
          dateLastUpdated: o.dateLastUpdated,
        })),
      );
      await this.shippingCostEnrichmentService.enrichShippingCosts(
        account.marketplace,
        account.id,
        token,
        orders,
      );
    }

    await this.snapshotService.buildSnapshotsForAccount(account.id);
  }

  private async enqueueInitialVisitsBackfill(
    account: MarketplaceAccount,
    historyDays: number,
  ): Promise<void> {
    const daysBack = Math.max(1, Math.min(historyDays, 150));
    await this.itemVisitsQueueService.enqueueAccountRecentDays({
      account,
      daysBack,
      includeToday: true,
      triggerSource: "onboarding",
      jobKey: "initial",
      delayMs: 0,
    });
    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.VISITS_RECONCILE,
      eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
      phase: ONBOARDING_PHASES.SNAPSHOTS,
      status: SYNC_EVENT_STATUSES.REQUEUED,
      message: "Backfill inicial de visitas agregado enfileirado",
      metadata: {
        daysBack,
        includeToday: true,
      },
    });
  }

  private logPhaseStarted(
    account: MarketplaceAccount,
    phase: string,
    meta?: Record<string, number | string | boolean>,
  ): void {
    const suffix = meta
      ? ` ${Object.entries(meta)
          .map(([key, value]) => `${key}=${value}`)
          .join(" ")}`
      : "";
    this.logger.log(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] phase_started account=${account.id} phase=${phase}${suffix}`,
    );
    void this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.PHASE_STARTED,
      phase,
      status: SYNC_EVENT_STATUSES.RUNNING,
      metadata: meta ?? undefined,
    });
  }

  private logPhaseCompleted(
    account: MarketplaceAccount,
    phase: string,
    startedAt: number,
    meta?: Record<string, number | string | boolean>,
  ): void {
    const elapsedMs = Date.now() - startedAt;
    const suffix = meta
      ? ` ${Object.entries(meta)
          .map(([key, value]) => `${key}=${value}`)
          .join(" ")}`
      : "";
    this.logger.log(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] phase_completed account=${account.id} phase=${phase} elapsedMs=${elapsedMs}${suffix}`,
    );
    void this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.PHASE_COMPLETED,
      phase,
      status: SYNC_EVENT_STATUSES.COMPLETED,
      metadata: {
        elapsedMs,
        ...(meta ?? {}),
      },
    });
  }

  private withAccountJitter(
    baseDelayMs: number,
    accountId: string,
    maxJitterMs: number,
  ): number {
    if (maxJitterMs <= 0) return baseDelayMs;
    let hash = 0;
    for (let i = 0; i < accountId.length; i++) {
      hash = (hash * 31 + accountId.charCodeAt(i)) >>> 0;
    }
    return baseDelayMs + (hash % (maxJitterMs + 1));
  }
}
