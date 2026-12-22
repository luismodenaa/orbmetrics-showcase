import { Injectable } from "@nestjs/common";
import { Prisma, WorkerJobExecution } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  FinishWorkerJobExecutionInput,
  StartWorkerJobExecutionInput,
  WorkerJobExecutionAdminFilters,
} from "./worker-job-execution.types";

@Injectable()
export class WorkerJobExecutionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async start(
    input: StartWorkerJobExecutionInput,
  ): Promise<WorkerJobExecution> {
    const identity = {
      queueName_jobId_attempt: {
        queueName: input.queueName,
        jobId: input.jobId,
        attempt: input.attempt,
      },
    };

    try {
      return await this.prisma.workerJobExecution.create({
        data: {
          ...this.createBaseData(input),
          status: "running",
        },
      });
    } catch (error) {
      // Worker events are emitted by EventEmitter and are not awaited. A very
      // short job can therefore persist completion before the start handler
      // finishes. Never let a late start overwrite that terminal state.
      const existing = await this.prisma.workerJobExecution.findUnique({
        where: identity,
      });
      if (existing) return existing;
      throw error;
    }
  }

  finish(input: FinishWorkerJobExecutionInput): Promise<WorkerJobExecution> {
    return this.prisma.workerJobExecution.upsert({
      where: {
        queueName_jobId_attempt: {
          queueName: input.queueName,
          jobId: input.jobId,
          attempt: input.attempt,
        },
      },
      create: {
        ...this.createBaseData(input),
        status: input.status,
        finishedAt: input.finishedAt,
        durationMs: input.durationMs,
        errorType: input.errorType ?? null,
        errorMessage: input.errorMessage ?? null,
        errorStack: input.errorStack ?? null,
      },
      update: {
        status: input.status,
        finishedAt: input.finishedAt,
        durationMs: input.durationMs,
        errorType: input.errorType ?? null,
        errorMessage: input.errorMessage ?? null,
        errorStack: input.errorStack ?? null,
        expiresAt: input.expiresAt,
      },
    });
  }

  findForAdmin(
    filters: WorkerJobExecutionAdminFilters,
    page: number,
    pageSize: number,
  ) {
    return this.prisma.workerJobExecution.findMany({
      where: this.buildWhere(filters),
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  countForAdmin(filters: WorkerJobExecutionAdminFilters): Promise<number> {
    return this.prisma.workerJobExecution.count({
      where: this.buildWhere(filters),
    });
  }

  summarizeStatuses(filters: WorkerJobExecutionAdminFilters) {
    return this.prisma.workerJobExecution.groupBy({
      by: ["status"],
      where: this.buildWhere(filters),
      _count: { _all: true },
    });
  }

  findStaleRunning(before: Date, take: number): Promise<WorkerJobExecution[]> {
    return this.prisma.workerJobExecution.findMany({
      where: { status: "running", startedAt: { lt: before } },
      orderBy: { startedAt: "asc" },
      take,
    });
  }

  markStalled(
    id: string,
    finishedAt: Date,
    durationMs: number,
  ): Promise<boolean> {
    return this.prisma.workerJobExecution.updateMany({
      where: { id, status: "running" },
      data: {
        status: "stalled",
        finishedAt,
        durationMs,
        errorType: "WorkerExecutionInterrupted",
        errorMessage: "Execução permaneceu running após o limite operacional",
      },
    }).then((result) => result.count === 1);
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.workerJobExecution.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });
    return rows.map((row) => row.id);
  }

  deleteExpiredByIds(ids: string[]): Promise<number> {
    return this.prisma.workerJobExecution
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  private createBaseData(input: StartWorkerJobExecutionInput) {
    return {
      queueName: input.queueName,
      jobId: input.jobId,
      jobName: input.jobName,
      attempt: input.attempt,
      marketplaceAccountId: input.marketplaceAccountId ?? null,
      marketplace: input.marketplace ?? null,
      source: input.source ?? null,
      phase: input.phase ?? null,
      workerInstanceId: input.workerInstanceId ?? null,
      serviceVersion: input.serviceVersion ?? null,
      traceId: input.traceId ?? null,
      spanId: input.spanId ?? null,
      metadata: input.metadata,
      startedAt: input.startedAt,
      expiresAt: input.expiresAt,
    };
  }

  private buildWhere(
    filters: WorkerJobExecutionAdminFilters,
  ): Prisma.WorkerJobExecutionWhereInput {
    return {
      ...(filters.queueName && { queueName: filters.queueName }),
      ...(filters.jobId && { jobId: filters.jobId }),
      ...(filters.jobName && {
        jobName: { contains: filters.jobName, mode: "insensitive" },
      }),
      ...(filters.marketplaceAccountId && {
        marketplaceAccountId: filters.marketplaceAccountId,
      }),
      ...(filters.status && { status: filters.status }),
      ...(filters.source && { source: filters.source }),
      ...(filters.phase && { phase: filters.phase }),
      ...((filters.from || filters.to) && {
        startedAt: {
          ...(filters.from && { gte: filters.from }),
          ...(filters.to && { lte: filters.to }),
        },
      }),
    };
  }
}
