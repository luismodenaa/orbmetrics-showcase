import { IOperationalMcpRepository } from "../interfaces/i-operational-mcp.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

/** This repository must be constructed with a dedicated read-only database role. */
@Injectable()
export class OperationalMcpRepository implements IOperationalMcpRepository {
  constructor(private readonly prisma: PrismaService) {}

  async recentHeartbeats(from: Date, to: Date) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        return tx.workerHeartbeat.findMany({
          where: { lastHeartbeatAt: { gte: from, lt: to } },
          select: { serviceName: true, status: true, serviceVersion: true, lastHeartbeatAt: true },
          orderBy: [{ lastHeartbeatAt: "desc" }, { instanceId: "desc" }],
          take: 51,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }

  async accounts(
    filter: { userId?: string; marketplaceAccountId?: string },
    period = { from: new Date(Date.now() - 86_400_000), to: new Date() },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        return tx.marketplaceAccount.findMany({
          where: filter.marketplaceAccountId
            ? { id: filter.marketplaceAccountId }
            : { userId: filter.userId },
          select: {
            id: true,
            marketplace: true,
            isActive: true,
            billingSuspendedAt: true,
            tokenStatus: true,
            syncStatus: true,
            lastSyncAt: true,
            actionRequiredReason: true,
            onboardingState: {
              select: { status: true, currentPhase: true, lastCheckpointAt: true },
            },
            operationalSyncFailures: {
              where: { lastSeenAt: { gte: period.from, lt: period.to } },
              select: {
                classification: true,
                status: true,
                queueName: true,
                phase: true,
                lastSeenAt: true,
              },
              orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
              take: 1,
            },
          },
          orderBy: { id: "asc" },
          take: 51,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
