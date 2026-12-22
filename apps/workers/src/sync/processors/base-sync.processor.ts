import { Logger } from "@nestjs/common";
import { OnWorkerEvent, WorkerHost } from "@nestjs/bullmq";
import { MarketplaceAccount } from "@prisma/client";
import { Job } from "bullmq";
import * as Sentry from "@sentry/nestjs";
import {
  MarketplaceAccountRepository,
  MarketplaceRateLimitError,
  ShippingCostOrderPendingError,
  SyncEventService,
  TokenHealthService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { ControlledRequeueError } from "../controlled-requeue.error";
import { WebPushTransientError } from "../web-push-transient.error";

type SyncEventPayload = Parameters<SyncEventService["recordSafe"]>[0];

export abstract class BaseSyncProcessor<TJobData> extends WorkerHost {
  protected readonly logger: Logger;
  private readonly activeJobs = new Map<string, Job<TJobData>>();

  protected constructor(
    private readonly processorContext: string,
    private readonly workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super();
    this.logger = new Logger(processorContext);
  }

  updateConcurrency(n: number): void {
    this.worker.concurrency = n;
  }

  @OnWorkerEvent("active")
  async onJobActive(job: Job<TJobData>): Promise<void> {
    this.activeJobs.set(this.jobExecutionKey(job), job);
    await this.workerJobExecutionService.recordStartedSafe(
      job,
      this.processorContext,
    );
  }

  @OnWorkerEvent("completed")
  async onJobCompleted(job: Job<TJobData>): Promise<void> {
    this.activeJobs.delete(this.jobExecutionKey(job));
    await this.workerJobExecutionService.recordFinishedSafe(
      job,
      this.processorContext,
      "completed",
    );
  }

  @OnWorkerEvent("failed")
  async onJobFailed(
    job: Job<TJobData> | undefined,
    error: Error,
  ): Promise<void> {
    const isControlledError =
      error instanceof MarketplaceRateLimitError ||
      error instanceof ShippingCostOrderPendingError ||
      error instanceof ControlledRequeueError ||
      error instanceof WebPushTransientError;

    if (!job) {
      // Sem Job não existe attempts/configuredAttempts para provar que haverá
      // retry. Silenciar aqui apagaria falhas do próprio WorkerHost.
      if (!isControlledError) {
        this.captureOperationalException(error);
      }
      return;
    }

    this.activeJobs.delete(this.jobExecutionKey(job));
    const attempt = Math.max(
      1,
      job.attemptsStarted || job.attemptsMade + 1 || 1,
    );
    const configuredAttempts =
      typeof job.opts.attempts === "number" && job.opts.attempts > 0
        ? job.opts.attempts
        : 1;
    const shouldCaptureException =
      !isControlledError &&
      (attempt >= configuredAttempts || this.isExplicitlyNonRetryable(error));
    if (shouldCaptureException) {
      this.captureOperationalException(error, job, attempt, configuredAttempts);
    }

    await this.workerJobExecutionService.recordFinishedSafe(
      job,
      this.processorContext,
      "failed",
      error,
    );
  }

  @OnWorkerEvent("stalled")
  async onJobStalled(jobId: string): Promise<void> {
    const job = [...this.activeJobs.values()].find(
      (candidate) => String(candidate.id) === String(jobId),
    );
    if (!job) {
      this.logger.warn(`BullMQ marcou job ${jobId} como stalled`);
      return;
    }

    this.activeJobs.delete(this.jobExecutionKey(job));
    await this.workerJobExecutionService.markStalledSafe(
      job,
      this.processorContext,
    );
  }

  protected recordEvent(
    syncEventService: SyncEventService,
    payload: SyncEventPayload,
  ): Promise<void> {
    return syncEventService.recordSafe(payload);
  }

  protected async loadValidAccount(
    marketplaceAccountId: string,
    tokenHealthService: TokenHealthService,
    accountRepository: MarketplaceAccountRepository,
  ): Promise<MarketplaceAccount | null> {
    const account = await accountRepository.findById(marketplaceAccountId);
    if (!account?.isActive || account.actionRequiredReason) {
      this.logger.debug(
        `Job ignorado: conta ${marketplaceAccountId} inativa ou aguardando ação do lojista`,
      );
      return null;
    }

    await tokenHealthService.checkHealth(marketplaceAccountId);
    const refreshedAccount =
      await accountRepository.findById(marketplaceAccountId);
    if (
      !refreshedAccount?.isActive ||
      refreshedAccount.actionRequiredReason !== null ||
      refreshedAccount.tokenStatus === "invalid"
    ) {
      this.logger.warn(
        `Job ignorado: conta ${marketplaceAccountId} inativa ou com token inválido`,
      );
      return null;
    }

    return refreshedAccount;
  }

  protected captureOperationalException(
    error: Error,
    job?: Job<TJobData>,
    attempt = 1,
    configuredAttempts = 1,
  ): void {
    if (!job) {
      Sentry.captureException(error);
      return;
    }

    Sentry.withScope((scope) => {
      scope.setTags({
        queue: job.queueName,
        jobName: job.name,
        processor: this.processorContext,
        phase: this.resolveJobPhase(job.data),
        classification: this.resolveErrorClassification(error),
        attempt: String(attempt),
        finalAttempt: String(attempt >= configuredAttempts),
      });
      scope.setContext("bullmq", {
        jobId: String(job.id),
        attempt,
        configuredAttempts,
      });
      Sentry.captureException(error);
    });
  }

  private jobExecutionKey(job: Job<TJobData>): string {
    return `${String(job.id)}:${Math.max(
      1,
      job.attemptsStarted || job.attemptsMade || 1,
    )}`;
  }

  private resolveJobPhase(data: TJobData): string {
    if (!data || typeof data !== "object") return "job";
    const phase =
      Reflect.get(data, "phase") ??
      Reflect.get(data, "stage") ??
      Reflect.get(data, "topic") ??
      Reflect.get(data, "source");
    return typeof phase === "string" && /^[a-z0-9_.-]{1,64}$/i.test(phase)
      ? phase
      : "job";
  }

  private resolveErrorClassification(error: Error): string {
    const code = Reflect.get(error, "code");
    if (typeof code === "string" && /^[A-Z0-9_]{1,64}$/i.test(code)) {
      return code.toLowerCase();
    }
    return error.name.replace(/Error$/, "").toLowerCase() || "unknown";
  }

  private isExplicitlyNonRetryable(error: Error): boolean {
    try {
      return Reflect.get(error, "retryable") === false;
    } catch {
      return false;
    }
  }
}
