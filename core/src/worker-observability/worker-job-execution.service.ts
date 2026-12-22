import { Injectable, Logger } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { Job } from "bullmq";
import { emitPosthogLog } from "../observability/posthog-otel-logs";
import { runtimeInstanceId } from "../observability/runtime-instance";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "../observability/observability-sanitizer";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  observabilityExpiration,
  readPositiveIntegerEnv,
} from "../observability/observability-retention";
import { WorkerJobExecutionRepository } from "./worker-job-execution.repository";
import { WorkerJobExecutionAdminFilters } from "./worker-job-execution.types";

const SAFE_METADATA_KEYS = [
  "schedulerName",
  "requestId",
  "parentJobId",
  "topic",
  "slot",
  "mode",
  "strategy",
  "dateFrom",
  "dateTo",
  "daysBack",
  "passesRemaining",
] as const;

@Injectable()
export class WorkerJobExecutionService {
  private readonly logger = new Logger(WorkerJobExecutionService.name);
  private readonly maxConcurrentWrites = readPositiveIntegerEnv(
    "WORKER_OBSERVABILITY_MAX_CONCURRENT_WRITES",
    10,
  );
  private readonly maxPendingWrites = readPositiveIntegerEnv(
    "WORKER_OBSERVABILITY_MAX_PENDING_WRITES",
    1_000,
  );
  private activeWrites = 0;
  private droppedWrites = 0;
  private readonly pendingWrites: PendingWrite[] = [];

  constructor(private readonly repository: WorkerJobExecutionRepository) {}

  async recordStartedSafe(
    job: Job<unknown>,
    source: string,
  ): Promise<void> {
    const context = this.buildContext(job, source);
    return this.enqueueWrite("started", "normal", async () => {
      try {
        await this.repository.start(context);
        this.emitLifecycleLog("info", "worker_job_started", context);
      } catch (error) {
        this.logger.warn(
          `Falha ao registrar início de job queue=${context.queueName} jobId=${context.jobId}: ${String(error)}`,
        );
      }
    });
  }

  async recordFinishedSafe(
    job: Job<unknown>,
    source: string,
    status: "completed" | "failed",
    error?: Error,
  ): Promise<void> {
    const context = this.buildContext(job, source);
    const finishedAt = new Date();
    const durationMs = Math.max(
      0,
      finishedAt.getTime() - context.startedAt.getTime(),
    );
    const errorMessage = error
      ? sanitizeObservabilityText(error.message, 2_000)
      : null;

    const finishedContext = {
      ...context,
      status,
      finishedAt,
      durationMs,
      errorType: error?.name ?? null,
      errorMessage,
      errorStack: error?.stack
        ? sanitizeObservabilityText(error.stack, 12_000)
        : null,
    };
    return this.enqueueWrite(status, "terminal", async () => {
      try {
        await this.repository.finish(finishedContext);
        this.emitLifecycleLog(
          status === "failed" ? "error" : "info",
          `worker_job_${status}`,
          {
            ...context,
            durationMs,
            errorType: error?.name,
          },
        );
      } catch (persistError) {
        this.logger.warn(
          `Falha ao finalizar registro de job queue=${context.queueName} jobId=${context.jobId}: ${String(persistError)}`,
        );
      }
    });
  }

  async markStalledSafe(
    job: Job<unknown>,
    source: string,
  ): Promise<void> {
    const context = this.buildContext(job, source);
    const finishedAt = new Date();
    return this.enqueueWrite("stalled", "terminal", async () => {
      try {
        await this.repository.finish({
          ...context,
          status: "stalled",
          finishedAt,
          durationMs: Math.max(
            0,
            finishedAt.getTime() - context.startedAt.getTime(),
          ),
          errorType: "BullMqStalledJob",
          errorMessage: "BullMQ marcou a execução como stalled",
        });
        this.emitLifecycleLog("warn", "worker_job_stalled", context);
      } catch (error) {
        this.logger.warn(
          `Falha ao registrar stalled queue=${context.queueName} jobId=${context.jobId}: ${String(error)}`,
        );
      }
    });
  }

  findForAdmin(
    filters: WorkerJobExecutionAdminFilters,
    page = 1,
    pageSize = 50,
  ) {
    return this.repository.findForAdmin(filters, page, pageSize);
  }

  countForAdmin(filters: WorkerJobExecutionAdminFilters): Promise<number> {
    return this.repository.countForAdmin(filters);
  }

  summarizeStatuses(filters: WorkerJobExecutionAdminFilters) {
    return this.repository.summarizeStatuses(filters);
  }

