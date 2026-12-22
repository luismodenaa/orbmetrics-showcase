import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findBusinessWrites } from "./business-write-detector";

describe("customer MCP business-write detector", () => {
  it("detects real persistence, raw SQL, job and network writes", () => {
    const samples = [
      "await this.prisma.order.update({ where: { id }, data });",
      "await tx.item.deleteMany({ where: {} });",
      "await this.orders.create(data);",
      "await prisma.entry.upsert({});",
      "await this.prisma.$executeRaw`delete from orders`;",
      "await this.prisma.$transaction(async () => 1);",
      "await this.queue.add('sync', payload);",
      "enqueueRecompute(ownerId);",
      "const res = await fetch('https://api.example.test');",
      "import axios from 'axios';",
      "const cache = new Map(); await this.entries.delete(id);",
    ];
    for (const sample of samples) {
      assert.notDeepEqual(findBusinessWrites(sample, "mcp-sales-read.service.ts"), [], sample);
    }
  });

  it("does not flag technical in-memory gate and limiter state", () => {
    const limiter = `
      private readonly windows = new Map<string, { start: number; count: number }>();
      private readonly perKey = new Map<string, number>();
      hasRoom() { this.windows.delete(key); this.perKey.delete(key); this.windows.clear(); }
    `;
    assert.deepEqual(findBusinessWrites(limiter, "rate-limiter.ts"), []);
    assert.deepEqual(findBusinessWrites("const seen: Set<string> = new Set(); seen.delete(id);", "x.ts"), []);
  });

  it("ignores writes mentioned only in comments", () => {
    assert.deepEqual(findBusinessWrites("// never call prisma.order.update(\n/* fetch( */ const a = 1;", "x.ts"), []);
  });

  it("allows the lastUsedAt connection write only inside the authorization service", () => {
    const touch = "await this.connections.touchLastUsed(id, now, older);";
    assert.deepEqual(findBusinessWrites(touch, "core/src/customer-mcp/services/mcp-authorization.service.ts"), []);
    assert.deepEqual(findBusinessWrites(touch, "core/src/customer-mcp/services/mcp-sales-read.service.ts"), [
      "connection write outside the authorization service",
    ]);
  });
});
