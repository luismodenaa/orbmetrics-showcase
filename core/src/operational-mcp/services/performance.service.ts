import { IPerformanceService } from "../interfaces/i-performance.service";
import { Inject, Injectable } from "@nestjs/common";
import {
  IPerformanceRepository,
  PERFORMANCE_REPOSITORY,
} from "../interfaces/i-performance.repository";

@Injectable()
export class PerformanceService implements IPerformanceService {
  constructor(
    @Inject(PERFORMANCE_REPOSITORY) private readonly repository: IPerformanceRepository,
  ) {}

  async databaseHealth(input: unknown, now = new Date()) {
    if (
      !input ||
      typeof input !== "object" ||
      Object.getPrototypeOf(input) !== Object.prototype ||
      Reflect.ownKeys(input).length !== 0 ||
      !Number.isFinite(now.getTime())
    ) {
      throw new Error("Invalid database health input");
    }
    const envelope = {
      observedAt: now.toISOString(),
      period: { from: now.toISOString(), to: now.toISOString() },
      sources: ["pg_stat_activity", "pg_stat_database", "max_connections"],
      facts: [] as string[],
      hypotheses: [] as string[],
      nextSteps: [] as string[],
    };
    try {
      const row = await this.repository.databaseSnapshot();
      const number = (value: bigint | number | null) =>
        value === null
          ? null
          : Number.isSafeInteger(Number(value)) && Number(value) >= 0
            ? Number(value)
            : null;
      return {
        ...envelope,
        status: "unknown" as const,
        facts: ["A consulta controlada ao banco respondeu."],
        data: {
          connections: number(row.connections),
          maxConnections: number(row.max_connections),
          waitingLocksVisible: number(row.waiting_locks),
          transactionsVisible: number(row.visible_transactions),
          oldestVisibleTransactionSeconds:
            typeof row.oldest_transaction_seconds === "number" &&
            Number.isFinite(row.oldest_transaction_seconds) &&
            row.oldest_transaction_seconds >= 0
              ? row.oldest_transaction_seconds
              : null,
          blocksRead: number(row.blocks_read),
          blocksHit: number(row.blocks_hit),
          visibility: "ROLE_LIMITED" as const,
          cachePeriod: "CUMULATIVE_DATABASE_COUNTERS" as const,
          connectionsScope: "CURRENT_DATABASE",
          limitScope: "INSTANCE_SHARED",
          tableStatistics: (Array.isArray(row.table_stats) ? row.table_stats : [])
            .slice(0, 7)
            .filter((stat) =>
              [
                "WorkerJobExecution",
                "SchedulerExecution",
                "MarketplaceAccount",
                "OperationalSyncFailure",
                "DailyRevenueSnapshot",
                "ItemPerformanceSnapshot",
                "DailyAdSnapshot",
              ].includes(stat.table_name),
            )
            .map((stat) => ({
              table: stat.table_name,
              estimatedLiveRows: number(stat.live_rows),
              estimatedDeadRows: number(stat.dead_rows),
              sequentialScans: number(stat.sequential_scans),
              indexScans: number(stat.index_scans),
            })),
        },
      };
    } catch {
      return {
        ...envelope,
        status: "unavailable" as const,
        data: { reason: "DATABASE_UNAVAILABLE" as const },
      };
    }
  }
}
