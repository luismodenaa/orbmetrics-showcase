import { IQueueSchedulerRepository } from "../interfaces/i-queue-scheduler.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { OperationalPeriod } from "../interfaces/operational-period.types";

/** Read-only, bounded views over persisted operational telemetry. */
@Injectable()
export class QueueSchedulerRepository implements IQueueSchedulerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async queueExecutions(period: OperationalPeriod, queueName?: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        return tx.workerJobExecution.findMany({
          where: {
            startedAt: { gte: period.from, lt: period.to },
            ...(queueName ? { queueName } : {}),
          },
          select: {
            queueName: true,
            status: true,
            errorType: true,
            startedAt: true,
            finishedAt: true,
            durationMs: true,
          },
          orderBy: [{ startedAt: "desc" }, { id: "desc" }],
          take: 51,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }

  async schedulerExecutions(period: OperationalPeriod, schedulerName?: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        return tx.schedulerExecution.findMany({
          where: {
            startedAt: { gte: period.from, lt: period.to },
            ...(schedulerName ? { schedulerName } : {}),
          },
          select: {
            schedulerName: true,
            status: true,
            startedAt: true,
            finishedAt: true,
            durationMs: true,
            jobsEnqueued: true,
          },
          orderBy: [{ startedAt: "desc" }, { id: "desc" }],
          take: 51,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
