import { INCIDENT_FRESHNESS_REPOSITORY } from "./interfaces/i-incident-freshness.repository";
import { OPERATIONAL_MCP_REPOSITORY } from "./interfaces/i-operational-mcp.repository";
import { OPERATIONAL_REDIS_REPOSITORY } from "./interfaces/i-operational-redis.repository";
import { PERFORMANCE_REPOSITORY } from "./interfaces/i-performance.repository";
import { QUEUE_SCHEDULER_REPOSITORY } from "./interfaces/i-queue-scheduler.repository";
import { RESOURCE_TELEMETRY_REPOSITORY } from "./interfaces/i-resource-telemetry.repository";
import { TIMELINE_TRACE_REPOSITORY } from "./interfaces/i-timeline-trace.repository";
import { TOP_SQL_REPOSITORY } from "./interfaces/i-top-sql.repository";
import { INCIDENT_FRESHNESS_SERVICE } from "./interfaces/i-incident-freshness.service";
import { OPERATIONAL_MCP_SERVICE } from "./interfaces/i-operational-mcp.service";
import { PERFORMANCE_SERVICE } from "./interfaces/i-performance.service";
import { QUEUE_SCHEDULER_SERVICE } from "./interfaces/i-queue-scheduler.service";
import { RESOURCE_TELEMETRY_SERVICE } from "./interfaces/i-resource-telemetry.service";
import { TIMELINE_TRACE_SERVICE } from "./interfaces/i-timeline-trace.service";
import { TOP_SQL_SERVICE } from "./interfaces/i-top-sql.service";
import { Module } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { IncidentFreshnessRepository } from "./repositories/incident-freshness.repository";
import { OperationalMcpRepository } from "./repositories/operational-mcp.repository";
import { OperationalRedisRepository } from "./repositories/operational-redis.repository";
import { PerformanceRepository } from "./repositories/performance.repository";
import { QueueSchedulerRepository } from "./repositories/queue-scheduler.repository";
import { OperationalReadOnlyDatabase } from "./repositories/read-only-database.repository";
import { ResourceTelemetryRepository } from "./repositories/resource-telemetry.repository";
import { TimelineTraceRepository } from "./repositories/timeline-trace.repository";
import { TopSqlRepository } from "./repositories/top-sql.repository";
import { IncidentFreshnessService } from "./services/incident-freshness.service";
import { OperationalMcpService } from "./services/operational-mcp.service";
import { PerformanceService } from "./services/performance.service";
import { QueueSchedulerService } from "./services/queue-scheduler.service";
import { ResourceTelemetryService } from "./services/resource-telemetry.service";
import {
  OPERATIONAL_MCP_CURSOR_KEY,
  TimelineTraceService,
} from "./services/timeline-trace.service";
import { TopSqlService } from "./services/top-sql.service";

/**
 * Composition root of the private read-only MCP process. Every Prisma-backed
 * repository resolves PrismaService to the dedicated read-only database, and no
 * queue, scheduler or admin/API credential is registered here.
 */
@Module({
  providers: [
    OperationalReadOnlyDatabase,
    { provide: PrismaService, useExisting: OperationalReadOnlyDatabase },
    // Never derive a cursor signing key from a credential known to the client.
    // Cursors are intentionally invalidated on process restart.
    { provide: OPERATIONAL_MCP_CURSOR_KEY, useFactory: () => randomBytes(32) },
    OperationalRedisRepository,
    { provide: OPERATIONAL_REDIS_REPOSITORY, useExisting: OperationalRedisRepository },
    OperationalMcpRepository,
    { provide: OPERATIONAL_MCP_REPOSITORY, useExisting: OperationalMcpRepository },
    QueueSchedulerRepository,
    { provide: QUEUE_SCHEDULER_REPOSITORY, useExisting: QueueSchedulerRepository },
    TimelineTraceRepository,
    { provide: TIMELINE_TRACE_REPOSITORY, useExisting: TimelineTraceRepository },
    PerformanceRepository,
    { provide: PERFORMANCE_REPOSITORY, useExisting: PerformanceRepository },
    IncidentFreshnessRepository,
    { provide: INCIDENT_FRESHNESS_REPOSITORY, useExisting: IncidentFreshnessRepository },
    TopSqlRepository,
    { provide: TOP_SQL_REPOSITORY, useExisting: TopSqlRepository },
    ResourceTelemetryRepository,
    { provide: RESOURCE_TELEMETRY_REPOSITORY, useExisting: ResourceTelemetryRepository },
    OperationalMcpService,
    { provide: OPERATIONAL_MCP_SERVICE, useExisting: OperationalMcpService },
    QueueSchedulerService,
    { provide: QUEUE_SCHEDULER_SERVICE, useExisting: QueueSchedulerService },
    TimelineTraceService,
    { provide: TIMELINE_TRACE_SERVICE, useExisting: TimelineTraceService },
    PerformanceService,
    { provide: PERFORMANCE_SERVICE, useExisting: PerformanceService },
    IncidentFreshnessService,
    { provide: INCIDENT_FRESHNESS_SERVICE, useExisting: IncidentFreshnessService },
    TopSqlService,
    { provide: TOP_SQL_SERVICE, useExisting: TopSqlService },
    ResourceTelemetryService,
    { provide: RESOURCE_TELEMETRY_SERVICE, useExisting: ResourceTelemetryService },
  ],
  exports: [
    INCIDENT_FRESHNESS_SERVICE,
    OPERATIONAL_MCP_SERVICE,
    PERFORMANCE_SERVICE,
    QUEUE_SCHEDULER_SERVICE,
    RESOURCE_TELEMETRY_SERVICE,
    TIMELINE_TRACE_SERVICE,
    TOP_SQL_SERVICE,
    OperationalMcpService,
    QueueSchedulerService,
    TimelineTraceService,
    PerformanceService,
    IncidentFreshnessService,
    TopSqlService,
    ResourceTelemetryService,
  ],
})
export class OperationalMcpModule {}
