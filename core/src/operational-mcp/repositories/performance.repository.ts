import { IPerformanceRepository } from "../interfaces/i-performance.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

type DatabaseSnapshot = {
  connections: bigint;
  max_connections: number;
  waiting_locks: bigint;
  visible_transactions: bigint;
  oldest_transaction_seconds: number | null;
  blocks_read: bigint | null;
  blocks_hit: bigint | null;
  table_stats?: Array<{
    table_name: string;
    live_rows: number;
    dead_rows: number;
    sequential_scans: number;
    index_scans: number | null;
  }>;
};

/** Read-only pool and grants must be configured by the composing application. */
@Injectable()
export class PerformanceRepository implements IPerformanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async databaseSnapshot(): Promise<DatabaseSnapshot> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        const rows = await tx.$queryRaw<DatabaseSnapshot[]>`
        SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()) AS connections,
          current_setting('max_connections')::int AS max_connections,
          (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock') AS waiting_locks,
          (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start IS NOT NULL) AS visible_transactions,
          (SELECT max(extract(epoch FROM (clock_timestamp() - xact_start)))::float8 FROM pg_stat_activity WHERE datname = current_database() AND xact_start IS NOT NULL) AS oldest_transaction_seconds,
          (SELECT blks_read FROM pg_stat_database WHERE datname = current_database()) AS blocks_read,
          (SELECT blks_hit FROM pg_stat_database WHERE datname = current_database()) AS blocks_hit,
          (SELECT coalesce(jsonb_agg(s ORDER BY table_name),'[]'::jsonb) FROM (
            SELECT relname AS table_name, n_live_tup AS live_rows, n_dead_tup AS dead_rows,
              seq_scan AS sequential_scans, idx_scan AS index_scans
            FROM pg_stat_user_tables WHERE relname IN ('WorkerJobExecution','SchedulerExecution','MarketplaceAccount','OperationalSyncFailure','DailyRevenueSnapshot','ItemPerformanceSnapshot','DailyAdSnapshot')
            ORDER BY relname LIMIT 7
          ) s) AS table_stats`;
        if (rows.length !== 1) {
          throw new Error("DATABASE_SNAPSHOT_UNAVAILABLE");
        }
        return rows[0];
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}
