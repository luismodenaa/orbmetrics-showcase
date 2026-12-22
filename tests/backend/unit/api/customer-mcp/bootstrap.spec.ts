import * as assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { it, mock } from "node:test";
import { NestFactory } from "@nestjs/core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_TOOL_SERVICE } from "@orbmetrics/core";
import { startCustomerMcp } from "../../../../../apps/customer-mcp/src/bootstrap/start-customer-mcp";

// Bootstrap real do processo customer MCP, com o único recurso externo substituído: o contêiner Nest
// com o banco dedicado. O contexto de teste resolve somente o serviço de ferramentas e registra o
// fechamento. O listener é real, em loopback e porta efêmera; nenhuma conexão com Postgres/Redis
// é aberta, e nenhum sinal de processo é emitido.

const SYNTHETIC_ENV = {
  CUSTOMER_MCP_ALLOWED_HOSTS: "127.0.0.1",
  CUSTOMER_MCP_DATABASE_URL: "postgresql://qa-synthetic:qa-synthetic@127.0.0.1:1/qa",
  APP_VERSION: "bootstrap-test",
};

const ENV_KEYS = ["CUSTOMER_MCP_PORT", "CUSTOMER_MCP_BIND", "CUSTOMER_MCP_ALLOWED_HOSTS", "CUSTOMER_MCP_ALLOWED_ORIGINS", "CUSTOMER_MCP_DATABASE_URL", "CUSTOMER_MCP_TRUSTED_PROXY_CIDRS", "APP_VERSION"];

function withEnv<T>(values: Record<string, string | undefined>, run: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
  return run().finally(() => {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}

/** Porta livre do loopback, reservada e liberada antes do bootstrap escutar nela. */
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Contêiner de teste: resolve só o serviço de ferramentas e conta fechamentos. */
function containerDouble() {
  let closes = 0;
  const tools = {
    // The transport needs a real admission (connection, owner and user identity) for every request.
    authenticate: async (token: unknown) => ({ connectionId: "conn-bootstrap", ownerId: "owner-1", userId: String(token) }),
    execute: async () => ({ data: { accounts: [] }, resultCount: 0, meta: {} }),
  };
  const context = {
    get: (token: unknown) => {
      if (token === MCP_TOOL_SERVICE) return tools;
      throw new Error("unexpected provider in bootstrap test");
    },
    close: async () => {
      closes += 1;
    },
  };
  return { context, closes: () => closes };
}

it("sobe o processo no loopback, responde initialize e tools/list e fecha o contêiner uma vez", async () => {
  const port = await freePort();
  const container = containerDouble();
  const create = mock.method(NestFactory, "createApplicationContext", async () => container.context as never);
  await withEnv({ ...SYNTHETIC_ENV, CUSTOMER_MCP_PORT: String(port) }, async () => {
    const running = await startCustomerMcp();
    try {
      const address = running.server.address() as AddressInfo;
      assert.equal(address.address, "127.0.0.1", "the process binds to loopback only");
      const client = new Client({ name: "qa-bootstrap", version: "1" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), {
          requestInit: { headers: { authorization: "Bearer omcp_bootstrap_probe" } },
        }),
      );
      const tools = await client.listTools();
      assert.equal(tools.tools.length, 10, "the allowlist exposes exactly the ten read-only tools");
      await client.close();
      await running.stop();
      await running.stop();
      assert.equal(container.closes(), 1, "stop is idempotent and closes the container once");
    } finally {
      create.mock.restore();
    }
  });
});

it("fecha o contêiner e propaga a falha quando o listener não sobe (porta ocupada)", async () => {
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const busy = (blocker.address() as AddressInfo).port;
  const container = containerDouble();
  const create = mock.method(NestFactory, "createApplicationContext", async () => container.context as never);
  try {
    await withEnv({ ...SYNTHETIC_ENV, CUSTOMER_MCP_PORT: String(busy) }, async () => {
      await assert.rejects(startCustomerMcp(), /EADDRINUSE/, "a busy port is reported, not swallowed");
      assert.equal(container.closes(), 1, "the container is closed when the listener fails");
    });
  } finally {
    create.mock.restore();
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }
});

it("recusa configuração inválida antes de construir o contêiner (nenhum recurso é aberto)", async () => {
  const create = mock.method(NestFactory, "createApplicationContext", async () => {
    throw new Error("the container must not be built with an invalid configuration");
  });
  try {
    await withEnv({ ...SYNTHETIC_ENV, CUSTOMER_MCP_PORT: "80" }, async () => {
      await assert.rejects(startCustomerMcp(), /Invalid customer MCP port/);
    });
    assert.equal(create.mock.callCount(), 0, "no container is created when the port is invalid");
  } finally {
    create.mock.restore();
  }
});
