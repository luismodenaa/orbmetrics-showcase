import { ITimelineTraceRepository } from "../interfaces/i-timeline-trace.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { TimelineQuery, TimelineSource } from "../interfaces/timeline-trace.types";

/** Keyset sort: time desc, source asc, id asc. Filter before take on every source. */
function boundary(source: TimelineSource, field: string, q: TimelineQuery) {
  const period = { gte: q.from, lt: q.to };
  if (!q.cursor) {
    return { [field]: period };
  }
  const at = new Date(q.cursor.time);
  const tie =
    source > q.cursor.source
      ? { [field]: at }
      : source === q.cursor.source
        ? { [field]: at, id: { gt: q.cursor.id } }
        : null;
  return { AND: [{ [field]: period }, { OR: [{ [field]: { lt: at } }, ...(tie ? [tie] : [])] }] };
}

@Injectable()
export class TimelineTraceRepository implements ITimelineTraceRepository {
  constructor(private readonly prisma: PrismaService) {}
  async query(q: TimelineQuery) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        const scope = {
          ...(q.accountId ? { marketplaceAccountId: q.accountId } : {}),
          ...(q.queueName ? { queueName: q.queueName } : {}),
          ...(q.jobId ? { jobId: q.jobId } : {}),
        };
        const [sync, jobs, failures] = await Promise.all([
          tx.syncEvent.findMany({
            where: { ...scope, ...boundary("sync", "createdAt", q) },
            select: {
              id: true,
              createdAt: true,
              queueName: true,
              jobId: true,
              attempt: true,
              eventType: true,
              phase: true,
              status: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            take: q.limit + 1,
          }),
          tx.workerJobExecution.findMany({
            where: { ...scope, ...boundary("job", "startedAt", q) },
            select: {
              id: true,
              startedAt: true,
              queueName: true,
              jobId: true,
              attempt: true,
              phase: true,
              status: true,
              durationMs: true,
              workerInstanceId: true,
              serviceVersion: true,
              traceId: true,
            },
            orderBy: [{ startedAt: "desc" }, { id: "asc" }],
            take: q.limit + 1,
          }),
          tx.operationalSyncFailure.findMany({
            where: { ...scope, ...boundary("failure", "lastSeenAt", q) },
            select: {
              id: true,
              lastSeenAt: true,
              queueName: true,
              jobId: true,
              phase: true,
              status: true,
              classification: true,
              attemptCount: true,
            },
            orderBy: [{ lastSeenAt: "desc" }, { id: "asc" }],
            take: q.limit + 1,
          }),
        ]);
        return { sync, jobs, failures };
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
