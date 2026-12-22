import { Injectable, Logger } from "@nestjs/common";
import { Prisma, SchedulerExecution } from "@prisma/client";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "../observability/observability-sanitizer";
import { runtimeInstanceId } from "../observability/runtime-instance";
import { SchedulerExecutionService } from "./scheduler-execution.service";

export type SchedulerExecutionOutcome = {
  status: string;
  jobsEnqueued?: number;
  message?: string | null;
  metadata?: unknown;
};

export type RunSchedulerExecutionInput = {
  schedulerName: string;
  jobId?: string | null;
  attempt?: number | null;
  metadata?: unknown;
};

@Injectable()
export class SchedulerExecutionRunnerService {
  private readonly logger = new Logger(SchedulerExecutionRunnerService.name);

  constructor(
    private readonly schedulerExecutionService: SchedulerExecutionService,
  ) {}

  async run<T extends SchedulerExecutionOutcome>(
    input: RunSchedulerExecutionInput,
    operation: () => Promise<T>,
  ): Promise<T> {
    const execution = await this.startSafe(input);

    try {
      const result = await operation();
      if (execution) {
        await this.schedulerExecutionService.finishSafe(
          execution.id,
          execution.startedAt,
          {
            status: result.status,
            jobsEnqueued: result.jobsEnqueued ?? 0,
            message: result.message ?? null,
            metadata: toSanitizedJson(result.metadata),
          },
        );
      }
      return result;
    } catch (error) {
      if (execution) {
        await this.schedulerExecutionService.finishSafe(
          execution.id,
          execution.startedAt,
          {
            status: "failed",
            jobsEnqueued: 0,
            message: sanitizeObservabilityText(
              error instanceof Error ? error.message : String(error),
              2_000,
            ),
            metadata: toSanitizedJson({
              errorType: error instanceof Error ? error.name : typeof error,
              stack: error instanceof Error ? error.stack : null,
            }),
          },
        );
      }
      throw error;
    }
  }

  async runConditionally<T extends SchedulerExecutionOutcome>(
    input: RunSchedulerExecutionInput,
    operation: () => Promise<T>,
    shouldPersist: (result: T) => boolean,
    persistCheckpointBeforeRun = false,
  ): Promise<T> {
    if (persistCheckpointBeforeRun) {
      return this.run(input, operation);
    }

    const startedAt = new Date();

    try {
      const result = await operation();
      if (!shouldPersist(result)) return result;

      const execution = await this.startSafe(input, startedAt);
      if (execution) {
        await this.schedulerExecutionService.finishSafe(
          execution.id,
          startedAt,
          {
            status: result.status,
            jobsEnqueued: result.jobsEnqueued ?? 0,
            message: result.message ?? null,
            metadata: toSanitizedJson(result.metadata),
          },
        );
      }
      return result;
    } catch (error) {
      const execution = await this.startSafe(input, startedAt);
      if (execution) {
        await this.schedulerExecutionService.finishSafe(
          execution.id,
          startedAt,
          {
            status: "failed",
            jobsEnqueued: 0,
            message: sanitizeObservabilityText(
              error instanceof Error ? error.message : String(error),
              2_000,
            ),
            metadata: toSanitizedJson({
              errorType: error instanceof Error ? error.name : typeof error,
              stack: error instanceof Error ? error.stack : null,
            }),
          },
        );
      }
      throw error;
    }
  }

  private async startSafe(
    input: RunSchedulerExecutionInput,
    startedAt?: Date,
  ): Promise<SchedulerExecution | null> {
    try {
      return await this.schedulerExecutionService.start({
        schedulerName: input.schedulerName,
        jobId: input.jobId ?? null,
        attempt: input.attempt ?? null,
        workerInstanceId: runtimeInstanceId(),
        metadata:
          (toSanitizedJson(input.metadata) as Prisma.InputJsonValue | undefined) ??
          undefined,
        startedAt,
      });
    } catch (error) {
      this.logger.error(
        `Falha ao iniciar SchedulerExecution scheduler=${input.schedulerName}`,
        error instanceof Error ? error.stack : undefined,
      );
      return null;
    }
  }
}
