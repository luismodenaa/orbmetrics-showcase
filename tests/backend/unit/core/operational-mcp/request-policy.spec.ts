import * as assert from "node:assert/strict";
import { it } from "node:test";
import { authenticateOperationalMcp, boundedOperationalPeriod, isOperationalMcpTool, OPERATIONAL_MCP_TOOLS } from "@orbmetrics/core/operational-mcp/helpers/request-policy";

it("falha fechado, compara credencial e aceita revogação por rotação", () => {
  const key = "synthetic-key-123456789012345678901234567890";
  assert.equal(authenticateOperationalMcp(key,key),true);
  assert.equal(authenticateOperationalMcp(key,key+"x"),false);
  assert.equal(authenticateOperationalMcp(key,undefined),false);
  assert.equal(authenticateOperationalMcp("short","short"),false);
  assert.equal(authenticateOperationalMcp("x".repeat(4097),key),false);
});
it("fixa allowlist e janela com máximo de sete dias e 50 registros", () => {
  assert.equal(OPERATIONAL_MCP_TOOLS.length,11);
  for (const tool of OPERATIONAL_MCP_TOOLS) assert.equal(isOperationalMcpTool(tool),true);
  for (const tool of ["sql", "shell", "queue_clear", null]) assert.equal(isOperationalMcpTool(tool),false);
  const now = new Date("2026-11-06T00:00:00Z"), start = new Date(now.getTime()-7*86_400_000);
  assert.equal(boundedOperationalPeriod(start,now,50).limit,50);
  for (const [from,to,limit] of [[start,now,51],[now,now,1],[new Date(start.getTime()-1),now,1],[new Date(NaN),now,1],[start,now,0],[start,now,1.5]] as const)
    assert.throws(() => boundedOperationalPeriod(from,to,limit),/Invalid operational query bounds/);
});
