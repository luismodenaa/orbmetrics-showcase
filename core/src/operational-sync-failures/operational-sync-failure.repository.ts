import { Injectable } from "@nestjs/common";
import { Prisma, OperationalSyncFailure } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  OPERATIONAL_SYNC_FAILURE_STATUSES,
  OperationalSyncFailureAdminFilters,
  UpsertOperationalSyncFailureInput,
} from "./operational-sync-failure.types";

@Injectable()
export class OperationalSyncFailureRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(input: UpsertOperationalSyncFailureInput): Promise<OperationalSyncFailure> {
    const existing = await this.prisma.operationalSyncFailure.findUnique({
      where: { dedupeKey: input.dedupeKey },
    });

    if (!existing) {
      return this.prisma.operationalSyncFailure.create({
        data: {
          dedupeKey: input.dedupeKey,
          marketplaceAccountId: input.marketplaceAccountId ?? null,
          userId: input.userId ?? null,
          marketplace: input.marketplace ?? null,
          source: input.source,
          queueName: input.queueName,
          phase: input.phase ?? null,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          classification: input.classification,
          status: input.status ?? OPERATIONAL_SYNC_FAILURE_STATUSES.PENDING_MANUAL,
          retryable: input.retryable ?? false,
          isSystemic: input.isSystemic ?? false,
          jobId: input.jobId ?? null,
          lastErrorCode: input.lastErrorCode ?? null,
          lastErrorMessage: input.lastErrorMessage ?? null,
          retryPayload: input.retryPayload ?? undefined,
          metadata: input.metadata ?? undefined,
          resolutionNote: input.resolutionNote ?? null,
          resolvedByUserId: input.resolvedByUserId ?? null,
          resolvedAt:
            input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.RESOLVED ||
            input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.IGNORED ||
            input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.DISCARDED
              ? new Date()
              : null,
        },
      });
    }

    const isResolvedStatus =
      input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.RESOLVED ||
      input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.IGNORED ||
      input.status === OPERATIONAL_SYNC_FAILURE_STATUSES.DISCARDED;

    return this.prisma.operationalSyncFailure.update({
      where: { dedupeKey: input.dedupeKey },
      data: {
        marketplaceAccountId: input.marketplaceAccountId ?? existing.marketplaceAccountId,
        userId: input.userId ?? existing.userId,
        marketplace: input.marketplace ?? existing.marketplace,
        source: input.source,
        queueName: input.queueName,
        phase: input.phase ?? existing.phase,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        classification: input.classification,
        status: input.status ?? OPERATIONAL_SYNC_FAILURE_STATUSES.PENDING_MANUAL,
        retryable: input.retryable ?? existing.retryable,
        isSystemic: input.isSystemic ?? existing.isSystemic,
        jobId: input.jobId ?? existing.jobId,
        attemptCount: { increment: 1 },
        lastSeenAt: new Date(),
        lastErrorCode: input.lastErrorCode ?? existing.lastErrorCode,
        lastErrorMessage: input.lastErrorMessage ?? existing.lastErrorMessage,
        retryPayload: input.retryPayload ?? existing.retryPayload ?? undefined,
        metadata: input.metadata ?? existing.metadata ?? undefined,
        resolutionNote: input.resolutionNote ?? existing.resolutionNote,
        resolvedByUserId: input.resolvedByUserId ?? existing.resolvedByUserId,
        resolvedAt: isResolvedStatus ? new Date() : null,
      },
    });
  }

  findByIds(ids: string[]): Promise<OperationalSyncFailure[]> {
    return this.prisma.operationalSyncFailure.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: "desc" },
    });
  }

  findForAdmin(filters: OperationalSyncFailureAdminFilters, page = 1, pageSize = 50) {
    const where = this.buildWhere(filters);

    return this.prisma.operationalSyncFailure.findMany({
      where,
      include: {
        marketplaceAccount: {
          select: {
            sellerName: true,
            user: {
              select: {
                email: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: [{ lastSeenAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  countForAdmin(filters: OperationalSyncFailureAdminFilters): Promise<number> {
    return this.prisma.operationalSyncFailure.count({
      where: this.buildWhere(filters),
    });
  }

  summarizeForAdmin(filters: OperationalSyncFailureAdminFilters) {
    return this.prisma.operationalSyncFailure.groupBy({
      by: ["status"],
      where: this.buildWhere(filters),
      _count: { _all: true },
    });
  }

  updateManyStatus(
    ids: string[],
    status: string,
    options?: { resolvedByUserId?: string | null; resolutionNote?: string | null },
  ): Promise<Prisma.BatchPayload> {
    const isResolvedStatus =
      status === OPERATIONAL_SYNC_FAILURE_STATUSES.RESOLVED ||
      status === OPERATIONAL_SYNC_FAILURE_STATUSES.IGNORED ||
      status === OPERATIONAL_SYNC_FAILURE_STATUSES.DISCARDED;

    return this.prisma.operationalSyncFailure.updateMany({
      where: { id: { in: ids } },
      data: {
        status,
        resolvedByUserId: options?.resolvedByUserId ?? null,
        resolutionNote: options?.resolutionNote ?? null,
        resolvedAt: isResolvedStatus ? new Date() : null,
        lastSeenAt: new Date(),
      },
    });
  }

  markResolvedByResources(input: {
    marketplaceAccountId: string;
    queueName: string;
    phase?: string | null;
    classification?: string;
    resourceType: string;
    resourceIds: string[];
    resolutionNote: string;
  }): Promise<Prisma.BatchPayload> {
    if (input.resourceIds.length === 0) {
      return Promise.resolve({ count: 0 });
    }

    const resolvedAt = new Date();
    return this.prisma.operationalSyncFailure.updateMany({
      where: {
        marketplaceAccountId: input.marketplaceAccountId,
        queueName: input.queueName,
        ...(input.phase !== undefined ? { phase: input.phase } : {}),
        ...(input.classification
          ? { classification: input.classification }
          : {}),
        resourceType: input.resourceType,
        resourceId: { in: input.resourceIds },
        status: {
          in: [
            OPERATIONAL_SYNC_FAILURE_STATUSES.PENDING_MANUAL,
            OPERATIONAL_SYNC_FAILURE_STATUSES.RETRYING_MANUAL,
          ],
        },
      },
      data: {
        status: OPERATIONAL_SYNC_FAILURE_STATUSES.RESOLVED,
        resolvedAt,
        lastSeenAt: resolvedAt,
        resolvedByUserId: null,
        resolutionNote: input.resolutionNote,
      },
    });
  }

  private buildWhere(
    filters: OperationalSyncFailureAdminFilters,
  ): Prisma.OperationalSyncFailureWhereInput {
    return {
      ...(filters.marketplaceAccountId && {
        marketplaceAccountId: filters.marketplaceAccountId,
      }),
      ...(filters.userId && { userId: filters.userId }),
      ...(filters.marketplace && { marketplace: filters.marketplace }),
      ...(filters.queueName && { queueName: filters.queueName }),
      ...(filters.source && { source: filters.source }),
      ...(filters.phase && { phase: filters.phase }),
      ...(filters.status && { status: filters.status }),
      ...(filters.classification && { classification: filters.classification }),
      ...(filters.resourceType && { resourceType: filters.resourceType }),
      ...(filters.isSystemic !== undefined && { isSystemic: filters.isSystemic }),
      ...((filters.from || filters.to) && {
        createdAt: {
          ...(filters.from && { gte: filters.from }),
          ...(filters.to && { lte: filters.to }),
        },
      }),
    };
  }
}
