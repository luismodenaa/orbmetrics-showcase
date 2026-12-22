import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AddressInfo } from "node:net";
import { request as httpRequest } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  MCP_FRESHNESS_DISCLAIMER,
  MCP_TOOL_NAMES,
  McpAuthorizationError,
  McpToolError,
  type IMcpToolService,
  type McpAdmission,
  type McpToolOutput,
} from "@orbmetrics/core";
import { createCustomerHttpServer, type CustomerHttpOptions } from "@orbmetrics/customer-mcp/transport/http-server";

const TOKEN = "omcp_abcdefghijkl.0123456789012345678901234567890123456789012";
const HOST = "mcp.example.test";
const LOOPBACK = "127.0.0.1";

const OUTPUT: McpToolOutput = {
  data: { accounts: [] },
  resultCount: 0,
  meta: {
    disclaimer: MCP_FRESHNESS_DISCLAIMER,
    requestedPeriod: { period: null, dateFrom: null, dateTo: null },
    effectivePeriod: { dateFrom: null, dateTo: null, kind: "none" },
    timezone: "America/Sao_Paulo",
    currency: "BRL",
    dataThrough: null,
    syncedAt: "unknown",
    coverage: { accountsAuthorized: 0, accountsQueried: 0, accountsWithData: null, status: "unknown" },
    completeness: "unknown",
    omittedFields: [],
    notes: [],
    generatedAt: "2026-11-08T12:00:00.000Z",
  },
};

interface Call {
  tool: string;
  token: unknown;
  args: unknown;
}

function toolsDouble(behavior: (call: Call) => Promise<McpToolOutput> = async () => OUTPUT) {
  const calls: Call[] = [];
  const authentications: unknown[] = [];
  const admit = async (token: unknown): Promise<McpAdmission> => ({
    connectionId: `conn-${String(token)}`,
    ownerId: "owner-1",
    userId: `user-${String(token)}`,
  });
  let authenticate: (token: unknown) => Promise<McpAdmission> = admit;
  const service: IMcpToolService = {
    execute: async (tool, token, args) => {
      const call = { tool, token, args };
      calls.push(call);
      return behavior(call);
    },
    authenticate: async (token) => {
      authentications.push(token);
      return authenticate(token);
    },
  };
  return { service, calls, authentications, onAuthenticate: (next: (token: unknown) => Promise<McpAdmission>) => (authenticate = next) };
}

async function start(tools: IMcpToolService, extra: Partial<CustomerHttpOptions> = {}) {
  const server = createCustomerHttpServer({ tools, version: "test", allowedHosts: [HOST, LOOPBACK], ...extra });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  return {
    url,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const rpc = (method: string, params?: unknown, id: number | string = 1) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
const post = (url: URL, body: string, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body,
  });

async function sdkClient(url: URL, token = TOKEN) {
  const client = new Client({ name: "synthetic-client", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }),
  );
  return client;
}

