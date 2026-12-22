import * as assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BillingPlan } from "@prisma/client";
import { MCP_TOOL_NAMES } from "@orbmetrics/core";
import { findBusinessWrites } from "./business-write-detector";
import { generateMcpToken } from "@orbmetrics/core/customer-mcp/helpers/mcp-token";
import type { McpAuditEntry } from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";
import { McpAuditService } from "@orbmetrics/core/customer-mcp/services/mcp-audit.service";
import { McpAuthorizationService } from "@orbmetrics/core/customer-mcp/services/mcp-authorization.service";
import { McpToolService } from "@orbmetrics/core/customer-mcp/services/mcp-tool.service";
import { createCustomerHttpServer } from "@orbmetrics/customer-mcp/transport/http-server";
import {
  account,
  FakeAccessRepository,
  FakeConnectionRepository,
  ownerIdentity,
  proSubscription,
} from "../../core/customer-mcp/fakes";

const repositoryRoot = resolve(__dirname, "../../../../../");

async function realStack() {
  const connections = new FakeConnectionRepository();
  const access = new FakeAccessRepository();
  const accessEndsAt = new Date(Date.now() + 60 * 60 * 1000);
  access.subscriptions.set("owner-1", proSubscription({ accessEndsAt }));
  access.identities.set("owner-1", ownerIdentity("owner-1"));
  access.accounts.set("owner-1", [account("acc-1"), account("acc-2")]);
  const generated = generateMcpToken();
  const record = await connections.create({
    ownerId: "owner-1",
    userId: "owner-1",
    name: "Cliente",
    publicId: generated.publicId,
    tokenHash: generated.tokenHash,
    expiresAt: accessEndsAt,
    accountIds: ["acc-1"],
  });
  const audit: McpAuditEntry[] = [];
  const reads = {
    overview: async () => ({ data: { summary: { totalOrders: 3 } }, resultCount: 1, accountsQueried: 1, coverageStatus: "unknown" as const }),
  };
  const noop = new Proxy({}, { get: () => async () => ({ data: {}, resultCount: 0, accountsQueried: 0, coverageStatus: "unknown" }) });
  const tools = new McpToolService(
    new McpAuthorizationService(connections, access),
    { ...reads } as never,
    noop as never,
    noop as never,
    new McpAuditService({
      record: async (entry) => {
        audit.push(entry);
      },
      findExpiredIds: async () => [],
      deleteExpiredByIds: async () => 0,
    }),
  );
  const server = createCustomerHttpServer({ tools, version: "smoke", allowedHosts: ["127.0.0.1"] });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  const connect = async (token: string) => {
    const client = new Client({ name: "smoke", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return client;
  };
  return {
    url,
    connect,
    token: generated.token,
    connections,
    access,
    record,
    accessEndsAt,
    audit,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("customer MCP end to end with a real SDK client", () => {
  it("initializes, lists the allowlist, calls a tool and audits technically", async () => {
    const stack = await realStack();
    const client = await stack.connect(stack.token);
    try {
      assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name), [...MCP_TOOL_NAMES]);
      assert.equal(stack.connections.touches.length, 0, "initialize and tools/list never mark the connection as used");
      const result = await client.callTool({ name: "get_sales_overview", arguments: { period: "7d" } });
      assert.equal(result.isError, undefined);
      assert.equal(stack.connections.touches.length, 0, "a summary without proven data presence does not mark use");
      const payload = result.structuredContent as { data: unknown; meta: { coverage: { accountsAuthorized: number }; disclaimer: string } };
      assert.deepEqual(payload.data, { summary: { totalOrders: 3 } });
      assert.equal(payload.meta.coverage.accountsAuthorized, 1);
      assert.match(payload.meta.disclaimer, /sincroniza os dados de forma recorrente/);
      const accounts = await client.callTool({ name: "list_accounts", arguments: {} });
      assert.deepEqual(
        ((accounts.structuredContent as { data: { accounts: Array<{ id: string }> } }).data.accounts).map((item) => item.id),
        ["acc-1"],
      );
      assert.deepEqual(stack.audit.map((entry) => [entry.tool, entry.outcome]), [["get_sales_overview", "SUCCESS"], ["list_accounts", "SUCCESS"]]);
      assert.ok(!JSON.stringify(stack.audit).includes(stack.token));
      // Previously every authorize touched lastUsedAt (3 touches: initialize/list/calls). Now only a successful
      // query with proven data presence does: the sales mock has no proof, list_accounts proves 1 account.
      assert.deepEqual(stack.connections.touches.map((touch) => touch.id), [stack.record.id]);
    } finally {
      await client.close();
      await stack.close();
    }
  });

  it("stops answering the very next call after revocation, downgrade, expiry or scope loss", async () => {
    const stack = await realStack();
    const client = await stack.connect(stack.token);
    // Admission now runs on every HTTP request (before the body), so credential and plan failures
    // surface as a 401 with the uniform code instead of a tool-level error (previously only tool errors).
    const code = async () => {
      try {
        const result = await client.callTool({ name: "list_accounts", arguments: {} });
        return result.isError ? JSON.parse((result.content as Array<{ text: string }>)[0].text).error.code : "OK";
      } catch (error) {
        const match = /"error":"([A-Z_]+)"/.exec(String((error as Error).message));
        assert.equal((error as { code?: number }).code, 401);
        return match?.[1] ?? "UNKNOWN";
      }
    };
    try {
      assert.equal(await code(), "OK");
      stack.access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START, accessEndsAt: stack.accessEndsAt }));
      assert.equal(await code(), "PLAN_REQUIRED");
      stack.access.subscriptions.set("owner-1", proSubscription({ accessEndsAt: stack.accessEndsAt }));
      assert.equal(await code(), "OK");
      stack.access.accounts.set("owner-1", [account("acc-1", { isActive: false })]);
      const emptied = await client.callTool({ name: "get_sales_overview", arguments: { marketplaceAccountIds: ["acc-1"] } });
      assert.equal(JSON.parse((emptied.content as Array<{ text: string }>)[0].text).error.code, "FORBIDDEN");
      stack.access.accounts.set("owner-1", [account("acc-1")]);
      await stack.connections.revoke(stack.record.id, "owner-1", "owner-1", new Date());
      assert.equal(await code(), "UNAUTHENTICATED");
      await assert.rejects(stack.connect(stack.token));
    } finally {
      await client.close();
      await stack.close();
    }
  });

  it("rejects web, support, admin and operational style credentials", async () => {
    const stack = await realStack();
    try {
      for (const token of ["eyJhbGciOiJIUzI1NiJ9.eyJwdXJwb3NlIjoic3VwcG9ydF9hY2Nlc3MifQ.sig", "a".repeat(64), "omcp_short.token"]) {
        const response = await fetch(stack.url, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        });
        assert.equal(response.status, 401);
      }
    } finally {
      await stack.close();
    }
  });

  it("answers an invalid token with invalid arguments as the same uniform 401, before any schema lookup", async () => {
    const stack = await realStack();
    try {
      const forged = `omcp_${"a".repeat(12)}.${"b".repeat(43)}`;
      const send = (token: string, name: string, args: object) =>
        fetch(stack.url, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
        });
      const bad = await send(forged, "run_sql", { nope: true });
      const good = await send(forged, "get_sales_overview", { period: "7d" });
      assert.equal(bad.status, 401);
      assert.equal(good.status, 401);
      assert.equal(await bad.text(), await good.text());
      assert.equal((await send(stack.token, "run_sql", {})).status, 400, "an authenticated caller gets the validation error");
      assert.equal(stack.connections.touches.length, 0);
    } finally {
      await stack.close();
    }
  });

  it("keeps the read path free of business writes", () => {
    const files = [
      ...walk(join(repositoryRoot, "core/src/ads-analytics")),
      ...walk(join(repositoryRoot, "core/src/dashboard-analytics")),
      join(repositoryRoot, "core/src/customer-mcp/repositories/mcp-sales-snapshot.repository.ts"),
      ...["mcp-ads-read", "mcp-sales-read", "mcp-financial-read", "mcp-tool", "mcp-authorization"].map((name) =>
        join(repositoryRoot, `core/src/customer-mcp/services/${name}.service.ts`),
      ),
      ...walk(join(repositoryRoot, "apps/customer-mcp/src")),
    ];
    const offenders = files.filter((file) => findBusinessWrites(readFileSync(file, "utf8"), file).length > 0);
    assert.deepEqual(offenders, []);
    assert.ok(files.length > 20);
  });
});
