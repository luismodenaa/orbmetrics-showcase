import * as assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, mock } from "node:test";
import { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createOperationalHttpServer } from "../../../../../apps/operational-mcp/src/transport/http-server";
import { createMcpEndpoint } from "../../../../../apps/operational-mcp/src/transport/mcp-endpoint";
import { createOperationalAuditSink } from "../../../../../apps/operational-mcp/src/audit/audit-sink";
import { OperationalAuditRecord } from "../../../../../apps/operational-mcp/src/audit/operational-audit";
import { OperationalHttpOptions } from "../../../../../apps/operational-mcp/src/transport/operational-http-options";
import { startOperationalMcp } from "../../../../../apps/operational-mcp/src/bootstrap/start-operational-mcp";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";

// Cobertura focada de caminhos de falha do MCP operacional, escrita de forma independente
// dos specs existentes: escrita de auditoria sem progresso, auditoria fail-closed em
// chamadas sem ferramenta, validação de ferramenta desconhecida, argumentos ausentes,
// contexto ausente e falha de encerramento via handler SIGTERM instalado.

const nodeFs = require("node:fs") as typeof import("node:fs");
const secret = "synthetic-coverage-key-1234567890123456789012345678";
const validBootstrapSecret = "synthetic-bootstrap-key-12345678901234567890";
const ENV_KEYS = [
  "OPERATIONAL_MCP_SECRET",
  "OPERATIONAL_MCP_CREDENTIAL_ID",
  "OPERATIONAL_MCP_PORT",
  "OPERATIONAL_MCP_DATABASE_URL",
  "OPERATIONAL_MCP_AUDIT_PATH",
  "APP_VERSION",
] as const;

const rpc = (method: string, params?: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });

async function startHttp(extra: Partial<OperationalHttpOptions> = {}) {
  const records: OperationalAuditRecord[] = [];
  const executions: Array<{ tool: OperationalMcpTool; input: unknown }> = [];
  const { audit: auditOverride, execute: executeOverride, ...configuration } = extra;
  const server = createOperationalHttpServer({
    version: "synthetic",
    credential: () => ({ id: "qa-reader", secret }),
    audit: (entry) => {
      auditOverride?.(entry);
      records.push(entry);
    },
    execute: async (tool, input) => {
      executions.push({ tool, input });
      return executeOverride
        ? executeOverride(tool, input)
        : { status: "unknown", data: [], observedAt: "2026-11-06T00:00:00Z" };
    },
    ...configuration,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { url, records, executions, close };
}

function post(url: URL, body: string) {
  return fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body,
  });
}

it("audit journal reports a failed write when the descriptor makes no progress and never claims the record", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-qa-"));
  const sink = createOperationalAuditSink(join(directory, "audit.jsonl"));
  const writes = mock.method(nodeFs, "writeSync", () => 0);
  const record = {
    observedAt: "2026-11-06T12:00:00.000Z",
    credentialId: "qa-reader",
    tool: "system_health",
    durationMs: 1,
    outcome: "SUCCESS",
  } as OperationalAuditRecord;
  try {
    assert.throws(() => sink.record(record), /Audit write failed/);
    assert.equal(writes.mock.callCount(), 1);
  } finally {
    writes.mock.restore();
    sink.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("rejects tools/call for an unknown tool with a sanitized error before any execution", async () => {
  const f = await startHttp();
  try {
    const response = await post(
      f.url,
      rpc("tools/call", { name: "drop_everything", arguments: {} }),
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "INVALID_ARGUMENTS" });
    assert.equal(f.executions.length, 0, "no tool runs for an unknown name");
  } finally {
    await f.close();
  }
});

it("rejects a known tool called without arguments through SDK input validation and never executes it", async () => {
  // Observado: a pré-validação do endpoint aceita arguments ausente (arguments ?? {}), mas o SDK rejeita
  // undefined; a resposta é HTTP 200 com isError e nenhuma execução. Comportamento fail-safe, herdado do HEAD.
  const f = await startHttp();
  try {
    const response = await post(f.url, rpc("tools/call", { name: "system_health" }));
    assert.equal(response.status, 200);
    const body = (await response.json()) as { result: { isError?: boolean } };
    assert.equal(body.result.isError, true);
    assert.equal(f.executions.length, 0, "no tool runs when the SDK rejects the input");
  } finally {
    await f.close();
  }
});

it("fails closed with AUDIT_UNAVAILABLE when the success audit of a non-tool request cannot be written", async () => {
  const f = await startHttp({
    audit: (entry) => {
      if (entry.outcome === "SUCCESS" && !entry.tool) throw new Error("synthetic audit failure");
    },
  });
  try {
    const response = await post(f.url, rpc("tools/list"));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "AUDIT_UNAVAILABLE" });
    assert.equal(f.executions.length, 0, "no tool runs when the request cannot be audited");
  } finally {
    await f.close();
  }
});

