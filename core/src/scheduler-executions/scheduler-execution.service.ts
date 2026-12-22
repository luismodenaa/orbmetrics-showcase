import { Injectable, Logger } from "@nestjs/common";
import { SchedulerExecution } from "@prisma/client";
import {
  FinishSchedulerExecutionInput,
  SchedulerExecutionRepository,
  StartSchedulerExecutionInput,
} from "./scheduler-execution.repository";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  readPositiveIntegerEnv,
} from "../observability/observability-retention";

@Injectable()
export class SchedulerExecutionService {
  private readonly logger = new Logger(SchedulerExecutionService.name);

  constructor(private readonly repository: SchedulerExecutionRepository) {}

  start(input: StartSchedulerExecutionInput): Promise<SchedulerExecution> {
    return this.repository.start(input);
  }

  finishWithDuration(
    executionId: string,
    startedAt: Date,
    input: FinishSchedulerExecutionInput,
  ): Promise<SchedulerExecution> {
    return this.repository.finishWithDuration(executionId, startedAt, input);
  }

  async finishSafe(
    executionId: string,
    startedAt: Date,
    input: FinishSchedulerExecutionInput,
  ): Promise<void> {
    try {
      await this.repository.finishWithDuration(executionId, startedAt, input);
    } catch (error) {
      this.logger.warn(
        `Falha ao finalizar SchedulerExecution id=${executionId}: ${String(error)}`,
      );
    }
  }

  findRecent(limit = 100, schedulerName?: string): Promise<SchedulerExecution[]> {
    return this.repository.findRecent(limit, schedulerName);
  }

  summarizeLast24Hours() {
    return this.repository.summarizeLast24Hours();
  }

  async recoverStaleRunning(
    staleAfterMs: number,
    heartbeatStaleAfterMs: number,
    batchSize = 500,
  ): Promise<{ staleSchedulerExecutionsRecovered: number }> {
    const before = new Date(Date.now() - staleAfterMs);
    const heartbeatStaleBefore = new Date(Date.now() - heartbeatStaleAfterMs);
    const finishedAt = new Date();
    let staleSchedulerExecutionsRecovered = 0;

    while (true) {
      const executions =
        await this.repository.findStaleRunningWithoutHealthyHeartbeat(
          before,
          heartbeatStaleBefore,
          batchSize,
        );
      if (executions.length === 0) break;
      for (const execution of executions) {
        const recovered = await this.repository.markStalled(
          execution.id,
          execution.startedAt,
          finishedAt,
        );
        if (recovered) staleSchedulerExecutionsRecovered += 1;
      }
      if (executions.length < batchSize) break;
    }

    return { staleSchedulerExecutionsRecovered };
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    schedulerExecutionsDeleted: number;
    schedulerPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let schedulerExecutionsDeleted = 0;
    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) break;
      schedulerExecutionsDeleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) break;
    }
    return {
      schedulerExecutionsDeleted,
      schedulerPurgeLimitReached: batches === maxBatches,
    };
  }

  async backfillExpiration(
    batchSize = 2_000,
    maxBatches = 5,
  ): Promise<{
    schedulerExecutionsBackfilled: number;
    schedulerBackfillLimitReached: boolean;
  }> {
    const retentionDays = readPositiveIntegerEnv(
      "SCHEDULER_EXECUTION_RETENTION_DAYS",
      OBSERVABILITY_RETENTION_DEFAULTS.schedulerExecutionsDays,
    );
    let schedulerExecutionsBackfilled = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const updated = await this.repository.backfillExpiresAtBatch(
        retentionDays,
        batchSize,
      );
      schedulerExecutionsBackfilled += updated;
      batches += 1;
      if (updated < batchSize) {
        return {
          schedulerExecutionsBackfilled,
          schedulerBackfillLimitReached: false,
        };
      }
    }

    return {
      schedulerExecutionsBackfilled,
      schedulerBackfillLimitReached: true,
    };
  }
}
