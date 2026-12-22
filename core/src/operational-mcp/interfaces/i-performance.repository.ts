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

export const PERFORMANCE_REPOSITORY = Symbol("PerformanceRepository");

export interface IPerformanceRepository {
  databaseSnapshot(): Promise<DatabaseSnapshot>;
}
