import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/** Exact column grants for the dedicated role, also checked against effective inherited access. */
export const OPERATIONAL_READ_COLUMNS = {
  WorkerHeartbeat: ["instanceId", "serviceName", "status", "serviceVersion", "lastHeartbeatAt"],
  MarketplaceAccount: [
    "id",
    "userId",
    "marketplace",
    "isActive",
    "billingSuspendedAt",
    "tokenStatus",
    "syncStatus",
    "lastSyncAt",
    "actionRequiredReason",
  ],
  MarketplaceOnboardingState: [
    "id",
    "marketplaceAccountId",
    "status",
    "currentPhase",
    "lastCheckpointAt",
  ],
  WorkerJobExecution: [
    "id",
    "queueName",
    "jobId",
    "attempt",
    "status",
    "marketplaceAccountId",
    "marketplace",
    "source",
    "phase",
    "workerInstanceId",
    "serviceVersion",
    "traceId",
    "errorType",
    "startedAt",
    "finishedAt",
    "durationMs",
  ],
  SchedulerExecution: [
    "id",
    "schedulerName",
    "status",
    "jobsEnqueued",
    "startedAt",
    "finishedAt",
    "durationMs",
  ],
  SyncEvent: [
    "id",
    "marketplaceAccountId",
    "marketplace",
    "source",
    "createdAt",
    "queueName",
    "jobId",
    "attempt",
    "eventType",
    "phase",
    "status",
  ],
  OperationalSyncFailure: [
    "id",
    "marketplaceAccountId",
    "marketplace",
    "source",
    "createdAt",
    "firstSeenAt",
    "lastSeenAt",
    "queueName",
    "jobId",
    "phase",
    "status",
    "classification",
    "attemptCount",
  ],
  // Prisma internally selects the primary key even with explicit projections.
  // The mapper never exposes it or any numeric financial measurement.
  DailyRevenueSnapshot: ["id", "marketplaceAccountId", "marketplace", "date", "updatedAt"],
  ItemPerformanceSnapshot: [
    "id",
    "marketplaceAccountId",
    "marketplace",
    "date",
    "updatedAt",
    "visitsMeasuredAt",
  ],
  DailyAdSnapshot: ["id", "marketplaceAccountId", "marketplace", "date", "updatedAt"],
  OperationalSqlCapture: ["id", "capturedAt", "statsResetAt", "sourceKey", "dealloc", "truncated"],
  OperationalSqlMetric: ["captureId", "queryId", "calls", "totalExecMs", "sharedRead", "sharedHit"],
  OperationalResourceSample: [
    "id",
    "sampledAt",
    "service",
    "instanceId",
    "startedAt",
    "serviceVersion",
    "cpuUserMicros",
    "cpuSystemMicros",
    "elapsedMicros",
    "rssBytes",
    "heapUsedBytes",
    "heapTotalBytes",
  ],
} as const;

/** Separate process/pool/credential; never uses the application's DATABASE_URL fallback. */
@Injectable()
export class OperationalReadOnlyDatabase
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const connectionString = process.env.OPERATIONAL_MCP_DATABASE_URL;
    if (!connectionString) {
      throw new Error("Dedicated operational database configuration is required");
    }
    super({
      adapter: new PrismaPg({
        connectionString,
        max: 2,
        connectionTimeoutMillis: 500,
        idleTimeoutMillis: 1000,
        options:
          "-c default_transaction_read_only=on -c statement_timeout=2000 -c idle_in_transaction_session_timeout=3000",
      }),
    });
  }
  async onModuleInit() {
    try {
      await this.$connect();
      const allowed = Prisma.join(
        Object.entries(OPERATIONAL_READ_COLUMNS).flatMap(([table, columns]) =>
          columns.map((column) => Prisma.sql`(${table}::text,${column}::text)`),
        ),
      );
      const rows = await this.$queryRaw<Array<{ unsafe: boolean; readonly: boolean }>>`
        WITH allowed(table_name,column_name) AS (VALUES ${allowed})
        SELECT (
          EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER')
            AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls))
          OR has_schema_privilege(current_user,'public','CREATE')
          OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relkind IN ('r','p')
            AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
              OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE')))
          OR EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
            JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
              AND has_column_privilege(current_user,c.oid,a.attnum,'SELECT')
              AND NOT EXISTS (SELECT 1 FROM allowed x WHERE x.table_name=c.relname AND x.column_name=a.attname))
        ) AS unsafe, current_setting('default_transaction_read_only')='on' AS readonly`;
      if (rows.length !== 1 || rows[0].unsafe || !rows[0].readonly) {
        throw new Error("Invalid read-only role");
      }
    } catch {
      await this.$disconnect().catch(() => undefined);
      throw new Error("Operational read-only database initialization failed");
    }
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
