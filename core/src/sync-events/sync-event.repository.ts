import { Injectable } from "@nestjs/common";
import { Marketplace, Prisma, SyncEvent } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  observabilityExpiration,
} from "../observability/observability-retention";

export interface CreateSyncEventInput {
  marketplaceAccountId?: string | null;
  userId?: string | null;
  marketplace?: Marketplace | null;
  source: string;
  queueName?: string | null;
  eventType: string;
  phase?: string | null;
  status: string;
  jobId?: string | null;
  attempt?: number | null;
  message?: string | null;
  metadata?: Prisma.InputJsonValue | null;
}

export interface SyncEventAdminFilters {
  marketplaceAccountId?: string;
  userId?: string;
  marketplace?: Marketplace;
  queueName?: string;
  source?: string;
  phase?: string;
  eventType?: string;
  status?: string;
  jobId?: string;
  from?: Date;
  to?: Date;
}

@Injectable()
export class SyncEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: CreateSyncEventInput): Promise<SyncEvent> {
    return this.prisma.syncEvent.create({
      data: {
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        userId: input.userId ?? null,
        marketplace: input.marketplace ?? null,
        source: input.source,
        queueName: input.queueName ?? null,
        eventType: input.eventType,
        phase: input.phase ?? null,
        status: input.status,
        jobId: input.jobId ?? null,
        attempt: input.attempt ?? null,
        message: input.message ?? null,
        metadata: input.metadata ?? undefined,
        expiresAt: observabilityExpiration(
          "SYNC_EVENT_RETENTION_DAYS",
          OBSERVABILITY_RETENTION_DEFAULTS.syncEventsDays,
        ),
      },
    });
  }

  findRecentByMarketplaceAccountId(
    marketplaceAccountId: string,
    take = 50,
  ): Promise<SyncEvent[]> {
    return this.prisma.syncEvent.findMany({
      where: { marketplaceAccountId },
      orderBy: { createdAt: "desc" },
      take,
    });
  }

  findForAdmin(filters: SyncEventAdminFilters, page = 1, pageSize = 50) {
    const where = this.buildWhere(filters);

    return this.prisma.syncEvent.findMany({
      where,
      include: {
        marketplaceAccount: {
          select: {
            sellerName: true,
            externalId: true,
            user: {
              select: {
                email: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  countForAdmin(filters: SyncEventAdminFilters): Promise<number> {
    return this.prisma.syncEvent.count({ where: this.buildWhere(filters) });
  }

  summarizeForAdmin(filters: SyncEventAdminFilters) {
    return this.prisma.syncEvent.groupBy({
      by: ["status"],
      where: this.buildWhere(filters),
      _count: { _all: true },
    });
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.syncEvent.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });
    return rows.map((row) => row.id);
  }

  deleteExpiredByIds(ids: string[]): Promise<number> {
    return this.prisma.syncEvent
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  backfillExpiresAtBatch(retentionDays: number, take: number): Promise<number> {
    return this.prisma.$executeRaw`
      WITH batch AS (
        SELECT "id"
        FROM "SyncEvent"
        WHERE "expiresAt" IS NULL
        ORDER BY "createdAt" ASC, "id" ASC
        LIMIT ${take}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "SyncEvent" AS event
      SET "expiresAt" =
        event."createdAt" + make_interval(days => ${retentionDays})
      FROM batch
      WHERE event."id" = batch."id"
        AND event."expiresAt" IS NULL
    `;
  }

  private buildWhere(filters: SyncEventAdminFilters): Prisma.SyncEventWhereInput {
    return {
      ...(filters.marketplaceAccountId && {
        marketplaceAccountId: filters.marketplaceAccountId,
      }),
      ...(filters.userId && { userId: filters.userId }),
      ...(filters.marketplace && { marketplace: filters.marketplace }),
      ...(filters.queueName && { queueName: filters.queueName }),
      ...(filters.source && { source: filters.source }),
      ...(filters.phase && { phase: filters.phase }),
      ...(filters.eventType && { eventType: filters.eventType }),
      ...(filters.status && { status: filters.status }),
      ...(filters.jobId && {
        jobId: filters.jobId,
      }),
      ...((filters.from || filters.to) && {
        createdAt: {
          ...(filters.from && { gte: filters.from }),
          ...(filters.to && { lte: filters.to }),
        },
      }),
    };
  }
}