  async recoverStaleRunning(
    staleAfterMs: number,
    batchSize = 500,
  ): Promise<{ staleJobExecutionsRecovered: number }> {
    const before = new Date(Date.now() - staleAfterMs);
    const finishedAt = new Date();
    let staleJobExecutionsRecovered = 0;

    while (true) {
      const executions = await this.repository.findStaleRunning(before, batchSize);
      if (executions.length === 0) break;

      for (const execution of executions) {
        const recovered = await this.repository.markStalled(
          execution.id,
          finishedAt,
          Math.max(0, finishedAt.getTime() - execution.startedAt.getTime()),
        );
        if (recovered) staleJobExecutionsRecovered += 1;
      }
      if (executions.length < batchSize) break;
    }

    return { staleJobExecutionsRecovered };
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    jobExecutionsDeleted: number;
    jobPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let jobExecutionsDeleted = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) break;
      jobExecutionsDeleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) break;
    }

    return {
      jobExecutionsDeleted,
      jobPurgeLimitReached: batches === maxBatches,
    };
  }

  private buildContext(job: Job<unknown>, source: string) {
    const data = isRecord(job.data) ? job.data : {};
    const startedAt =
      typeof job.processedOn === "number" ? new Date(job.processedOn) : new Date();
    const marketplace = this.marketplaceFrom(data.marketplace);
    const metadata = Object.fromEntries(
      SAFE_METADATA_KEYS.flatMap((key) =>
        data[key] === undefined ? [] : [[key, data[key]]],
      ),
    );

    return {
      queueName: job.queueName,
      jobId: String(job.id),
      jobName: job.name,
      attempt: Math.max(1, job.attemptsStarted || job.attemptsMade || 1),
      marketplaceAccountId:
        typeof data.marketplaceAccountId === "string"
          ? data.marketplaceAccountId
          : null,
      marketplace,
      source,
      phase: this.firstString(data, ["phase", "mode", "strategy"]),
      workerInstanceId: runtimeInstanceId(),
      serviceVersion:
        process.env.APP_VERSION?.trim() ||
        process.env.npm_package_version?.trim() ||
        null,
      traceId:
        typeof data.traceId === "string"
          ? sanitizeObservabilityText(data.traceId, 200)
          : null,
      spanId: null,
      metadata: toSanitizedJson(metadata),
      startedAt,
      expiresAt: observabilityExpiration(
        "JOB_EXECUTION_RETENTION_DAYS",
        OBSERVABILITY_RETENTION_DEFAULTS.jobExecutionsDays,
        startedAt,
      ),
    };
  }

  private enqueueWrite(
    kind: string,
    priority: PendingWrite["priority"],
    operation: () => Promise<void>,
  ): Promise<void> {
    if (this.activeWrites < this.maxConcurrentWrites) {
      return this.executeWrite(operation);
    }

    if (this.pendingWrites.length >= this.maxPendingWrites) {
      if (priority === "terminal") {
        const replaceIndex = this.pendingWrites.findIndex(
          (entry) => entry.priority === "normal",
        );
        if (replaceIndex >= 0) {
          const [dropped] = this.pendingWrites.splice(replaceIndex, 1);
          dropped.resolve();
          this.reportDroppedWrite("started");
        } else {
          this.reportDroppedWrite(kind);
          return Promise.resolve();
        }
      } else {
        this.reportDroppedWrite(kind);
        return Promise.resolve();
      }
    }

    return new Promise<void>((resolve) => {
      this.pendingWrites.push({ operation, priority, resolve });
    });
  }

  private async executeWrite(operation: () => Promise<void>): Promise<void> {
    this.activeWrites += 1;
    try {
      await operation();
    } catch (error) {
      this.logger.warn(
        `Falha inesperada no buffer de observabilidade: ${String(error)}`,
      );
    } finally {
      this.activeWrites -= 1;
      const next = this.pendingWrites.shift();
      if (next) {
        void this.executeWrite(next.operation).then(next.resolve);
      }
    }
  }

  private reportDroppedWrite(kind: string): void {
    this.droppedWrites += 1;
    if (this.droppedWrites === 1 || this.droppedWrites % 100 === 0) {
      this.logger.warn(
        `Buffer de observabilidade saturado; escrita ${kind} descartada total=${this.droppedWrites} active=${this.activeWrites} pending=${this.pendingWrites.length}`,
      );
      emitPosthogLog({
        loggerName: "orbmetrics.worker",
        eventName: "worker_observability_write_dropped",
        severity: "warn",
        body: "Escrita de observabilidade descartada por saturação",
        attributes: {
          event: "worker_observability_write_dropped",
          kind,
          droppedWrites: this.droppedWrites,
          activeWrites: this.activeWrites,
          pendingWrites: this.pendingWrites.length,
        },
      });
    }
  }

  private marketplaceFrom(value: unknown): Marketplace | null {
    return typeof value === "string" &&
      Object.values(Marketplace).includes(value as Marketplace)
      ? (value as Marketplace)
      : null;
  }

  private firstString(
    data: Record<string, unknown>,
    keys: string[],
  ): string | null {
    for (const key of keys) {
      if (typeof data[key] === "string" && data[key].trim()) {
        return sanitizeObservabilityText(data[key], 200);
      }
    }
    return null;
  }

  private emitLifecycleLog(
    severity: "info" | "warn" | "error",
    eventName: string,
    context: Record<string, unknown>,
  ): void {
    emitPosthogLog({
      loggerName: "orbmetrics.worker",
      eventName,
      severity,
      body: eventName,
      attributes: {
        event: eventName,
        ...context,
      },
    });
  }
}

type PendingWrite = {
  operation: () => Promise<void>;
  priority: "normal" | "terminal";
  resolve: () => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
