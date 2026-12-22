import { ITopSqlRepository } from "../interfaces/i-top-sql.repository";
import { Prisma } from "@prisma/client";
import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class TopSqlRepository implements ITopSqlRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async enabled(tx: Prisma.TransactionClient): Promise<boolean> {
    const rows = await tx.$queryRaw<
      Array<{ enabled: boolean }>
    >`SELECT EXISTS (SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_stat_statements' AND n.nspname = 'public') AS enabled`;
    return rows[0]?.enabled === true;
  }

  async captures(from: Date, to: Date) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        if (!(await this.enabled(tx))) {
          return null;
        }
        const select = {
          capturedAt: true,
          statsResetAt: true,
          sourceKey: true,
          dealloc: true,
          truncated: true,
          metrics: {
            select: {
              queryId: true,
              calls: true,
              totalExecMs: true,
              sharedRead: true,
              sharedHit: true,
            },
            take: 50,
          },
        } as const;
        const where = { capturedAt: { gte: from, lt: to } };
        const first = await tx.operationalSqlCapture.findFirst({
          where,
          select,
          orderBy: [{ capturedAt: "asc" }, { id: "asc" }],
        });
        const last = await tx.operationalSqlCapture.findFirst({
          where,
          select,
          orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
        });
        return { first, last };
      },
      { maxWait: 500, timeout: 3000 },
    );
  }

  async sample(now: Date) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        if (!(await this.enabled(tx))) {
          return false;
        }
        const resets = await tx.$queryRaw<
          Array<{ stats_reset: Date | null; dealloc: bigint }>
        >`SELECT stats_reset, dealloc FROM public.pg_stat_statements_info`;
        const identity = await tx.$queryRaw<
          Array<{ database_name: string; role_name: string }>
        >`SELECT current_database() AS database_name, current_user AS role_name`;
        if (identity.length !== 1) {
          throw new Error("INVALID_SOURCE");
        }
        const sourceKey = createHash("sha256")
          .update(JSON.stringify([identity[0].database_name, identity[0].role_name]))
          .digest("hex");
        const reset = resets[0]?.stats_reset;
        if (!(reset instanceof Date) || !Number.isFinite(reset.getTime()) || reset > now) {
          throw new Error("INVALID_RESET");
        }
        const rows = await tx.$queryRaw<
          Array<{
            query_id: string | null;
            calls: bigint;
            total_exec_time: number;
            shared_blks_read: bigint;
            shared_blks_hit: bigint;
          }>
        >`
        SELECT queryid::text AS query_id, sum(calls)::bigint AS calls, sum(total_exec_time)::float8 AS total_exec_time, sum(shared_blks_read)::bigint AS shared_blks_read, sum(shared_blks_hit)::bigint AS shared_blks_hit
        FROM public.pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND userid = (SELECT oid FROM pg_roles WHERE rolname = current_user) AND queryid IS NOT NULL AND toplevel = true
        GROUP BY queryid ORDER BY total_exec_time DESC, calls DESC, queryid ASC LIMIT 51`;
        const after = await tx.$queryRaw<
          Array<{ stats_reset: Date | null; dealloc: bigint }>
        >`SELECT stats_reset, dealloc FROM public.pg_stat_statements_info`;
        const dealloc = resets[0]?.dealloc;
        if (
          typeof dealloc !== "bigint" ||
          dealloc < 0n ||
          after[0]?.stats_reset?.getTime() !== reset.getTime() ||
          after[0]?.dealloc !== dealloc
        ) {
          throw new Error("STATS_RESET");
        }
        const seen = new Set<string>();
        const metrics = rows.slice(0, 50).map((row) => {
          if (
            !row.query_id ||
            !/^-?\d{1,20}$/.test(row.query_id) ||
            seen.has(row.query_id) ||
            row.calls < 0n ||
            row.shared_blks_read < 0n ||
            row.shared_blks_hit < 0n ||
            !Number.isFinite(row.total_exec_time) ||
            row.total_exec_time < 0
          ) {
            throw new Error("INVALID_SAMPLE");
          }
          seen.add(row.query_id);
          return {
            queryId: row.query_id,
            calls: row.calls,
            totalExecMs: row.total_exec_time,
            sharedRead: row.shared_blks_read,
            sharedHit: row.shared_blks_hit,
          };
        });
        await tx.operationalSqlCapture.create({
          data: {
            capturedAt: now,
            statsResetAt: reset,
            sourceKey,
            dealloc,
            truncated: rows.length > 50,
            metrics: { create: metrics },
          },
        });
        const expired = await tx.operationalSqlCapture.findMany({
          where: { capturedAt: { lt: new Date(now.getTime() - 8 * 86400000) } },
          select: { id: true },
          take: 100,
          orderBy: { capturedAt: "asc" },
        });
        if (expired.length) {
          await tx.operationalSqlCapture.deleteMany({
            where: { id: { in: expired.map((row) => row.id) } },
          });
        }
        return true;
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
