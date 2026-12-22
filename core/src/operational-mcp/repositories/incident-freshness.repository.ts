import { IIncidentFreshnessRepository } from "../interfaces/i-incident-freshness.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  FreshnessDomain,
  FreshnessFilter,
  IncidentFilter,
} from "../interfaces/incident-freshness.types";

/** Bounded, column-selected reads for operational summaries. */
@Injectable()
export class IncidentFreshnessRepository implements IIncidentFreshnessRepository {
  constructor(private readonly prisma: PrismaService) {}

  async incidentEvidence(filter: IncidentFilter) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        const scope = filter.marketplace ? { marketplace: filter.marketplace } : {};
        const queue = filter.queueName ? { queueName: filter.queueName } : {};
        const [jobs, syncEvents, failures] = await Promise.all([
          tx.workerJobExecution.findMany({
            where: { startedAt: { gte: filter.from, lt: filter.to }, ...scope, ...queue },
            select: {
              id: true,
              startedAt: true,
              status: true,
              queueName: true,
              marketplace: true,
              marketplaceAccountId: true,
              source: true,
              serviceVersion: true,
              phase: true,
            },
            orderBy: [{ startedAt: "desc" }, { id: "desc" }],
            take: 51,
          }),
          tx.syncEvent.findMany({
            where: { createdAt: { gte: filter.from, lt: filter.to }, ...scope, ...queue },
            select: {
              id: true,
              createdAt: true,
              status: true,
              eventType: true,
              queueName: true,
              marketplace: true,
              marketplaceAccountId: true,
              source: true,
              phase: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 51,
          }),
          tx.operationalSyncFailure.findMany({
            // A recurring failure can predate this window: use its last observation.
            // This is a mutable snapshot, not a replay of historical transitions.
            where: {
              lastSeenAt: { gte: filter.from, lt: filter.to },
              status: {
                in: ["pending_manual", "retrying_manual", "resolved", "ignored", "discarded"],
              },
              ...scope,
              ...queue,
            },
            select: {
              id: true,
              createdAt: true,
              firstSeenAt: true,
              lastSeenAt: true,
              status: true,
              classification: true,
              queueName: true,
              marketplace: true,
              marketplaceAccountId: true,
              source: true,
              phase: true,
              attemptCount: true,
            },
            orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
            take: 51,
          }),
        ]);
        return { jobs, syncEvents, failures };
      },
      { maxWait: 500, timeout: 3000 },
    );
  }

  async snapshotRows(domain: FreshnessDomain, filter: FreshnessFilter) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        const where = filter.marketplaceAccountId
          ? { marketplaceAccountId: filter.marketplaceAccountId }
          : {};
        const orderBy = [{ date: "desc" as const }, { updatedAt: "desc" as const }];
        if (domain === "sales") {
          return tx.dailyRevenueSnapshot.findMany({
            where,
            select: {
              marketplaceAccountId: true,
              marketplace: true,
              date: true,
              updatedAt: true,
            },
            orderBy,
            take: 51,
          });
        }
        if (domain === "items") {
          return tx.itemPerformanceSnapshot.findMany({
            where,
            select: {
              marketplaceAccountId: true,
              marketplace: true,
              date: true,
              updatedAt: true,
            },
            orderBy,
            take: 51,
          });
        }
        if (domain === "visits") {
          return tx.itemPerformanceSnapshot.findMany({
            where: { ...where, visitsMeasuredAt: { not: null } },
            select: {
              marketplaceAccountId: true,
              marketplace: true,
              date: true,
              updatedAt: true,
              visitsMeasuredAt: true,
            },
            orderBy: [{ visitsMeasuredAt: "desc" }, { date: "desc" }, { updatedAt: "desc" }],
            take: 51,
          });
        }
        return tx.dailyAdSnapshot.findMany({
          where,
          select: {
            marketplaceAccountId: true,
            marketplace: true,
            date: true,
            updatedAt: true,
          },
          orderBy,
          take: 51,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
