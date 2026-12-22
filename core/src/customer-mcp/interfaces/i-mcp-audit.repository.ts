import type { McpAuditEntry } from "./mcp-access.types";

export const MCP_AUDIT_REPOSITORY = Symbol("MCP_AUDIT_REPOSITORY");

export interface IMcpAuditRepository {
  record(entry: McpAuditEntry): Promise<void>;
  findExpiredIds(before: Date, limit: number): Promise<string[]>;
  deleteExpiredByIds(ids: string[]): Promise<number>;
}
