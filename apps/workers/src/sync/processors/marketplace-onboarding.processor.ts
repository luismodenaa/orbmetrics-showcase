import { InjectQueue, Processor } from "@nestjs/bullmq";
import { NotFoundException } from "@nestjs/common";
import { Job, Queue, UnrecoverableError } from "bullmq";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  classifyMarketplaceFailureFromUnknown,
  IntegrationsService,
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  MarketplaceRateLimitError,
  NotificationService,
  ONBOARDING_PHASES,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import {
  FullOnboardingResult,
  OnboardingOrchestratorService,
} from "../services/onboarding-orchestrator.service";
import { SyncCapacityService } from "../services/sync-capacity.service";
import {
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SYNC_CAPACITY_DELAY_MS,
  SYNC_CONTINUATION_CONFIG,
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import type { MarketplaceOnboardingJobData } from "../sync-job.types";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { ControlledRequeueError } from "../controlled-requeue.error";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.ONBOARDING_CORE, {
  concurrency: 2,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class MarketplaceOnboardingProcessor extends BaseSyncProcessor<MarketplaceOnboardingJobData> {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly onboardingOrchestratorService: OnboardingOrchestratorService,
    private readonly cacheService: CacheService,
    private readonly notificationService: NotificationService,
    private readonly syncCapacityService: SyncCapacityService,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    workerJobExecutionService: WorkerJobExecutionService,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_CORE)
    private readonly onboardingQueue: Queue,
  ) {
    super(MarketplaceOnboardingProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<MarketplaceOnboardingJobData>): Promise<void> {
    const { marketplaceAccountId, marketplace, strategy, dateFrom, dateTo } = job.data;
    const account = await this.marketplaceAccountService.findById(marketplaceAccountId);

    if (!account) {
      throw new NotFoundException(
        `MarketplaceAccount ${marketplaceAccountId} not found`,
      );
    }
    if (!account.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] Conta ${marketplaceAccountId} inativa ou aguardando ação; job ignorado`,
      );
      return;
    }

    const integration = this.integrationsService.resolve(marketplace);

    this.logger.log(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] Iniciando para conta ${marketplaceAccountId} (${marketplace}) — strategy: ${strategy}`,
    );
    await this.syncEventService.recordSafe({
      marketplaceAccountId,
      userId: account.userId,
      marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.FULL_SYNC,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      message: `Onboarding ${strategy} iniciado`,
    });

    const lease = await this.syncCapacityService.acquireHistoricalLease(
      marketplaceAccountId,
      SYNC_QUEUES.ONBOARDING_CORE,
    );
    if (!lease) {
      await this.onboardingQueue.add(
        SYNC_QUEUES.ONBOARDING_CORE,
        this.buildJobData(job.data, {
          rateLimitRetries: 0,
          transientRetries: 0,
        }),
        {
          jobId: `onboarding-capacity-${marketplaceAccountId}-${Date.now()}`,
          attempts: 1,
          delay: SYNC_CAPACITY_DELAY_MS.onboarding,
          removeOnComplete: 10,
          removeOnFail: 5,
        },
      );
      this.logger.warn(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] capacidade ocupada para conta ${marketplaceAccountId} — reagendando em ${SYNC_CAPACITY_DELAY_MS.onboarding}ms`,
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
        phase: SYNC_PHASES.FULL_SYNC,
        status: SYNC_EVENT_STATUSES.REQUEUED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: "Capacidade histórica ocupada para a conta",
        metadata: { delayMs: SYNC_CAPACITY_DELAY_MS.onboarding },
      });
      return;
    }

    const onboardingState = await this.onboardingStateService.getOrInitialize(
      marketplaceAccountId,
      marketplace,
    );
    await this.onboardingStateService.markRunning(marketplaceAccountId);

    this.logger.log(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] Resume phase=${onboardingState.currentPhase} ordersWindow=${onboardingState.ordersWindowIndex} itemsStatus=${onboardingState.itemsStatusIndex} itemsOffset=${onboardingState.itemsSearchOffset} multigetBatch=${onboardingState.itemsMultigetIndex} adsBatch=${onboardingState.adsHistoryBatchIndex} adsCampaignOffset=${onboardingState.adsHistoryCampaignOffset}`,
    );

    await this.marketplaceAccountService.updateSyncStatus(
      marketplaceAccountId,
      "syncing",
      0,
    );

    try {
      let fullSyncResult: FullOnboardingResult | null = null;
      if (strategy === "full") {
        const syncOverrides =
          dateFrom && dateTo ? { dateFrom, dateTo } : undefined;
        fullSyncResult = await this.onboardingOrchestratorService.runFullSync(
          job,
          account,
          integration,
          onboardingState,
          syncOverrides,
        );
      } else {
        await this.onboardingOrchestratorService.runIncrementalSync(account, integration);
      }

      if (fullSyncResult?.continuationRequested) {
        await this.onboardingQueue.add(
          SYNC_QUEUES.ONBOARDING_CORE,
          this.buildJobData(job.data, {
            rateLimitRetries: 0,
            transientRetries: 0,
          }),
          {
            jobId: `onboarding-continue-${marketplaceAccountId}-${Date.now()}`,
            attempts: 1,
            delay: fullSyncResult.continuationDelayMs ?? 0,
            removeOnComplete: 10,
            removeOnFail: 5,
          },
        );
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] Continuação agendada para conta ${marketplaceAccountId} phase=${fullSyncResult.continuationPhase} delayMs=${fullSyncResult.continuationDelayMs ?? 0}`,
        );
        await this.syncEventService.recordSafe({
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          eventType: SYNC_EVENT_TYPES.CONTINUATION_SCHEDULED,
          phase: fullSyncResult.continuationPhase,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          metadata: { delayMs: fullSyncResult.continuationDelayMs ?? 0 },
        });
        return;
      }

      if (!fullSyncResult?.shipmentsQueued) {
        await this.onboardingStateService.markCompleted(marketplaceAccountId);
      }
      await this.marketplaceAccountService.updateSyncStatus(
        marketplaceAccountId,
        "completed",
        100,
      );
      await this.cacheService.delPattern(`dashboard:${account.userId}:*`);
      await this.cacheService.delPattern(`ads:${account.userId}:*`);

      await this.notificationService.createOnce(
        account.userId,
        "SYNC_COMPLETED",
        "Sincronização concluída",
        `Seus dados do ${marketplace.replace("_", " ")} foram importados com sucesso.`,
        `sync-completed:${marketplaceAccountId}:${String(job.id)}`,
        { marketplace, marketplaceAccountId, actionUrl: "/dashboard" },
      );

      if (fullSyncResult?.shipmentsQueued) {
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] Core concluído para conta ${marketplaceAccountId} — histórico de fretes seguirá em background`,
        );
      } else {
        this.logger.log(
          `[${SYNC_QUEUES.ONBOARDING_CORE}] Concluído para conta ${marketplaceAccountId}`,
        );
      }
      await this.syncEventService.recordSafe({
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: fullSyncResult?.shipmentsQueued
          ? ONBOARDING_PHASES.SHIPMENTS_HISTORY
          : ONBOARDING_PHASES.DONE,
        status:
          fullSyncResult?.shipmentsQueued || fullSyncResult?.hadPartialFailures
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message:
          fullSyncResult?.shipmentsQueued
            ? "Core onboarding concluído; histórico de fretes segue em background"
            : fullSyncResult?.hadPartialFailures
              ? "Onboarding concluído com pendências unitárias em fila manual"
              : "Onboarding concluído",
      });
      await this.failureReporter.resolveManualFailureIfPresent(
        job.data.manualFailureId,
        "Onboarding reprocessado manualmente com sucesso",
      );
    } catch (error) {
      if (error instanceof MarketplaceRateLimitError) {
        await this.handleRateLimit(account.userId, job.data, error);
        throw new ControlledRequeueError(
          `Rate limit reagendado para conta ${marketplaceAccountId}`,
        );
      }

      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId: account.userId,
          marketplace,
          source: "onboarding",
          queueName: SYNC_QUEUES.ONBOARDING_CORE,
          phase: onboardingState.currentPhase,
          error,
        })
      ) {
        return;
      }

      const transientFailure = classifyMarketplaceFailureFromUnknown(marketplace, error);
      if (transientFailure.retryable && transientFailure.category === "transient") {
        const requeued = await this.handleTransientProviderFailure(
          job,
          account.userId,
          job.data,
          transientFailure.errorMessage,
        );
        if (requeued) {
          return;
        }
      }

      await this.marketplaceAccountService.updateSyncStatus(
        marketplaceAccountId,
        "error",
        0,
      );
      await this.notificationService.create(
        account.userId,
        "SYNC_FAILED",
        "Falha na sincronização",
        `Ocorreu um erro ao importar seus dados do ${marketplace.replace("_", " ")}. Tente reconectar.`,
        { marketplace, marketplaceAccountId },
      );
      await this.syncEventService.recordSafe({
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: SYNC_EVENT_TYPES.JOB_FAILED,
        phase: onboardingState.currentPhase,
        status: SYNC_EVENT_STATUSES.FAILED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: error instanceof Error ? error.message : String(error),
      });
      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId: account.userId,
        marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        phase: onboardingState.currentPhase,
        error,
      });
      throw error;
    } finally {
      await this.syncCapacityService.release(lease);
    }
  }

  private async handleRateLimit(
    userId: string,
    jobData: MarketplaceOnboardingJobData,
    error: MarketplaceRateLimitError,
  ): Promise<void> {
    const { marketplaceAccountId, marketplace } = jobData;
    const maxRateLimitRetries = 3;
    const retryDelayMs = 30 * 60 * 1000;
    const latestState = await this.onboardingStateService.findByMarketplaceAccountId(
      marketplaceAccountId,
    );
    const currentPhase = latestState?.currentPhase ?? ONBOARDING_PHASES.ORDERS;
    const retries = (latestState?.rateLimitRetries ?? 0) + 1;

    if (retries > maxRateLimitRetries) {
      this.logger.error(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] Rate limit persistente após ${maxRateLimitRetries} reagendamentos para conta ${marketplaceAccountId} — exige reativação manual`,
      );
      await this.marketplaceAccountService.updateSyncStatus(
        marketplaceAccountId,
        "error",
        0,
      );
      await this.notificationService.create(
        userId,
        "SYNC_FAILED",
        "Sincronização bloqueada por rate limit",
        "O Mercado Livre bloqueou repetidamente a importação de dados. Entre em contato com o suporte para reativar a sincronização manualmente, contato@orbmetrics.example.",
        { marketplace, marketplaceAccountId },
      );
      throw new UnrecoverableError(
        `Rate limit persistente após ${maxRateLimitRetries} tentativas para conta ${marketplaceAccountId}`,
      );
    }

    this.logger.warn(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] Rate limit exausto para conta ${marketplaceAccountId} na fase ${currentPhase} — reagendando em 30min (tentativa ${retries}/${maxRateLimitRetries})`,
    );
    await this.onboardingStateService.markWaitingRetry(
      marketplaceAccountId,
      currentPhase,
      error.message,
      retries,
    );
    await this.marketplaceAccountService.updateSyncStatus(
      marketplaceAccountId,
      "pending",
      0,
    );
    await this.onboardingQueue.add(
      SYNC_QUEUES.ONBOARDING_CORE,
      this.buildJobData(jobData, {
        rateLimitRetries: retries,
        transientRetries: 0,
      }),
      {
        jobId: `onboarding-ratelimit-${marketplaceAccountId}-${Date.now()}`,
        attempts: 1,
        delay: retryDelayMs,
        removeOnComplete: 10,
        removeOnFail: 5,
      },
    );
    await this.syncEventService.recordSafe({
      marketplaceAccountId,
      userId,
      marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
      phase: currentPhase,
      status: SYNC_EVENT_STATUSES.REQUEUED,
      attempt: retries,
      message: error.message,
      metadata: { delayMs: retryDelayMs },
    });
  }

  private async handleTransientProviderFailure(
    job: Job<MarketplaceOnboardingJobData>,
    userId: string,
    jobData: MarketplaceOnboardingJobData,
    errorMessage: string,
  ): Promise<boolean> {
    const { marketplaceAccountId, marketplace } = jobData;
    const maxTransientRetries = 8;
    const latestState = await this.onboardingStateService.findByMarketplaceAccountId(
      marketplaceAccountId,
    );
    const currentPhase = latestState?.currentPhase ?? ONBOARDING_PHASES.ORDERS;
    const retries = (job.data.transientRetries ?? 0) + 1;

    if (retries > maxTransientRetries) {
      this.logger.error(
        `[${SYNC_QUEUES.ONBOARDING_CORE}] Falha transitória persistente após ${maxTransientRetries} requeues para conta ${marketplaceAccountId} na fase ${currentPhase}`,
      );
      return false;
    }

    const delayMs = this.getTransientRetryDelayMs(currentPhase);
    this.logger.warn(
      `[${SYNC_QUEUES.ONBOARDING_CORE}] Falha transitória na fase ${currentPhase} para conta ${marketplaceAccountId} — reagendando em ${delayMs}ms (tentativa ${retries}/${maxTransientRetries})`,
    );
    await this.onboardingStateService.checkpoint(marketplaceAccountId, {
      status: "waiting_retry",
      currentPhase,
      lastErrorPhase: currentPhase,
      lastErrorMessage: errorMessage,
    });
    await this.marketplaceAccountService.updateSyncStatus(
      marketplaceAccountId,
      "pending",
      0,
    );
    await this.onboardingQueue.add(
      SYNC_QUEUES.ONBOARDING_CORE,
      this.buildJobData(jobData, {
        rateLimitRetries: latestState?.rateLimitRetries ?? 0,
        transientRetries: retries,
      }),
      {
        jobId: `onboarding-transient-${marketplaceAccountId}-${Date.now()}`,
        attempts: 1,
        delay: delayMs,
        removeOnComplete: 10,
        removeOnFail: 5,
      },
    );
    await this.syncEventService.recordSafe({
      marketplaceAccountId,
      userId,
      marketplace,
      source: "onboarding",
      queueName: SYNC_QUEUES.ONBOARDING_CORE,
      eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
      phase: currentPhase,
      status: SYNC_EVENT_STATUSES.REQUEUED,
      attempt: retries,
      message: errorMessage,
      metadata: { delayMs, retryKind: "transient_provider" },
    });
    return true;
  }

  private buildJobData(
    jobData: MarketplaceOnboardingJobData,
    overrides?: Partial<MarketplaceOnboardingJobData>,
  ): MarketplaceOnboardingJobData {
    return {
      marketplaceAccountId: jobData.marketplaceAccountId,
      marketplace: jobData.marketplace,
      strategy: jobData.strategy,
      rateLimitRetries: jobData.rateLimitRetries,
      transientRetries: jobData.transientRetries,
      manualFailureId: jobData.manualFailureId,
      dateFrom: jobData.dateFrom,
      dateTo: jobData.dateTo,
      ...overrides,
    };
  }

  private getTransientRetryDelayMs(currentPhase: string): number {
    if (currentPhase === ONBOARDING_PHASES.ITEMS_SEARCH) {
      return SYNC_CONTINUATION_CONFIG.itemsSearchDelayMs;
    }
    if (currentPhase === ONBOARDING_PHASES.ITEMS_MULTIGET) {
      return SYNC_CONTINUATION_CONFIG.itemsMultigetDelayMs;
    }
    return SYNC_CAPACITY_DELAY_MS.onboarding;
  }
}
