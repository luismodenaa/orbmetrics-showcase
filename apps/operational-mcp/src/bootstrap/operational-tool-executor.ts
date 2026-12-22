import { INestApplicationContext } from "@nestjs/common";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import {
  IIncidentFreshnessService,
  INCIDENT_FRESHNESS_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-incident-freshness.service";
import {
  IOperationalMcpService,
  OPERATIONAL_MCP_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-operational-mcp.service";
import {
  IPerformanceService,
  PERFORMANCE_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-performance.service";
import {
  IQueueSchedulerService,
  QUEUE_SCHEDULER_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-queue-scheduler.service";
import {
  IResourceTelemetryService,
  RESOURCE_TELEMETRY_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-resource-telemetry.service";
import {
  ITimelineTraceService,
  TIMELINE_TRACE_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-timeline-trace.service";
import {
  ITopSqlService,
  TOP_SQL_SERVICE,
} from "@orbmetrics/core/operational-mcp/interfaces/i-top-sql.service";
import { OperationalHttpOptions } from "../transport/operational-http-options";

/** Maps each allowlisted tool to exactly one read-only service operation. */
export function createOperationalToolExecutor(
  context: INestApplicationContext,
): OperationalHttpOptions["execute"] {
  const operational = context.get<IOperationalMcpService>(OPERATIONAL_MCP_SERVICE);
  const queues = context.get<IQueueSchedulerService>(QUEUE_SCHEDULER_SERVICE);
  const timeline = context.get<ITimelineTraceService>(TIMELINE_TRACE_SERVICE);
  const performance = context.get<IPerformanceService>(PERFORMANCE_SERVICE);
  const topSql = context.get<ITopSqlService>(TOP_SQL_SERVICE);
  const resources = context.get<IResourceTelemetryService>(RESOURCE_TELEMETRY_SERVICE);
  const incidents = context.get<IIncidentFreshnessService>(INCIDENT_FRESHNESS_SERVICE);

  return async (tool: OperationalMcpTool, input: unknown) => {
    switch (tool) {
      case "system_health":
        return operational.systemHealth();
      case "account_diagnostic":
        return operational.accountDiagnostic(input);
      case "queue_health":
        return queues.queueHealth(input);
      case "scheduler_health":
        return queues.schedulerHealth(input);
      case "integration_timeline":
        return timeline.integrationTimeline(input);
      case "job_trace":
        return timeline.jobTrace(input);
      case "database_health":
        return performance.databaseHealth(input);
      case "top_sql":
        return topSql.topSql(input);
      case "resource_health":
        return resources.resourceHealth(input);
      case "incident_summary":
        return incidents.incidentSummary(input);
      case "data_freshness":
        return incidents.dataFreshness(input);
    }
  };
}
