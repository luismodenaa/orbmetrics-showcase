import { createHash, timingSafeEqual } from "node:crypto";

/** Closed list: this module exposes no execution or data access by itself. */
export const OPERATIONAL_MCP_TOOLS = [
  "system_health",
  "queue_health",
  "scheduler_health",
  "account_diagnostic",
  "integration_timeline",
  "job_trace",
  "database_health",
  "top_sql",
  "resource_health",
  "incident_summary",
  "data_freshness",
] as const;
export type OperationalMcpTool = (typeof OPERATIONAL_MCP_TOOLS)[number];

/** Configure only a dedicated key; rotating it immediately rejects the old key. */
export function authenticateOperationalMcp(provided: unknown, configured: unknown): boolean {
  if (
    typeof configured !== "string" ||
    Buffer.byteLength(configured) < 32 ||
    typeof provided !== "string" ||
    provided.length > 4096
  ) {
    return false;
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(provided), digest(configured));
}

export function isOperationalMcpTool(value: unknown): value is OperationalMcpTool {
  return typeof value === "string" && OPERATIONAL_MCP_TOOLS.some((tool) => tool === value);
}

/** Enforce half-open UTC window and fixed bounds before any query is dispatched. */
export function boundedOperationalPeriod(
  from: Date,
  to: Date,
  limit: number,
): { from: Date; to: Date; limit: number } {
  const start = from.getTime(),
    end = to.getTime();
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    end - start > 7 * 86_400_000 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  ) {
    throw new Error("Invalid operational query bounds");
  }
  return { from, to, limit };
}
