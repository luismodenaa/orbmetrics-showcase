import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";

export type OperationalAuditErrorCode =
  | "DATABASE_UNAVAILABLE"
  | "BUSY"
  | "OPERATIONAL_UNAVAILABLE"
  | "TIMEOUT"
  | "QUERY_FAILED"
  | "RESPONSE_LIMIT";

export type OperationalAuditOutcome =
  "STARTED" | "SUCCESS" | "DENIED" | "RATE_LIMITED" | "BUSY" | "INVALID" | "FAILED" | "TIMEOUT";

/** Audit entries carry identifiers and digests only; never arguments, tokens or result data. */
export interface OperationalAuditRecord {
  observedAt: string;
  credentialId: string | null;
  tool: OperationalMcpTool | null;
  durationMs: number;
  filterDigest?: string;
  resultCount?: number;
  errorCode?: OperationalAuditErrorCode;
  outcome: OperationalAuditOutcome;
}

export type OperationalAuditWriter = (record: OperationalAuditRecord) => void;
