import * as assert from "node:assert/strict";
import { Agent, request as httpRequest } from "node:http";
import { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { McpAuthorizationError, type IMcpToolService } from "@orbmetrics/core";
import { createCustomerHttpServer } from "@orbmetrics/customer-mcp/transport/http-server";

const TOKEN = "omcp_abcdefghijkl.0123456789012345678901234567890123456789012";
const BODY = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
const agents = new Map<string, Agent>();

function agentFor(sourceAddress: string): Agent {
  let agent = agents.get(sourceAddress);
  if (!agent) {
    agent = new Agent({ keepAlive: true, maxSockets: 1, localAddress: sourceAddress });
    agents.set(sourceAddress, agent);
  }
  return agent;
}

function post(url: URL, sourceAddress: string, forwardedFor: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      url,
      {
        method: "POST",
        agent: agentFor(sourceAddress),
        headers: {
          host: "mcp.example.test",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "x-forwarded-for": forwardedFor,
          "content-length": String(Buffer.byteLength(BODY)),
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        response.on("end", () => resolve(status));
        response.resume();
      },
    );
    request.on("error", reject);
    request.end(BODY);
  });
}

async function withServer(
  trustProxy: string,
  verify: (url: URL) => Promise<void>,
): Promise<void> {
  const tools: IMcpToolService = {
    execute: async () => { throw new Error("not reached"); },
    authenticate: async () => { throw new McpAuthorizationError("UNAUTHENTICATED"); },
  };
  const server = createCustomerHttpServer({
    tools,
    version: "test",
    allowedHosts: ["mcp.example.test"],
    trustProxy,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await verify(new URL(`http://127.0.0.1:${port}/mcp`));
  } finally {
    for (const agent of agents.values()) agent.destroy();
    agents.clear();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("customer MCP trusted proxy IP handling", () => {
  it("isolates rate limits by forwarded IP for a trusted peer", async () => {
    await withServer("127.0.0.1/32", async (url) => {
      for (let index = 0; index < 120; index += 1) {
        assert.equal(await post(url, "127.0.0.1", "198.51.100.77"), 401);
      }
      assert.equal(await post(url, "127.0.0.1", "198.51.100.77"), 429);
      assert.equal(await post(url, "127.0.0.1", "198.51.100.78"), 401);
      assert.equal(await post(url, "127.0.0.1", "198.51.100.77"), 429);
    });
  });

  it("ignores forwarded IP from an untrusted peer", async () => {
    await withServer("192.0.2.9/32", async (url) => {
      for (let index = 0; index < 120; index += 1) {
        assert.equal(await post(url, "127.0.0.1", "198.51.100.77"), 401);
      }
      assert.equal(await post(url, "127.0.0.1", "198.51.100.78"), 429);
    });
  });
});