it("answers OPERATIONAL_UNAVAILABLE without touching audit or tools when the request has no admitted context", async () => {
  const handler = createMcpEndpoint({
    options: {},
    timeoutMs: 1000,
    clock: () => 0,
    audit: { record: () => undefined },
    contexts: { get: () => undefined, finish: () => true },
    gate: {},
  } as unknown as Parameters<typeof createMcpEndpoint>[0]);
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    headersSent: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  const req = { body: JSON.parse(rpc("tools/list")) };
  const pending = handler(
    req as never,
    response as never,
    () => undefined,
  ) as unknown as Promise<void>;
  await pending;
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { error: "OPERATIONAL_UNAVAILABLE" });
});

it("reports a failed graceful shutdown on stderr with exit code 1 and removes its signal handlers", async () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-shutdown-qa-"));
  const port = await new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const assigned = (probe.address() as AddressInfo).port;
      probe.close(() => resolve(assigned));
    });
  });
  const saved = ENV_KEYS.map((key) => process.env[key]);
  process.env.OPERATIONAL_MCP_SECRET = validBootstrapSecret;
  process.env.OPERATIONAL_MCP_CREDENTIAL_ID = "synthetic-reader";
  process.env.OPERATIONAL_MCP_PORT = String(port);
  process.env.OPERATIONAL_MCP_AUDIT_PATH = join(directory, "audit.jsonl");
  delete process.env.OPERATIONAL_MCP_DATABASE_URL;
  delete process.env.APP_VERSION;

  const before = process.listeners("SIGTERM");
  const beforeInt = process.listeners("SIGINT");
  const previousExitCode = process.exitCode;
  let closeAttempts = 0;
  const context = {
    get: () => undefined,
    close: async () => {
      closeAttempts++;
      throw new Error("synthetic close failure");
    },
  } as unknown as INestApplicationContext;
  const nestMock = mock.method(NestFactory, "createApplicationContext", async () => context);
  const stderr = mock.method(process.stderr, "write", () => true);
  try {
    const running = await startOperationalMcp();
    const signal = process.listeners("SIGTERM").find((listener) => !before.includes(listener));
    assert.ok(signal, "bootstrap registers SIGTERM cleanup");
    (signal as () => void)(); // invoke the installed handler only; never emit a process signal
    for (let attempt = 0; process.exitCode !== 1 && attempt < 100; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(process.exitCode, 1);
    assert.equal(closeAttempts, 1);
    assert.ok(
      stderr.mock.calls.some((call) =>
        String(call.arguments[0]).includes("Operational MCP shutdown failed"),
      ),
    );
    assert.equal(
      process.listeners("SIGTERM").some((listener) => !before.includes(listener)),
      false,
    );
    assert.equal(
      process.listeners("SIGINT").some((listener) => !beforeInt.includes(listener)),
      false,
    );
    await running.stop();
    assert.equal(closeAttempts, 1, "stop stays idempotent after the failed handler");
  } finally {
    process.exitCode = previousExitCode;
    stderr.mock.restore();
    nestMock.mock.restore();
    ENV_KEYS.forEach((key, index) => {
      const value = saved[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    rmSync(directory, { recursive: true, force: true });
  }
});
