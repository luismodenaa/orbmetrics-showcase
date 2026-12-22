import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { OperationalAuditWriter } from "../audit/operational-audit";

export interface OperationalCredential {
  id: string;
  secret: string;
}

export interface OperationalHttpOptions {
  credential: () => OperationalCredential;
  execute: (tool: OperationalMcpTool, input: unknown) => Promise<Record<string, unknown>>;
  audit: OperationalAuditWriter;
  version: string;
  timeoutMs?: number;
  clock?: () => number;
}
