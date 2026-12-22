import * as z from "zod/v4";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";

const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const traceName = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const healthName = z
  .string()
  .max(128)
  .regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,15}$/);
const instant = z
  .string()
  .datetime()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
const period = z.object({ from: instant, to: instant }).strict();
const limit = z.number().int().min(1).max(50).optional();
const page = {
  from: instant.optional(),
  to: instant.optional(),
  limit,
  cursor: z.string().max(2048).optional(),
};

/** Fixed allowlist: one strict runtime schema per tool, keyed by tool name. */
export const OPERATIONAL_TOOL_SCHEMAS = {
  system_health: z.object({}).strict(),
  queue_health: z.object({ queueName: healthName.optional(), period: period.optional() }).strict(),
  scheduler_health: z
    .object({ schedulerName: healthName.optional(), period: period.optional() })
    .strict(),
  account_diagnostic: z
    .object({ userId: accountId.optional(), marketplaceAccountId: accountId.optional() })
    .strict()
    .refine(
      (value) => Number(Boolean(value.userId)) + Number(Boolean(value.marketplaceAccountId)) === 1,
    ),
  integration_timeline: z.object({ marketplaceAccountId: traceName, ...page }).strict(),
  job_trace: z.object({ queueName: traceName, jobId: traceName, ...page }).strict(),
  database_health: z.object({}).strict(),
  top_sql: z
    .object({
      sortBy: z.enum(["total_time", "mean_time", "calls", "reads"]).optional(),
      period: period.optional(),
      limit,
    })
    .strict(),
  resource_health: z
    .object({
      service: z
        .enum(["orbmetrics-api", "orbmetrics-workers-realtime", "orbmetrics-workers-heavy"])
        .optional(),
      period: period.optional(),
      limit,
    })
    .strict(),
  incident_summary: z
    .object({
      from: instant.optional(),
      to: instant.optional(),
      queueName: healthName.optional(),
      marketplace: z.enum(["MERCADO_LIVRE", "SHOPEE", "AMAZON", "MAGALU"]).optional(),
    })
    .strict(),
  data_freshness: z
    .object({
      marketplaceAccountId: traceName.optional(),
      domain: z.enum(["sales", "items", "visits", "ads"]).optional(),
    })
    .strict(),
} satisfies Record<OperationalMcpTool, z.ZodType>;
