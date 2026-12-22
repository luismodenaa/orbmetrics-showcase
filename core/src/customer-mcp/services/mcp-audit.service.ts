import { Inject, Injectable } from "@nestjs/common";
import { MCP_LIMITS } from "../helpers/mcp-tool-catalog";
import { IMcpAuditRepository, MCP_AUDIT_REPOSITORY } from "../interfaces/i-mcp-audit.repository";
import type { McpAuditEntry } from "../interfaces/mcp-access.types";

@Injectable()
export class McpAuditService {
  constructor(@Inject(MCP_AUDIT_REPOSITORY) private readonly repository: IMcpAuditRepository) {}

  /** Technical audit only: ids, tool, outcome, duration and volume. */
  record(entry: Omit<McpAuditEntry, "expiresAt">, now = new Date()): Promise<void> {
    return this.repository.record({
      ...entry,
      expiresAt: new Date(now.getTime() + MCP_LIMITS.auditRetentionDays * 86_400_000),
    });
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{ mcpAuditEventsDeleted: number; mcpAuditPurgeLimitReached: boolean }> {
    const before = new Date();
    let deleted = 0;
    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(before, batchSize);
      if (ids.length === 0) {
        break;
      }
      deleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) {
        break;
      }
    }
    return { mcpAuditEventsDeleted: deleted, mcpAuditPurgeLimitReached: batches === maxBatches };
  }
}
