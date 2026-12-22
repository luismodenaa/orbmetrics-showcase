import * as assert from "node:assert/strict";
import { it, mock } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { spawnSync } from "node:child_process";
import { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import { INestApplicationContext } from "@nestjs/common";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { OPERATIONAL_MCP_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-operational-mcp.service';
import { QUEUE_SCHEDULER_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-queue-scheduler.service';
import { TIMELINE_TRACE_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-timeline-trace.service';
import { PERFORMANCE_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-performance.service';
import { TOP_SQL_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-top-sql.service';
import { RESOURCE_TELEMETRY_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-resource-telemetry.service';
import { INCIDENT_FRESHNESS_SERVICE } from '@orbmetrics/core/operational-mcp/interfaces/i-incident-freshness.service';
import { startOperationalMcp } from "../../../../../apps/operational-mcp/src/main";

const VALID_SECRET = "synthetic-bootstrap-key-12345678901234567890";
const ENV_KEYS = ["OPERATIONAL_MCP_SECRET", "OPERATIONAL_MCP_CREDENTIAL_ID", "OPERATIONAL_MCP_PORT",
  "OPERATIONAL_MCP_DATABASE_URL", "OPERATIONAL_MCP_AUDIT_PATH", "APP_VERSION"] as const;
const auditModule = require("../../../../../apps/operational-mcp/src/audit/audit-sink");
const createAuditSink = auditModule.createOperationalAuditSink as typeof import("../../../../../apps/operational-mcp/src/audit/audit-sink").createOperationalAuditSink;

function trackAuditClose() {
  let closes = 0;
  const patch = mock.method(auditModule, "createOperationalAuditSink", (path: string, maxBytes?: number) => {
    const sink = createAuditSink(path, maxBytes);
    return { ...sink, close() { closes++; sink.close(); } };
  });
  return { patch, closes: () => closes };
}

function setEnv(values: Partial<Record<typeof ENV_KEYS[number], string | undefined>>) {
  const saved = ENV_KEYS.map(key => process.env[key]);
  for (const key of ENV_KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  return () => ENV_KEYS.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]!; });
}

async function unusedPort() {
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

function contextDouble(close: () => Promise<void> = async () => undefined) {
  const envelope = { status: "unknown", data: [], observedAt: "2026-11-06T12:00:00.000Z" };
  const methods = (names: string[]) => Object.fromEntries(names.map(name => [name, async () => envelope]));
  const services = new Map<unknown, object>([
    [OPERATIONAL_MCP_SERVICE, methods(["systemHealth", "accountDiagnostic"])],
    [QUEUE_SCHEDULER_SERVICE, methods(["queueHealth", "schedulerHealth"])],
    [TIMELINE_TRACE_SERVICE, methods(["integrationTimeline", "jobTrace"])],
    [PERFORMANCE_SERVICE, methods(["databaseHealth"])],
    [TOP_SQL_SERVICE, methods(["topSql"])],
    [RESOURCE_TELEMETRY_SERVICE, methods(["resourceHealth"])],
    [INCIDENT_FRESHNESS_SERVICE, methods(["incidentSummary", "dataFreshness"])],
  ]);
  let closeCount = 0;
  // The bootstrap boundary expects Nest's context; this small double only resolves the seven injected service tokens.
  const context = {
    get<T>(token: unknown): T {
      const service = services.get(token);
      if (!service) throw new Error("Unexpected DI token");
      return service as T;
    },
    async close() { closeCount++; await close(); },
  } as unknown as INestApplicationContext;
  return { context, closeCount: () => closeCount };
}

async function sdkCallAllTools(url: URL) {
  const client = new Client({ name: "synthetic-bootstrap-client", version: "1" });
  const args: Array<[string, Record<string, unknown>]> = [
    ["system_health", {}], ["account_diagnostic", { marketplaceAccountId: "synthetic-account" }],
    ["queue_health", {}], ["scheduler_health", {}], ["integration_timeline", { marketplaceAccountId: "synthetic-account" }],
    ["job_trace", { queueName: "marketplace.orders.reconcile", jobId: "synthetic-job" }],
    ["database_health", {}], ["top_sql", {}], ["resource_health", {}], ["incident_summary", {}], ["data_freshness", {}],
  ];
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${VALID_SECRET}` } } }));
  try {
    for (const [name, arguments_] of args) {
      const result = await client.callTool({ name, arguments: arguments_ });
      assert.equal(result.isError, undefined, `${name} should complete through the real SDK transport`);
      assert.ok(result.structuredContent && typeof result.structuredContent === "object");
    }
    return client.getServerVersion();
  } finally { await client.close(); }
}

it("rejeita credencial e porta inválidas antes de abrir banco", async () => {
  const keys = ["OPERATIONAL_MCP_SECRET", "OPERATIONAL_MCP_CREDENTIAL_ID", "OPERATIONAL_MCP_PORT", "OPERATIONAL_MCP_DATABASE_URL"] as const;
  const saved = keys.map(k => process.env[k]);
  try {
    delete process.env.OPERATIONAL_MCP_DATABASE_URL;
    process.env.OPERATIONAL_MCP_SECRET = "short"; process.env.OPERATIONAL_MCP_CREDENTIAL_ID = "test";
    await assert.rejects(startOperationalMcp(), /credential/);
    process.env.OPERATIONAL_MCP_SECRET = "synthetic-secret-12345678901234567890";
    process.env.OPERATIONAL_MCP_CREDENTIAL_ID = "invalid id";
    await assert.rejects(startOperationalMcp(), /credential/);
    process.env.OPERATIONAL_MCP_CREDENTIAL_ID = "test"; process.env.OPERATIONAL_MCP_PORT = "80";
    await assert.rejects(startOperationalMcp(), /port/);
  } finally { keys.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; }); }
});

it("requires an audit path before creating the Nest context", async () => {
  const restoreEnv = setEnv({ OPERATIONAL_MCP_SECRET: VALID_SECRET, OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader",
    OPERATIONAL_MCP_PORT: "3344", OPERATIONAL_MCP_AUDIT_PATH: undefined, OPERATIONAL_MCP_DATABASE_URL: undefined });
  let contextCalls = 0;
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => {
    contextCalls++; throw new Error("must not create context");
  });
  try {
    await assert.rejects(startOperationalMcp(), /path is required/);
    assert.equal(contextCalls, 0);
  } finally { nestMock.mock.restore(); restoreEnv(); }
});

it("uses the sanitized entrypoint error when startup fails as a process main", () => {
  const child = spawnSync(process.execPath, ["-r", require.resolve("ts-node/register"), "-r", require.resolve("tsconfig-paths/register"),
    "apps/operational-mcp/src/main.ts"], {
    // This child compiles TypeScript before reaching the CLI guard. Under NYC
    // and a shared CPU budget that compilation can exceed 15s; it is not an
    // application startup SLA. Keep the exit code and privacy assertions strict.
    cwd: process.cwd(), encoding: "utf8", timeout: 60_000,
    env: { PATH: process.env.PATH ?? "", NODE_OPTIONS: "--v8-pool-size=1", TS_NODE_PROJECT: "tests/tsconfig.json",
      OPERATIONAL_MCP_SECRET: "synthetic-too-short", OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader", OPERATIONAL_MCP_DATABASE_URL: "" },
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /Operational MCP startup failed/);
  assert.equal(child.stderr.includes("synthetic-too-short"), false);
});

it("inicia bootstrap real no loopback, atende as onze tools pelo SDK e encerra por SIGTERM uma única vez", async () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-bootstrap-"));
  const restoreEnv = setEnv({ OPERATIONAL_MCP_SECRET: VALID_SECRET, OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader",
    OPERATIONAL_MCP_PORT: String(await unusedPort()), OPERATIONAL_MCP_AUDIT_PATH: join(directory, "audit.jsonl"),
    OPERATIONAL_MCP_DATABASE_URL: undefined, APP_VERSION: "1.2.3" });
  const before = process.listeners("SIGTERM");
  const beforeInt = process.listeners("SIGINT");
  const fake = contextDouble();
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => fake.context);
  const auditSpy = trackAuditClose();
  let running: Awaited<ReturnType<typeof startOperationalMcp>> | undefined;
  try {
    running = await startOperationalMcp();
    const port = (running.server.address() as AddressInfo).port;
    const version = await sdkCallAllTools(new URL(`http://127.0.0.1:${port}/mcp`));
    assert.equal(version?.version, "1.2.3");
    const signal = process.listeners("SIGTERM").find(listener => !before.includes(listener));
    assert.ok(signal, "bootstrap registers graceful SIGTERM cleanup");
    (signal as () => void)(); // invoke only the installed handler; never emit a process signal
    for (let attempt = 0; (fake.closeCount() === 0 || auditSpy.closes() === 0) && attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(fake.closeCount(), 1);
    assert.equal(process.listeners("SIGTERM").some(listener => !before.includes(listener)), false);
    assert.equal(process.listeners("SIGINT").some(listener => !beforeInt.includes(listener)), false);
    await running.stop();
    assert.equal(fake.closeCount(), 1, "stop remains idempotent after the signal handler");
    assert.equal(auditSpy.closes(), 1);
    const lines = readFileSync(join(directory, "audit.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.equal(lines.filter((line: { outcome: string; tool: string | null }) => line.outcome === "SUCCESS" && line.tool !== null).length, 11);
    assert.ok(!JSON.stringify(lines).includes(VALID_SECRET));
  } finally {
    if (running) await running.stop();
    auditSpy.patch.mock.restore(); nestMock.mock.restore(); restoreEnv(); rmSync(directory, { recursive: true, force: true });
  }
});

it("publishes an unknown server version when APP_VERSION is not safe", async () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-bootstrap-version-"));
  const restoreEnv = setEnv({ OPERATIONAL_MCP_SECRET: VALID_SECRET, OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader",
    OPERATIONAL_MCP_PORT: String(await unusedPort()), OPERATIONAL_MCP_AUDIT_PATH: join(directory, "audit.jsonl"),
    OPERATIONAL_MCP_DATABASE_URL: undefined, APP_VERSION: "token synthetic-private-value" });
  const fake = contextDouble();
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => fake.context);
  const auditSpy = trackAuditClose();
  const beforeSignal = process.listeners("SIGINT");
  const beforeTerm = process.listeners("SIGTERM");
  let running: Awaited<ReturnType<typeof startOperationalMcp>> | undefined;
  try {
    running = await startOperationalMcp();
    delete process.env.OPERATIONAL_MCP_CREDENTIAL_ID;
    assert.equal((await fetch(`http://127.0.0.1:${(running.server.address() as AddressInfo).port}/mcp`, {
      method: "POST", headers: { authorization: `Bearer ${VALID_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })).status, 401, "missing credential identity fails closed after startup");
    process.env.OPERATIONAL_MCP_CREDENTIAL_ID = "synthetic-reader";
    delete process.env.OPERATIONAL_MCP_SECRET;
    assert.equal((await fetch(`http://127.0.0.1:${(running.server.address() as AddressInfo).port}/mcp`, {
      method: "POST", headers: { authorization: `Bearer ${VALID_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })).status, 401, "missing secret fails closed after startup");
    process.env.OPERATIONAL_MCP_SECRET = VALID_SECRET;
    const client = new Client({ name: "synthetic-version-client", version: "1" });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(running.server.address() as AddressInfo).port}/mcp`),
        { requestInit: { headers: { authorization: `Bearer ${VALID_SECRET}` } } }));
      assert.equal(client.getServerVersion()?.version, "unknown");
    } finally { await client.close(); }
    const signal = process.listeners("SIGINT").find(listener => !beforeSignal.includes(listener));
    assert.ok(signal, "bootstrap registers graceful SIGINT cleanup");
    (signal as () => void)();
    for (let attempt = 0; (fake.closeCount() === 0 || auditSpy.closes() === 0) && attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(fake.closeCount(), 1);
    assert.equal(auditSpy.closes(), 1);
    assert.equal(process.listeners("SIGINT").some(listener => !beforeSignal.includes(listener)), false);
    assert.equal(process.listeners("SIGTERM").some(listener => !beforeTerm.includes(listener)), false);
    assert.equal(readFileSync(join(directory, "audit.jsonl"), "utf8").includes(VALID_SECRET), false);
  } finally {
    if (running) await running.stop();
    auditSpy.patch.mock.restore(); nestMock.mock.restore(); restoreEnv(); rmSync(directory, { recursive: true, force: true });
  }
});

it("closes context and audit journal when listen fails because the address is occupied", async () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-bootstrap-listen-"));
  const blocker = createServer();
  await new Promise<void>(resolve => blocker.listen(0, "127.0.0.1", resolve));
  const occupiedPort = (blocker.address() as AddressInfo).port;
  const restoreEnv = setEnv({ OPERATIONAL_MCP_SECRET: VALID_SECRET, OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader",
    OPERATIONAL_MCP_PORT: String(occupiedPort), OPERATIONAL_MCP_AUDIT_PATH: join(directory, "audit.jsonl"),
    OPERATIONAL_MCP_DATABASE_URL: undefined });
  const fake = contextDouble();
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => fake.context);
  const auditSpy = trackAuditClose();
  try {
    await assert.rejects(startOperationalMcp());
    assert.equal(fake.closeCount(), 1, "context is closed after bind error");
    assert.equal(auditSpy.closes(), 1, "audit journal closes after bind error");
  } finally {
    auditSpy.patch.mock.restore(); nestMock.mock.restore(); restoreEnv();
    await new Promise<void>(resolve => blocker.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
});

it("closes the audit journal when Nest application-context startup rejects", async () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-bootstrap-nest-"));
  const path = join(directory, "audit.jsonl");
  const restoreEnv = setEnv({ OPERATIONAL_MCP_SECRET: VALID_SECRET, OPERATIONAL_MCP_CREDENTIAL_ID: "synthetic-reader",
    OPERATIONAL_MCP_PORT: "3344", OPERATIONAL_MCP_AUDIT_PATH: path, OPERATIONAL_MCP_DATABASE_URL: undefined });
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => { throw new Error("synthetic Nest failure"); });
  const auditSpy = trackAuditClose();
  try {
    await assert.rejects(startOperationalMcp(), /synthetic Nest failure/);
    assert.equal(auditSpy.closes(), 1);
  } finally { auditSpy.patch.mock.restore(); nestMock.mock.restore(); restoreEnv(); rmSync(directory, { recursive: true, force: true }); }
});
