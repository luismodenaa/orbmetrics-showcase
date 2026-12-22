import { Injectable } from "@nestjs/common";
import { Prisma, WorkerHeartbeat } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type UpsertWorkerHeartbeatInput = {
  instanceId: string;
  serviceName: string;
  status: string;
  serviceVersion?: string | null;
  hostname: string;
  processId: number;
  startedAt: Date;
  lastHeartbeatAt: Date;
  stoppedAt?: Date | null;
  metadata?: Prisma.InputJsonValue;
  expiresAt: Date;
};

@Injectable()
export class WorkerHeartbeatRepository {
  constructor(private readonly prisma: PrismaService) {}

  upsert(input: UpsertWorkerHeartbeatInput): Promise<WorkerHeartbeat> {
    return this.prisma.workerHeartbeat.upsert({
      where: { instanceId: input.instanceId },
      create: input,
      update: {
        serviceName: input.serviceName,
        status: input.status,
        serviceVersion: input.serviceVersion ?? null,
        hostname: input.hostname,
        processId: input.processId,
        lastHeartbeatAt: input.lastHeartbeatAt,
        stoppedAt: input.stoppedAt ?? null,
        metadata: input.metadata,
        expiresAt: input.expiresAt,
      },
    });
  }

  markStopped(instanceId: string, stoppedAt: Date): Promise<number> {
    return this.prisma.workerHeartbeat
      .updateMany({
        where: { instanceId },
        data: {
          status: "stopped",
          stoppedAt,
          lastHeartbeatAt: stoppedAt,
        },
      })
      .then((result) => result.count);
  }

  findRecent(take = 100): Promise<WorkerHeartbeat[]> {
    return this.prisma.workerHeartbeat.findMany({
      orderBy: { lastHeartbeatAt: "desc" },
      take,
    });
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.workerHeartbeat.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { instanceId: true },
      orderBy: { expiresAt: "asc" },
      take,
    });
    return rows.map((row) => row.instanceId);
  }

  deleteExpiredByIds(instanceIds: string[]): Promise<number> {
    return this.prisma.workerHeartbeat
      .deleteMany({ where: { instanceId: { in: instanceIds } } })
      .then((result) => result.count);
  }
}
