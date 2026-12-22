import { Injectable } from "@nestjs/common";
import { AuditEvent, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  AuditEventAdminFilters,
  PersistAuditEventInput,
} from "./audit-event.types";

@Injectable()
export class AuditEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: PersistAuditEventInput): Promise<AuditEvent> {
    return this.prisma.auditEvent.upsert({
      where: {
        operationId_sequence: {
          operationId: input.operationId,
          sequence: input.sequence,
        },
      },
      create: {
        id: input.id,
        operationId: input.operationId,
        sequence: input.sequence,
        actorType: input.actorType,
        actorUserId: input.actorUserId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        outcome: input.outcome,
        reason: input.reason ?? null,
        requestId: input.requestId ?? null,
        traceId: input.traceId ?? null,
        source: input.source,
        requestedChange: input.requestedChange,
        beforeState: input.beforeState,
        afterState: input.afterState,
        metadata: input.metadata,
        integrityHash: input.integrityHash,
        integrityKeyId: input.integrityKeyId ?? null,
        occurredAt: input.occurredAt,
        expiresAt: input.expiresAt,
      },
      update: {},
    });
  }

  findForAdmin(filters: AuditEventAdminFilters, page: number, pageSize: number) {
    return this.prisma.auditEvent.findMany({
      where: this.buildWhere(filters),
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  countForAdmin(filters: AuditEventAdminFilters): Promise<number> {
    return this.prisma.auditEvent.count({ where: this.buildWhere(filters) });
  }

  summarizeOutcomes(filters: AuditEventAdminFilters) {
    return this.prisma.auditEvent.groupBy({
      by: ["outcome"],
      where: this.buildWhere(filters),
      _count: { _all: true },
    });
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.auditEvent.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });
    return rows.map((row) => row.id);
  }

  deleteExpiredByIds(ids: string[]): Promise<number> {
    return this.prisma.auditEvent
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  private buildWhere(filters: AuditEventAdminFilters): Prisma.AuditEventWhereInput {
    return {
      ...(filters.actorUserId && { actorUserId: filters.actorUserId }),
      ...(filters.action && {
        action: { contains: filters.action, mode: "insensitive" },
      }),
      ...(filters.targetType && { targetType: filters.targetType }),
      ...(filters.targetId && { targetId: filters.targetId }),
      ...(filters.outcome && { outcome: filters.outcome }),
      ...(filters.source && { source: filters.source }),
      ...((filters.from || filters.to) && {
        occurredAt: {
          ...(filters.from && { gte: filters.from }),
          ...(filters.to && { lte: filters.to }),
        },
      }),
    };
  }
}
