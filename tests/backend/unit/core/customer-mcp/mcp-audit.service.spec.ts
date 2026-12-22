import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IMcpAuditRepository } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-audit.repository";
import type { McpAuditEntry } from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";
import { McpAuditService } from "@orbmetrics/core/customer-mcp/services/mcp-audit.service";
import { NOW } from "./fakes";

class FakeAuditRepository implements IMcpAuditRepository {
  entries: McpAuditEntry[] = [];
  expired: string[][] = [];
  deleted: string[][] = [];
  async record(entry: McpAuditEntry) {
    this.entries.push(entry);
  }
  async findExpiredIds(_before: Date, limit: number) {
    return (this.expired.shift() ?? []).slice(0, limit);
  }
  async deleteExpiredByIds(ids: string[]) {
    this.deleted.push(ids);
    return ids.length;
  }
}

describe("McpAuditService", () => {
  it("stores technical fields with a 90 day expiry", async () => {
    const repository = new FakeAuditRepository();
    await new McpAuditService(repository).record(
      {
        connectionId: "c1",
        ownerId: "o1",
        userId: "u1",
        tool: "list_accounts",
        outcome: "SUCCESS",
        errorCode: null,
        durationMs: 12,
        resultCount: 3,
      },
      NOW,
    );
    assert.equal(repository.entries[0].expiresAt.getTime(), NOW.getTime() + 90 * 86_400_000);
    assert.deepEqual(Object.keys(repository.entries[0]).sort(), [
      "connectionId", "durationMs", "errorCode", "expiresAt", "outcome", "ownerId", "resultCount", "tool", "userId",
    ]);
  });

  it("purges sequentially in bounded batches and reports when the limit is reached", async () => {
    const repository = new FakeAuditRepository();
    repository.expired = [["a", "b"], ["c", "d"], ["e", "f"]];
    const limited = await new McpAuditService(repository).purgeExpired(2, 2);
    assert.deepEqual(limited, { mcpAuditEventsDeleted: 4, mcpAuditPurgeLimitReached: true });
    repository.expired = [["x", "y"], ["z"]];
    const drained = await new McpAuditService(repository).purgeExpired(2, 5);
    assert.deepEqual(drained, { mcpAuditEventsDeleted: 3, mcpAuditPurgeLimitReached: false });
    repository.expired = [];
    assert.deepEqual(await new McpAuditService(repository).purgeExpired(), {
      mcpAuditEventsDeleted: 0,
      mcpAuditPurgeLimitReached: false,
    });
  });
});
