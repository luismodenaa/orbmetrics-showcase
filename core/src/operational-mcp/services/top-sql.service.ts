import { ITopSqlService } from "../interfaces/i-top-sql.service";
import { Inject, Injectable } from "@nestjs/common";
import { metricsEnvelope, parseMetricsInput } from "../helpers/metrics-input";
import { ITopSqlRepository, TOP_SQL_REPOSITORY } from "../interfaces/i-top-sql.repository";

@Injectable()
export class TopSqlService implements ITopSqlService {
  constructor(@Inject(TOP_SQL_REPOSITORY) private readonly repository: ITopSqlRepository) {}

  async topSql(input: unknown, now = new Date()) {
    const { from, to, limit, sortBy } = parseMetricsInput(input, "sql", now);
    const envelope = metricsEnvelope(now, from, to, [
      "OperationalSqlCapture",
      "pg_stat_statements",
    ]);
    const unavailable = (reason: string, status: "unknown" | "unavailable" = "unavailable") => ({
      ...envelope,
      status,
      data: { reason, rows: [] },
    });
    try {
      const captures = await this.repository.captures(from, to);
      if (!captures) {
        return unavailable("EXTENSION_UNAVAILABLE");
      }
      const { first, last } = captures;
      if (!first || !last || first.capturedAt >= last.capturedAt) {
        return unavailable("NO_BASELINE");
      }
      if (first.statsResetAt.getTime() !== last.statsResetAt.getTime()) {
        return unavailable("STATS_RESET", "unknown");
      }
      if (first.sourceKey !== last.sourceKey) {
        return unavailable("SOURCE_CHANGED", "unknown");
      }
      if (first.dealloc !== last.dealloc) {
        return unavailable("CLASSES_EVICTED", "unknown");
      }
      const initial = new Map(first.metrics.map((metric) => [metric.queryId, metric]));
      const rows: Array<{
        queryId: string;
        calls: number;
        totalTimeMs: number;
        meanTimeMs: number;
        reads: number;
        hits: number;
      }> = [];
      let unmatched = 0;
      for (const current of last.metrics) {
        const previous = initial.get(current.queryId);
        if (!previous) {
          unmatched++;
          continue;
        }
        const calls = current.calls - previous.calls,
          reads = current.sharedRead - previous.sharedRead,
          hits = current.sharedHit - previous.sharedHit;
        const totalTimeMs = current.totalExecMs - previous.totalExecMs;
        if (
          !/^-?\d{1,20}$/.test(current.queryId) ||
          calls < 0n ||
          reads < 0n ||
          hits < 0n ||
          !Number.isFinite(totalTimeMs) ||
          totalTimeMs < 0 ||
          calls > BigInt(Number.MAX_SAFE_INTEGER) ||
          reads > BigInt(Number.MAX_SAFE_INTEGER) ||
          hits > BigInt(Number.MAX_SAFE_INTEGER)
        ) {
          return unavailable("COUNTER_REGRESSION_OR_OVERFLOW", "unknown");
        }
        if (calls === 0n) {
          if (totalTimeMs !== 0 || reads !== 0n || hits !== 0n) {
            return unavailable("COUNTER_REGRESSION_OR_OVERFLOW", "unknown");
          }
          continue;
        }
        rows.push({
          queryId: current.queryId,
          calls: Number(calls),
          totalTimeMs,
          meanTimeMs: totalTimeMs / Number(calls),
          reads: Number(reads),
          hits: Number(hits),
        });
      }
      const key = {
        total_time: "totalTimeMs",
        mean_time: "meanTimeMs",
        calls: "calls",
        reads: "reads",
      } as const;
      rows.sort((a, b) => b[key[sortBy]] - a[key[sortBy]] || a.queryId.localeCompare(b.queryId));
      return {
        ...envelope,
        status: "unknown" as const,
        facts: ["Deltas de classes observadas nas duas amostras."],
        data: {
          coverage: "SAMPLED_CLASSES",
          sourceScope: "SAMPLER_DATABASE_AND_ROLE_ONLY",
          actualSamplePeriod: {
            from: first.capturedAt.toISOString(),
            to: last.capturedAt.toISOString(),
          },
          truncated: first.truncated || last.truncated || rows.length > limit,
          unmatchedClasses: unmatched,
          rows: rows.slice(0, limit),
        },
      };
    } catch {
      return unavailable("DATABASE_UNAVAILABLE");
    }
  }
}