function statusWithHost(url: URL, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const body = rpc("tools/list");
    const request = httpRequest(
      url,
      {
        method: "POST",
        headers: {
          host,
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "content-length": String(Buffer.byteLength(body)),
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}

function errorCode(result: object): string {
  const text = ((result as { content: unknown }).content as Array<{ text: string }>)[0].text;
  return JSON.parse(text).error.code;
}

describe("customer MCP HTTP transport", () => {
  it("lets a real SDK client initialize, list the ten read-only tools and call one", async () => {
    const { service, calls } = toolsDouble();
    const app = await start(service);
    const client = await sdkClient(app.url);
    try {
      const listed = await client.listTools();
      assert.deepEqual(listed.tools.map((tool) => tool.name), [...MCP_TOOL_NAMES]);
      for (const tool of listed.tools) {
        assert.equal(tool.annotations?.readOnlyHint, true);
        assert.equal(tool.annotations?.destructiveHint, false);
        assert.match(tool.description ?? "", /não representa necessariamente o estado do marketplace em tempo real/);
      }
      assert.match(client.getInstructions() ?? "", /data de referência/);
      assert.equal(client.getServerVersion()?.name, "orbmetrics-customer");
      const result = await client.callTool({ name: "list_accounts", arguments: {} });
      assert.equal(result.isError, undefined);
      assert.deepEqual((result.structuredContent as { data: unknown }).data, { accounts: [] });
      assert.equal((result.structuredContent as { meta: { disclaimer: string } }).meta.disclaimer, MCP_FRESHNESS_DISCLAIMER);
      assert.deepEqual(calls[0], { tool: "list_accounts", token: TOKEN, args: {} });
    } finally {
      await client.close();
      await app.close();
    }
  });

  it("refuses requests before parsing the body when Host, Origin or the bearer are wrong", async () => {
    const { service, calls, authentications } = toolsDouble();
    const app = await start(service, { allowedOrigins: ["https://ok.example.test"] });
    try {
      assert.equal(await statusWithHost(app.url, "evil.example.test"), 403);
      assert.equal(await statusWithHost(app.url, `${LOOPBACK}.evil.example.test`), 403);
      assert.equal(await statusWithHost(app.url, HOST.toUpperCase()), 200);
      assert.equal((await post(app.url, rpc("tools/list"), { origin: "https://evil.example.test" })).status, 403);
      assert.equal((await post(app.url, rpc("tools/list"), { origin: "https://ok.example.test" })).status, 200);
      const missing = await post(app.url, "{ not json", { authorization: "" });
      assert.equal(missing.status, 401);
      assert.equal(missing.headers.get("www-authenticate"), "Bearer");
      assert.equal((await post(app.url, "{ not json", { authorization: "Basic abc" })).status, 401);
      assert.equal((await post(app.url, rpc("tools/list"), { authorization: `Bearer ${"x".repeat(200)}` })).status, 401);
      assert.equal(calls.length, 0);
      assert.equal(authentications.length, 2, "only the two fully valid requests reached authentication");
    } finally {
      await app.close();
    }
  });

  it("answers 401 for initialize/list when the credential is revoked and 503 when authorization is unavailable", async () => {
    const { service, onAuthenticate } = toolsDouble();
    const app = await start(service);
    try {
      onAuthenticate(async () => {
        throw new McpAuthorizationError("UNAUTHENTICATED");
      });
      const revoked = await post(app.url, rpc("tools/list"));
      assert.equal(revoked.status, 401);
      assert.deepEqual(await revoked.json(), { error: "UNAUTHENTICATED" });
      onAuthenticate(async () => {
        throw new McpAuthorizationError("PLAN_REQUIRED");
      });
      assert.equal((await post(app.url, rpc("tools/list"))).status, 401);
      onAuthenticate(async () => {
        throw new Error("db down postgres://secret");
      });
      const down = await post(app.url, rpc("ping"));
      assert.equal(down.status, 503);
      assert.ok(!(await down.text()).includes("secret"));
    } finally {
      await app.close();
    }
  });

  it("rejects invalid envelopes, unknown tools and invalid arguments without executing anything", async () => {
    const { service, calls } = toolsDouble();
    const app = await start(service);
    try {
      const cases: Array<[string, number]> = [
        ["[]", 400],
        [rpc("resources/read"), 400],
        [rpc("tools/call", { name: "run_sql", arguments: {} }), 400],
        [rpc("tools/call", { name: "get_sales_overview", arguments: { extra: 1 } }), 400],
        [rpc("tools/call", { name: "get_sales_overview", arguments: { dateFrom: "2026/10/01" } }), 400],
        [rpc("tools/call", { name: "list_financial_entries", arguments: {} }), 400],
        [rpc("tools/call", { name: "get_financial_dre", arguments: { month: "2026-13" } }), 400],
        [JSON.stringify({ jsonrpc: "2.0", id: "x".repeat(65), method: "ping" }), 400],
      ];
      for (const [body, status] of cases) {
        assert.equal((await post(app.url, body)).status, status, body);
      }
      assert.equal((await post(app.url, "{ not json")).status, 400);
      assert.equal((await post(app.url, "x".repeat(40_000))).status, 400);
      assert.equal(calls.length, 0);
    } finally {
      await app.close();
    }
  });

  it("only accepts POST on /mcp", async () => {
    const app = await start(toolsDouble().service);
    try {
      for (const method of ["GET", "DELETE", "PUT"]) {
        const response = await fetch(app.url, { method, headers: { authorization: `Bearer ${TOKEN}` } });
        assert.equal(response.status, 405);
      }
    } finally {
      await app.close();
    }
  });

  it("returns the same uniform tool error shape for every failure without leaking internals", async () => {
    const failures: Array<[unknown, string]> = [
      [new McpAuthorizationError("FORBIDDEN"), "FORBIDDEN"],
      [new McpAuthorizationError("UNAUTHENTICATED"), "UNAUTHENTICATED"],
      [new McpAuthorizationError("PLAN_REQUIRED"), "PLAN_REQUIRED"],
      [new McpToolError("INVALID_ARGUMENTS", "ads period must end at D-1 or earlier"), "INVALID_ARGUMENTS"],
      [new Error("postgres://user:secret@host failed"), "UNAVAILABLE"],
    ];
    let index = 0;
    const { service } = toolsDouble(async () => {
      throw failures[index++][0];
    });
    const app = await start(service);
    const client = await sdkClient(app.url);
    try {
      for (const [, expected] of failures) {
        const result = await client.callTool({ name: "get_sales_overview", arguments: {} });
        assert.equal(result.isError, true);
        assert.equal(errorCode(result), expected);
        assert.ok(!JSON.stringify(result).includes("secret"));
      }
      index = 3;
      const detailed = await client.callTool({ name: "get_sales_overview", arguments: {} });
      assert.equal(JSON.parse((detailed.content as Array<{ text: string }>)[0].text).error.detail, "ads period must end at D-1 or earlier");
    } finally {
      await client.close();
      await app.close();
    }
  });

  it("refuses responses above the size limit", async () => {
    const { service } = toolsDouble(async () => ({ ...OUTPUT, data: { blob: "x".repeat(70_000) } }));
    const app = await start(service);
    const client = await sdkClient(app.url);
    try {
      const result = await client.callTool({ name: "list_accounts", arguments: {} });
      assert.equal(result.isError, true);
      assert.equal(errorCode(result), "RESPONSE_TOO_LARGE");
    } finally {
      await client.close();
      await app.close();
    }
  });

  it("rate limits per credential and tool with an injected clock and resets each window", async () => {
    let now = Date.parse("2026-11-08T12:00:00.000Z");
    const { service, calls } = toolsDouble();
    const app = await start(service, { clock: () => now });
    const client = await sdkClient(app.url);
    try {
      for (let index = 0; index < 30; index += 1) {
        assert.equal((await client.callTool({ name: "list_accounts", arguments: {} })).isError, undefined);
      }
      const limited = await client.callTool({ name: "list_accounts", arguments: {} });
      assert.equal(errorCode(limited), "RATE_LIMITED");
      assert.equal(calls.length, 30, "the limited call never reached the tool service");
      const other = await client.callTool({ name: "get_sales_overview", arguments: {} });
      assert.equal(other.isError, undefined, "another tool has its own budget");
      now += 60_000;
      assert.equal((await client.callTool({ name: "list_accounts", arguments: {} })).isError, undefined);
    } finally {
      await client.close();
      await app.close();
    }
  });

  it("limits the verified user's aggregate request rate with 429", async () => {
    const { service } = toolsDouble();
    const app = await start(service, { clock: () => 1_000 });
    try {
      let last = 200;
      for (let index = 0; index < 125; index += 1) {
        last = (await post(app.url, rpc("ping"))).status;
      }
      assert.equal(last, 429);
    } finally {
      await app.close();
    }
  });

  it("keeps the concurrency slot until the work settles, even after the caller timed out", async () => {
    // Deferred work per call: each tool invocation is released explicitly, never by a timer.
    const pending: Array<{ release: () => void }> = [];
    const started: Array<() => void> = [];
    const { service, calls } = toolsDouble(
      () =>
        new Promise<McpToolOutput>((resolve) => {
          pending.push({ release: () => resolve(OUTPUT) });
          started.shift()?.();
        }),
    );
    const app = await start(service, { timeoutMs: 50 });
    const client = await sdkClient(app.url);
    try {
      const first = await client.callTool({ name: "list_accounts", arguments: {} });
      assert.equal(errorCode(first), "TIMEOUT");
      const second = await client.callTool({ name: "get_sales_overview", arguments: {} });
      assert.equal(errorCode(second), "TIMEOUT");
      const third = await client.callTool({ name: "get_sales_trend", arguments: {} });
      assert.equal(errorCode(third), "RATE_LIMITED", "both slots are still held by running work");
      assert.equal(calls.length, 2);
      // Settling the timed-out work frees its slot; the next call must then reach the tool.
      pending.forEach((work) => work.release());
      const reachedTool = new Promise<void>((resolve) => started.push(resolve));
      const fourth = client.callTool({ name: "get_sales_trend", arguments: {} });
      await reachedTool;
      assert.equal(calls.length, 3, "the freed slot lets the fourth call execute");
      pending[pending.length - 1]?.release();
      assert.equal((await fourth).isError, undefined);
    } finally {
      await client.close();
      await app.close();
    }
  });

  it("authenticates before the schema or tool lookup: bad token with bad arguments is the same uniform 401", async () => {
    const { service, calls, onAuthenticate } = toolsDouble();
    onAuthenticate(async () => {
      throw new McpAuthorizationError("UNAUTHENTICATED");
    });
    const app = await start(service);
    try {
      const bodies = [
        rpc("tools/call", { name: "run_sql", arguments: { q: "select 1" } }),
        rpc("tools/call", { name: "get_sales_overview", arguments: { extra: 1 } }),
        rpc("tools/call", { name: "get_sales_overview", arguments: { period: "7d" } }),
        rpc("resources/read"),
        "[]",
        "{ not json",
      ];
      const seen = new Set<string>();
      for (const body of bodies) {
        const response = await post(app.url, body);
        assert.equal(response.status, 401, body);
        seen.add(await response.text());
      }
      assert.deepEqual([...seen], [JSON.stringify({ error: "UNAUTHENTICATED" })], "no allowlist or schema oracle without a token");
      assert.equal(calls.length, 0);
    } finally {
      await app.close();
    }
  });

  it("with a valid token the same bad arguments are rejected as 400 after admission", async () => {
    const { service, calls, authentications } = toolsDouble();
    const app = await start(service);
    try {
      assert.equal((await post(app.url, rpc("tools/call", { name: "run_sql", arguments: {} }))).status, 400);
      assert.equal((await post(app.url, "{ not json")).status, 400);
      assert.equal(authentications.length, 2);
      assert.equal(calls.length, 0);
    } finally {
      await app.close();
    }
  });

  it("uses verified ids for quotas: one user's connections share an aggregate budget, other users are unaffected", async () => {
    const { service, onAuthenticate } = toolsDouble();
    onAuthenticate(async (token) => ({ connectionId: `c-${String(token)}`, ownerId: "o", userId: String(token).startsWith("a") ? "user-a" : "user-b" }));
    const app = await start(service, { clock: () => 5_000 });
    try {
      let last = 0;
      for (let index = 0; index < 121; index += 1) {
        last = (await post(app.url, rpc("ping"), { authorization: `Bearer a${index % 2}` })).status;
      }
      assert.equal(last, 429, "two connections of user-a share one aggregate quota");
      assert.equal((await post(app.url, rpc("ping"), { authorization: "Bearer b0" })).status, 200);
    } finally {
      await app.close();
    }
  });

  it("fails closed for new users when the quota table is full and never clears live counters", async () => {
    const { service, onAuthenticate } = toolsDouble();
    onAuthenticate(async (token) => ({ connectionId: `c-${String(token)}`, ownerId: "o", userId: String(token) }));
    const app = await start(service, { clock: () => 9_000, maxTrackedKeys: 2 });
    const ping = (token: string) => post(app.url, rpc("ping"), { authorization: `Bearer ${token}` });
    try {
      for (let index = 0; index < 119; index += 1) {
        assert.equal((await ping("u1")).status, 200);
      }
      assert.equal((await ping("u2")).status, 200);
      assert.equal((await ping("u3")).status, 429, "a new key is refused while the table is full of live windows");
      assert.equal((await ping("u1")).status, 200, "u1 budget survives the saturation (120th)");
      assert.equal((await ping("u1")).status, 429, "u1 is still counted: the counters were not wiped");
    } finally {
      await app.close();
    }
  });

  it("separates forged-credential protection from legitimate quotas, per client address", async () => {
    let now = 1_000;
    const { service, onAuthenticate, calls } = toolsDouble();
    onAuthenticate(async (token) => {
      if (String(token).startsWith("forged")) {
        throw new McpAuthorizationError("UNAUTHENTICATED");
      }
      return { connectionId: "c-legit", ownerId: "o", userId: "user-legit" };
    });
    const app = await start(service, { clock: () => now, trustProxy: true });
    const send = (token: string, address: string) =>
      post(app.url, rpc("ping"), { authorization: `Bearer ${token}`, "x-forwarded-for": address });
    try {
      for (let index = 0; index < 120; index += 1) {
        assert.equal((await send(`forged${index}`, "203.0.113.9")).status, 401);
      }
      assert.equal((await send("forged-next", "203.0.113.9")).status, 429, "the attacking address is throttled");
      assert.equal((await send("legit", "198.51.100.7")).status, 200, "a legitimate address and its quota are untouched");
      assert.equal(calls.length, 0);
      now += 60_000;
      assert.equal((await send("forged-again", "203.0.113.9")).status, 401, "the window expires normally");
    } finally {
      await app.close();
    }
  });

  it("does not count forged attempts of a legitimate user against that user's own quota", async () => {
    const { service, onAuthenticate } = toolsDouble();
    onAuthenticate(async (token) => {
      if (String(token) === "forged") {
        throw new McpAuthorizationError("UNAUTHENTICATED");
      }
      return { connectionId: "c1", ownerId: "o", userId: "user-1" };
    });
    const app = await start(service, { clock: () => 7_000 });
    try {
      for (let index = 0; index < 100; index += 1) {
        assert.equal((await post(app.url, rpc("ping"), { authorization: "Bearer forged" })).status, 401);
      }
      for (let index = 0; index < 120; index += 1) {
        assert.equal((await post(app.url, rpc("ping"), { authorization: "Bearer legit" })).status, 200, `call ${index + 1}`);
      }
      assert.equal((await post(app.url, rpc("ping"), { authorization: "Bearer legit" })).status, 429);
    } finally {
      await app.close();
    }
  });

  it("validates its own options", () => {
    const { service } = toolsDouble();
    assert.throws(() => createCustomerHttpServer({ tools: service, version: "t", allowedHosts: [] }), /Allowed hosts/);
    for (const timeoutMs of [1, 20_000, 1.5]) {
      assert.throws(
        () => createCustomerHttpServer({ tools: service, version: "t", allowedHosts: [HOST], timeoutMs }),
        /Invalid MCP timeout/,
      );
    }
  });
});

/**
 * Admission is bounded BEFORE the credential lookup: a burst of well-formed bearers must not open an
 * unbounded number of pending authentication queries. Everything below is driven by deferreds and events.
 */
interface PendingAuth {
  token: string;
  settle: (outcome: "ok" | "invalid" | "down") => void;
}

function suspendedAuthentication() {
  const pending: PendingAuth[] = [];
  const waiters: Array<{ count: number; resolve: () => void }> = [];
  const executed: string[] = [];
  const service: IMcpToolService = {
    execute: async (tool) => {
      executed.push(tool);
      return OUTPUT;
    },
    authenticate: (token) =>
      new Promise<McpAdmission>((resolve, reject) => {
        const entry: PendingAuth = {
          token: String(token),
          settle: (outcome) => {
            if (outcome === "ok") resolve({ connectionId: `conn-${String(token)}`, ownerId: "owner-1", userId: `user-${String(token)}` });
            else if (outcome === "invalid") reject(new McpAuthorizationError("UNAUTHENTICATED"));
            else reject(new Error("database unavailable"));
          },
        };
        pending.push(entry);
        for (const waiter of waiters.filter((item) => pending.length >= item.count)) waiter.resolve();
      }),
  };
  return {
    service,
    pending,
    executed,
    /** Resolves when `count` authentication queries have been started (an event, not a sleep). */
    started: (count: number) =>
      pending.length >= count ? Promise.resolve() : new Promise<void>((resolve) => waiters.push({ count, resolve })),
  };
}

/**
 * Either every excess request is answered without a credential lookup ("refused"), or one more lookup starts
 * ("leaked"): both are events, so a missing cap fails the test instead of hanging it.
 */
async function refusedWithoutQuery(
  auth: ReturnType<typeof suspendedAuthentication>,
  responses: Array<Promise<Response | null>>,
  leakAt: number,
) {
  const verdict = await Promise.race([
    Promise.all(responses).then(() => "refused" as const),
    auth.started(leakAt).then(() => "leaked" as const),
  ]);
  assert.equal(verdict, "refused", `a lookup beyond the cap was started (pending: ${auth.pending.length})`);
  return Promise.all(responses);
}

const burst = (url: URL, token: string, address: string, signal?: AbortSignal) =>
  post(url, rpc("tools/list"), { authorization: `Bearer ${token}`, "x-forwarded-for": address }).catch((error: unknown) => {
    if (signal?.aborted) return null;
    throw error;
  });
const forwarded = (url: URL, token: string, address: string, signal: AbortSignal) =>
  fetch(url, {
    method: "POST",
    signal,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "x-forwarded-for": address },
    body: rpc("tools/list"),
  });
const wellFormed = (index: number) => `omcp_${String(index).padStart(12, "a")}.${"x".repeat(43)}`;

describe("customer MCP bounds pending authentications before the credential lookup", () => {
  it("per client address: at most 2 pending authentications; the excess is refused at once, without a query", async () => {
    const auth = suspendedAuthentication();
    const app = await start(auth.service, { trustProxy: true });
    try {
      const sent = Array.from({ length: 6 }, (_, index) => burst(app.url, wellFormed(index), "203.0.113.5"));
      await auth.started(2);
      // The four excess requests answer without waiting for any authentication to finish.
      const responses = await refusedWithoutQuery(auth, sent.slice(2), 3);
      assert.equal(auth.pending.length, 2, "only two credential lookups were opened for the address");
      for (const response of responses) {
        assert.equal(response?.status, 429);
        assert.equal(response?.headers.get("retry-after"), "60");
        assert.deepEqual(await response?.json(), { error: "RATE_LIMITED" });
      }
      assert.equal(auth.pending.length, 2, "refusals never reached authenticate");
      assert.deepEqual(auth.executed, []);
      auth.pending.forEach((entry) => entry.settle("ok"));
      const admitted = await Promise.all(sent.slice(0, 2));
      assert.deepEqual(admitted.map((response) => response?.status), [200, 200]);
    } finally {
      await app.close();
    }
  });

  it("across addresses: at most 16 pending authentications in the process", async () => {
    const auth = suspendedAuthentication();
    const app = await start(auth.service, { trustProxy: true });
    try {
      const admitted = Array.from({ length: 16 }, (_, index) => burst(app.url, wellFormed(index), `198.51.100.${Math.floor(index / 2)}`));
      await auth.started(16);
      const [overflow] = await refusedWithoutQuery(auth, [burst(app.url, wellFormed(99), "198.51.100.200")], 17);
      assert.equal(overflow?.status, 429, "the 17th lookup is refused although its address is new");
      assert.equal(overflow?.headers.get("retry-after"), "60");
      assert.equal(auth.pending.length, 16);
      auth.pending.forEach((entry) => entry.settle("ok"));
      assert.ok((await Promise.all(admitted)).every((response) => response?.status === 200));
      assert.deepEqual(auth.executed, []);
    } finally {
      await app.close();
    }
  });

  it("frees the slot when the authentication settles, whether it succeeds, is rejected or fails", async () => {
    const auth = suspendedAuthentication();
    const app = await start(auth.service, { trustProxy: true });
    try {
      for (const outcome of ["ok", "invalid", "down"] as const) {
        const first = burst(app.url, wellFormed(1), "203.0.113.9");
        const second = burst(app.url, wellFormed(2), "203.0.113.9");
        await auth.started(2);
        const [third] = await refusedWithoutQuery(auth, [burst(app.url, wellFormed(3), "203.0.113.9")], 3);
        assert.equal(third?.status, 429, `saturated before ${outcome}`);
        auth.pending.splice(0).forEach((entry) => entry.settle(outcome));
        const statuses = (await Promise.all([first, second])).map((response) => response?.status);
        assert.deepEqual(statuses, outcome === "ok" ? [200, 200] : outcome === "invalid" ? [401, 401] : [503, 503]);
      }
      const later = burst(app.url, wellFormed(7), "203.0.113.9");
      await auth.started(1);
      auth.pending.splice(0).forEach((entry) => entry.settle("ok"));
      assert.equal((await later)?.status, 200, "the address is admitted again after the drain");
    } finally {
      await app.close();
    }
  });

  it("a client that aborts or times out does not free the slot while the lookup is still pending", async () => {
    const auth = suspendedAuthentication();
    const app = await start(auth.service, { trustProxy: true });
    try {
      const controller = new AbortController();
      const aborted = [wellFormed(1), wellFormed(2)].map((token) => forwarded(app.url, token, "203.0.113.20", controller.signal).catch(() => "aborted"));
      await auth.started(2);
      controller.abort();
      assert.deepEqual(await Promise.all(aborted), ["aborted", "aborted"]);
      assert.equal(auth.pending.length, 2, "both lookups are still pending after the callers left");
      const [third] = await refusedWithoutQuery(auth, [burst(app.url, wellFormed(3), "203.0.113.20")], 3);
      assert.equal(third?.status, 429, "the slots are still held");
      auth.pending.splice(0).forEach((entry) => entry.settle("invalid"));
      const next = burst(app.url, wellFormed(4), "203.0.113.20");
      await auth.started(1);
      auth.pending.splice(0).forEach((entry) => entry.settle("ok"));
      assert.equal((await next)?.status, 200, "once the lookups end, the address can authenticate again");
    } finally {
      await app.close();
    }
  });

  it("refused admissions spend no user or tool quota and no failure count; a legitimate user keeps the full budget", async () => {
    const auth = suspendedAuthentication();
    const app = await start(auth.service, { trustProxy: true, clock: () => 4_000 });
    try {
      const flood = Array.from({ length: 150 }, (_, index) => burst(app.url, wellFormed(index), "203.0.113.30"));
      await auth.started(2);
      const refused = (await refusedWithoutQuery(auth, flood.slice(2), 3)).filter((response) => response?.status === 429).length;
      assert.equal(refused, 148);
      auth.pending.splice(0).forEach((entry) => entry.settle("invalid"));
      await Promise.all(flood.slice(0, 2));
      // 150 refused/failed attempts from the address must neither block it for good nor touch another user's quota.
      for (let call = 0; call < 120; call += 1) {
        const legit = burst(app.url, "omcp_legitlegitle.0123456789012345678901234567890123456789012", "198.51.100.77");
        await auth.started(1);
        auth.pending.splice(0).forEach((entry) => entry.settle("ok"));
        assert.equal((await legit)?.status, 200, `call ${call + 1}`);
      }
      const over = burst(app.url, "omcp_legitlegitle.0123456789012345678901234567890123456789012", "198.51.100.77");
      await auth.started(1);
      auth.pending.splice(0).forEach((entry) => entry.settle("ok"));
      assert.equal((await over)?.status, 429, "the user's own aggregate quota still applies after exactly 120 calls");
      assert.deepEqual(auth.executed, []);
    } finally {
      await app.close();
    }
  });
});
