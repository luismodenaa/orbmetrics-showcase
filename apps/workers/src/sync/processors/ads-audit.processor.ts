import { InjectQueue, Processor } from "@nestjs/bullmq";
import { Job, Queue } from "bullmq";
import {
  MarketplaceAccountRepository,
  MlRateLimitError,
  SYNC_QUEUES,
  SyncEventService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { AdsAuditResult, AdsSyncService } from "../services/ads-sync.service";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";
import { SyncCapacityLease, SyncCapacityService } from "../services/sync-capacity.service";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import {
  SYNC_CAPACITY_DELAY_MS,
  SYNC_CAPACITY_JITTER_MS,
  SYNC_CONTINUATION_CONFIG,
  SYNC_QUEUE_BACKOFF_MS,
  SYNC_WORKER_LOCK_DURATION_MS,
} from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import type { AdsAuditJobData, AdsAuditStage } from "../sync-job.types";

const ADS_AUDIT_DATABASE_RETRY_LIMIT = 3;

@Processor(SYNC_QUEUES.ADS_AUDIT, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class AdsAuditProcessor extends BaseSyncProcessor<AdsAuditJobData> {
  constructor(
    private readonly adsSyncService: AdsSyncService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly syncCapacityService: SyncCapacityService,
    workerJobExecutionService: WorkerJobExecutionService,
    @InjectQueue(SYNC_QUEUES.ADS_AUDIT)
    private readonly adsAuditQueue: Queue,
  ) {
    super(AdsAuditProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<AdsAuditJobData>): Promise<void> {
    const account = await this.accountRepository.findById(
      job.data.marketplaceAccountId,
    );
    if (!account?.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `ads-audit skipped: inactive account ${job.data.marketplaceAccountId}`,
      );
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: job.data.marketplace,
      source: "ads_audit",
      queueName: SYNC_QUEUES.ADS_AUDIT,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: SYNC_PHASES.ADS_AUDIT,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: buildSyncMetadata({
        targetDateKey: job.data.targetDateKey,
        stage: job.data.stage,
        campaignOffset: job.data.campaignOffset,
        itemOffset: job.data.itemOffset,
      }),
    });

    const accountLease = await this.syncCapacityService.acquireHistoricalLease(
      job.data.marketplaceAccountId,
      SYNC_QUEUES.ADS_AUDIT,
    );
    if (!accountLease) {
      const delayMs = SYNC_CAPACITY_DELAY_MS.adsAuditDomain;
      await this.enqueueAuditJob(
        this.nextRequeueData(job.data),
        delayMs,
        "capacity",
      );
      await this.recordRequeue(job, "Capacidade histórica ocupada para a conta", delayMs);
      return;
    }

    let domainLease: SyncCapacityLease | null = null;
    try {
      domainLease = await this.syncCapacityService.acquireDomainLease(
        "ads_audit",
        `${SYNC_QUEUES.ADS_AUDIT}:${job.data.marketplaceAccountId}`,
      );
      if (!domainLease) {
        const delayMs = this.withAccountJitter(
          SYNC_CAPACITY_DELAY_MS.adsAuditDomain,
          job.data.marketplaceAccountId,
          SYNC_CAPACITY_JITTER_MS.adsAuditDomain,
        );
        await this.enqueueAuditJob(
          this.nextRequeueData(job.data),
          delayMs,
          "domain",
        );
        await this.recordRequeue(job, "Capacidade global de ads_audit ocupada", delayMs);
        return;
      }

      const result = await this.adsSyncService.auditSnapshots(
        job.data.marketplaceAccountId,
        job.data.marketplace,
        {
          targetDateKey: job.data.targetDateKey,
          stage: job.data.stage,
          campaignOffset: job.data.campaignOffset,
          itemOffset: job.data.itemOffset,
          jobId: String(job.id),
          manualFailureId: job.data.manualFailureId,
          auditRunId: job.data.auditRunId,
        },
      );

      await this.enqueueFollowUps(job.data, result);
      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_audit",
        queueName: SYNC_QUEUES.ADS_AUDIT,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: SYNC_PHASES.ADS_AUDIT,
        status:
          result.campaignRepairNeeded ||
          result.itemRepairNeeded ||
          result.nextCampaignOffset !== undefined ||
          result.nextItemOffset !== undefined
            ? SYNC_EVENT_STATUSES.PARTIAL
            : SYNC_EVENT_STATUSES.COMPLETED,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        metadata: buildSyncMetadata({
          targetDateKey: result.targetDateKey,
          stage: result.stage,
          status: result.status,
          campaignRows: result.campaignRows,
          itemRows: result.itemRows,
          campaignRepairNeeded: result.campaignRepairNeeded,
          itemRepairNeeded: result.itemRepairNeeded,
          nextCampaignOffset: result.nextCampaignOffset,
          nextItemOffset: result.nextItemOffset,
          differences: result.differences,
          auditRunId: result.auditRunId,
        }),
      });
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        await this.enqueueAuditJob(
          {
            ...job.data,
            auditRunId: this.readAdsAuditRunId(err) ?? job.data.auditRunId,
            requeueSequence: (job.data.requeueSequence ?? 0) + 1,
          },
          SYNC_QUEUE_BACKOFF_MS.adsAudit,
          "rate-limit",
        );
        this.logger.warn(
          `[${SYNC_QUEUES.ADS_AUDIT}] [rate-limit] job reagendado para conta ${job.data.marketplaceAccountId} em ${SYNC_QUEUE_BACKOFF_MS.adsAudit}ms`,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId: job.data.marketplaceAccountId,
          marketplace: job.data.marketplace,
          source: "ads_audit",
          queueName: SYNC_QUEUES.ADS_AUDIT,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: SYNC_PHASES.ADS_AUDIT,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: err.message,
          metadata: buildSyncMetadata({
            delayMs: SYNC_QUEUE_BACKOFF_MS.adsAudit,
            targetDateKey: job.data.targetDateKey,
            stage: job.data.stage,
          }),
        });
        return;
      }

      const transientRetries = job.data.transientRetries ?? 0;
      const durableRetryCount =
        this.readAdsAuditRetryCount(err) ?? transientRetries + 1;
      if (this.isTransientTransportError(err) && durableRetryCount <= 3) {
        const delayMs =
          SYNC_QUEUE_BACKOFF_MS.adsAudit * durableRetryCount +
          this.withAccountJitter(
            0,
            job.data.marketplaceAccountId,
            SYNC_CAPACITY_JITTER_MS.adsAuditDomain,
          );
        await this.enqueueAuditJob(
          {
            ...job.data,
            auditRunId: this.readAdsAuditRunId(err) ?? job.data.auditRunId,
            transientRetries: durableRetryCount,
            requeueSequence: (job.data.requeueSequence ?? 0) + 1,
          },
          delayMs,
          `transient-${durableRetryCount}`,
        );
        await this.recordRequeue(
          job,
          "Falha transitória de transporte na auditoria de Ads",
          delayMs,
        );
        return;
      }

      const databaseRetries = (job.data.databaseRetries ?? 0) + 1;
      if (
        this.isRetryablePrismaTransactionError(err) &&
        databaseRetries <= ADS_AUDIT_DATABASE_RETRY_LIMIT
      ) {
        const delayMs =
          SYNC_QUEUE_BACKOFF_MS.adsAudit * databaseRetries +
          this.withAccountJitter(
            0,
            job.data.marketplaceAccountId,
            SYNC_CAPACITY_JITTER_MS.adsAuditDomain,
          );
        await this.enqueueAuditJob(
          {
            ...job.data,
            auditRunId: this.readAdsAuditRunId(err) ?? job.data.auditRunId,
            databaseRetries,
            requeueSequence: (job.data.requeueSequence ?? 0) + 1,
          },
          delayMs,
          `database-${databaseRetries}`,
        );
        await this.recordRequeue(
          job,
          `Transação Prisma P2028 na auditoria de Ads (tentativa ${databaseRetries}/${ADS_AUDIT_DATABASE_RETRY_LIMIT})`,
          delayMs,
        );
        return;
      }

      await this.adsSyncService.markAuditRunFailed(
        this.readAdsAuditRunId(err) ?? job.data.auditRunId,
      );

      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId: account.id,
          userId: account.userId,
          marketplace: account.marketplace,
          source: "ads_audit",
          queueName: SYNC_QUEUES.ADS_AUDIT,
          phase: SYNC_PHASES.ADS_AUDIT,
          error: err,
        })
      ) {
        return;
      }

      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId: job.data.marketplaceAccountId,
        marketplace: job.data.marketplace,
        source: "ads_audit",
        queueName: SYNC_QUEUES.ADS_AUDIT,
        phase: SYNC_PHASES.ADS_AUDIT,
        error: err,
      });
      throw err;
    } finally {
      await this.syncCapacityService.release(domainLease);
      await this.syncCapacityService.release(accountLease);
    }
  }

  private async enqueueFollowUps(
    base: AdsAuditJobData,
    result: AdsAuditResult,
  ): Promise<void> {
    const continuationBase = {
      ...base,
      auditRunId: result.auditRunId ?? base.auditRunId,
      requeueSequence: (base.requeueSequence ?? 0) + 1,
    };
    if (result.campaignRepairNeeded) {
      await this.enqueueAuditJob(
        { ...continuationBase, stage: "campaign_repair", campaignOffset: 0, itemOffset: undefined },
        0,
        "campaign-repair",
      );
    }
    if (result.itemRepairNeeded) {
      await this.enqueueAuditJob(
        { ...continuationBase, stage: "item_repair", itemOffset: 0, campaignOffset: undefined },
        0,
        "item-repair",
      );
    }
    if (result.nextCampaignOffset !== undefined) {
      await this.enqueueContinuation(continuationBase, "campaign_repair", result.nextCampaignOffset);
    }
    if (result.nextItemOffset !== undefined) {
      await this.enqueueContinuation(continuationBase, "item_repair", result.nextItemOffset);
    }
  }

  private async enqueueContinuation(
    base: AdsAuditJobData,
    stage: AdsAuditStage,
    offset: number,
  ): Promise<void> {
    const delayMs = this.withAccountJitter(
      SYNC_CONTINUATION_CONFIG.adsAuditContinuationDelayMs,
      base.marketplaceAccountId,
      SYNC_CAPACITY_JITTER_MS.adsAuditDomain,
    );
    await this.enqueueAuditJob(
      {
        ...base,
        stage,
        campaignOffset: stage === "campaign_repair" ? offset : undefined,
        itemOffset: stage === "item_repair" ? offset : undefined,
      },
      delayMs,
      "continue",
    );
  }

  private async enqueueAuditJob(
    data: AdsAuditJobData,
    delayMs: number,
    reason: string,
  ): Promise<void> {
    await this.adsAuditQueue.add(SYNC_QUEUES.ADS_AUDIT, data, {
      jobId: [
        "ads-audit",
        reason,
        data.targetDateKey,
        data.stage,
        data.marketplaceAccountId,
        data.campaignOffset ?? data.itemOffset ?? 0,
        data.auditRunId ?? "scope",
        data.requeueSequence ?? 0,
      ].join("-"),
      attempts: 1,
      delay: delayMs,
      removeOnComplete: true,
      removeOnFail: false,
    });
  }

  private async recordRequeue(
    job: Job<AdsAuditJobData>,
    message: string,
    delayMs: number,
  ): Promise<void> {
    this.logger.warn(
      `[${SYNC_QUEUES.ADS_AUDIT}] ${message} — reagendando em ${delayMs}ms`,
    );
    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId: job.data.marketplaceAccountId,
      marketplace: job.data.marketplace,
      source: "ads_audit",
      queueName: SYNC_QUEUES.ADS_AUDIT,
      eventType: SYNC_EVENT_TYPES.JOB_REQUEUED,
      phase: SYNC_PHASES.ADS_AUDIT,
      status: SYNC_EVENT_STATUSES.REQUEUED,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      message,
      metadata: buildSyncMetadata({
        delayMs,
        targetDateKey: job.data.targetDateKey,
        stage: job.data.stage,
      }),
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

  private isTransientTransportError(error: unknown): boolean {
    const visited = new Set<object>();
    let current: unknown = error;
    for (let depth = 0; depth < 8; depth += 1) {
      if (!current || typeof current !== "object" || visited.has(current)) {
        return false;
      }
      visited.add(current);
      const code = Reflect.get(current, "code");
      if (
        typeof code === "string" &&
        [
          "ECONNRESET",
          "ECONNABORTED",
          "ETIMEDOUT",
          "ERR_NETWORK",
          "ERR_RESPONSE_ABORTED",
          "ERR_STREAM_PREMATURE_CLOSE",
        ].includes(code.toUpperCase())
      ) {
        return true;
      }
      const message = Reflect.get(current, "message");
      if (
        typeof message === "string" &&
        /socket hang up|response aborted|premature close/i.test(message)
      ) {
        return true;
      }
      current = Reflect.get(current, "cause");
    }
    return false;
  }

  private isRetryablePrismaTransactionError(error: unknown): boolean {
    const visited = new Set<object>();
    let current: unknown = error;
    for (let depth = 0; depth < 8; depth += 1) {
      if (!current || typeof current !== "object" || visited.has(current)) {
        return false;
      }
      visited.add(current);
      if (Reflect.get(current, "code") === "P2028") return true;
      current = Reflect.get(current, "cause");
    }
    return false;
  }

  private readAdsAuditRunId(error: unknown): string | undefined {
    if (!error || typeof error !== "object") return undefined;
    const runId = Reflect.get(error, "adsAuditRunId");
    return typeof runId === "string" ? runId : undefined;
  }

  private readAdsAuditRetryCount(error: unknown): number | undefined {
    if (!error || typeof error !== "object") return undefined;
    const retryCount = Reflect.get(error, "adsAuditRetryCount");
    return typeof retryCount === "number" ? retryCount : undefined;
  }

  private nextRequeueData(data: AdsAuditJobData): AdsAuditJobData {
    return {
      ...data,
      requeueSequence: (data.requeueSequence ?? 0) + 1,
    };
  }
}
