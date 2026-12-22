import { Injectable } from "@nestjs/common";
import { Prisma, SchedulerExecution } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  observabilityExpiration,
} from "../observability/observability-retention";

export interface StartSchedulerExecutionInput {
  schedulerName: string;
  jobId?: string | null;
  attempt?: number | null;
  workerInstanceId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
  startedAt?: Date;
}

export interface FinishSchedulerExecutionInput {
  status: string;
  jobsEnqueued?: number;
  message?: string | null;
  metadata?: Prisma.InputJsonValue | null;
  finishedAt?: Date;
}

@Injectable()
export class SchedulerExecutionRepository {
  constructor(private readonly prisma: PrismaService) {}

  start(input: StartSchedulerExecutionInput): Promise<SchedulerExecution> {
    return this.prisma.schedulerExecution.create({
      data: {
        schedulerName: input.schedulerName,
        status: "running",
        jobId: input.jobId ?? null,
        attempt: input.attempt ?? null,
        workerInstanceId: input.workerInstanceId ?? null,
        metadata: input.metadata ?? undefined,
        startedAt: input.startedAt ?? new Date(),
        expiresAt: observabilityExpiration(
          "SCHEDULER_EXECUTION_RETENTION_DAYS",
          OBSERVABILITY_RETENTION_DEFAULTS.schedulerExecutionsDays,
        ),
      },
    });
  }

  async finishWithDuration(
    executionId: string,
    startedAt: Date,
    input: FinishSchedulerExecutionInput,
  ): Promise<SchedulerExecution> {
    const finishedAt = input.finishedAt ?? new Date();

    return this.prisma.schedulerExecution.update({
      where: { id: executionId },
      data: {
        status: input.status,
        jobsEnqueued: input.jobsEnqueued,
        message: input.message ?? null,
        metadata: input.metadata ?? undefined,
        finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
      },
    });
  }

  findRecent(limit = 100, schedulerName?: string): Promise<SchedulerExecution[]> {
    return this.prisma.schedulerExecution.findMany({
      where: schedulerName ? { schedulerName } : undefined,
      orderBy: { startedAt: "desc" },
      take: limit,
    });
  }

  summarizeLast24Hours(): Promise<
    Array<{
      schedulerName: string;
      status: string;
      count: number;
      jobsEnqueued: number | null;
    }>
  > {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    return this.prisma.schedulerExecution.groupBy({
      by: ["schedulerName", "status"],
      where: { startedAt: { gte: since } },
      _count: { _all: true },
      _sum: { jobsEnqueued: true },
      orderBy: [{ schedulerName: "asc" }, { status: "asc" }],
    }).then((rows) =>
      rows.map((row) => ({
        schedulerName: row.schedulerName,
        status: row.status,
        count: row._count._all,
        jobsEnqueued: row._sum.jobsEnqueued,
      })),
    );
  }

  async findStaleRunningWithoutHealthyHeartbeat(
    before: Date,
    heartbeatStaleBefore: Date,
    take: number,
  ): Promise<SchedulerExecution[]> {
    // O NOT EXISTS precisa ocorrer antes do LIMIT. Se filtrássemos heartbeats
    // depois de buscar o primeiro lote, 500 execuções longas e saudáveis
    // poderiam esconder indefinidamente os órfãos seguintes.
    return this.prisma.$queryRaw<SchedulerExecution[]>`
      SELECT execution.*
      FROM "SchedulerExecution" AS execution
      WHERE execution."status" = 'running'
        AND execution."startedAt" < ${before}
        AND (
          execution."workerInstanceId" IS NULL
          OR NOT EXISTS (
            SELECT 1
            FROM "WorkerHeartbeat" AS heartbeat
            WHERE heartbeat."instanceId" = execution."workerInstanceId"
              AND heartbeat."status" = 'running'
              AND heartbeat."lastHeartbeatAt" >= ${heartbeatStaleBefore}
          )
        )
      ORDER BY execution."startedAt" ASC, execution."id" ASC
      LIMIT ${take}
    `;
  }

  markStalled(
    id: string,
    startedAt: Date,
    finishedAt: Date,
  ): Promise<boolean> {
    return this.prisma.schedulerExecution.updateMany({
      where: { id, status: "running" },
      data: {
        status: "stalled",
        message: "Execução interrompida antes de registrar conclusão",
        finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
      },
    }).then((result) => result.count === 1);
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.schedulerExecution.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });
    return rows.map((row) => row.id);
  }

  deleteExpiredByIds(ids: string[]): Promise<number> {
    return this.prisma.schedulerExecution
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  backfillExpiresAtBatch(retentionDays: number, take: number): Promise<number> {
    return this.prisma.$executeRaw`
      WITH batch AS (
        SELECT "id"
        FROM "SchedulerExecution"
        WHERE "expiresAt" IS NULL
        ORDER BY "startedAt" ASC, "id" ASC
        LIMIT ${take}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "SchedulerExecution" AS execution
      SET "expiresAt" =
        execution."createdAt" + make_interval(days => ${retentionDays})
      FROM batch
      WHERE execution."id" = batch."id"
        AND execution."expiresAt" IS NULL
    `;
  }
}
