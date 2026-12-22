import { RequestHandler } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  MCP_TOOL_NAMES,
  type IMcpToolService,
  type McpAdmission,
  type McpToolArgsMap,
  type McpToolName,
} from "@orbmetrics/core";
import { ConcurrencyGate } from "./concurrency-gate";
import { FixedWindowRateLimiter } from "./rate-limiter";
import { CUSTOMER_TOOL_SCHEMAS } from "./tool-schemas";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./tool-descriptions";
import { errorToResult, outputToResult, toolError } from "./tool-result";

const SUPPORTED_METHODS = ["initialize", "notifications/initialized", "ping", "tools/list", "tools/call"];
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface McpEndpointDependencies {
  tools: IMcpToolService;
  version: string;
  timeoutMs: number;
  clock: () => number;
  toolLimiter: FixedWindowRateLimiter;
  gate: ConcurrencyGate;
}

interface JsonRpcEnvelope {
  method: string;
  id?: unknown;
  params?: { name?: unknown; arguments?: unknown } | null;
}

function isSupportedEnvelope(body: unknown): body is JsonRpcEnvelope {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return false;
  }
  const envelope = body as JsonRpcEnvelope;
  if (typeof envelope.method !== "string" || !SUPPORTED_METHODS.includes(envelope.method)) {
    return false;
  }
  return (
    envelope.id === undefined ||
    (typeof envelope.id === "number" && Number.isFinite(envelope.id)) ||
    (typeof envelope.id === "string" && REQUEST_ID_PATTERN.test(envelope.id))
  );
}

function isKnownTool(name: unknown): name is McpToolName {
  return MCP_TOOL_NAMES.includes(name as McpToolName);
}

/** POST /mcp: a stateless SDK server per request with only the fixed allowlist registered. */
export function createMcpEndpoint(deps: McpEndpointDependencies): RequestHandler {
  const { tools, version, timeoutMs, clock, toolLimiter, gate } = deps;

  async function runTool<T extends McpToolName>(
    tool: T,
    token: string,
    admission: McpAdmission,
    args: McpToolArgsMap[T],
  ): Promise<CallToolResult> {
    if (!toolLimiter.allow(`${admission.connectionId}:${tool}`)) {
      return toolError("RATE_LIMITED");
    }
    const release = gate.acquire(admission.connectionId);
    if (!release) {
      return toolError("RATE_LIMITED");
    }
    // The slot is released when the work settles, not when the caller times out.
    const work = tools.execute(tool, token, args, new Date(clock())).finally(release);
    work.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      const output = await Promise.race([work, timeout]);
      return output === null ? toolError("TIMEOUT") : outputToResult(output);
    } catch (error) {
      return errorToResult(error);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  function register(server: McpServer, token: string, admission: McpAdmission): void {
    for (const name of MCP_TOOL_NAMES) {
      server.registerTool(
        name,
        {
          description: TOOL_DESCRIPTIONS[name],
          inputSchema: CUSTOMER_TOOL_SCHEMAS[name],
          annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        },
        // The SDK validated `args` against the tool's own strict schema.
        (async (args: McpToolArgsMap[typeof name]) => runTool(name, token, admission, args)) as never,
      );
    }
  }

  return async (req, res) => {
    // Admission (token, plan, membership) already ran in the transport middleware.
    const token = res.locals.mcpToken as string;
    const admission = res.locals.mcpAdmission as McpAdmission;
    const body = req.body;
    if (!isSupportedEnvelope(body)) {
      res.status(400).json({ error: "INVALID_REQUEST" });
      return;
    }
    if (body.method === "tools/call") {
      const name = body.params?.name;
      if (!isKnownTool(name) || !CUSTOMER_TOOL_SCHEMAS[name].safeParse(body.params?.arguments ?? {}).success) {
        res.status(400).json({ error: "INVALID_ARGUMENTS" });
        return;
      }
    }

    const server = new McpServer(
      { name: "orbmetrics-customer", version },
      { instructions: SERVER_INSTRUCTIONS },
    );
    register(server, token, admission);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) {
        res.status(503).json({ error: "UNAVAILABLE" });
      }
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  };
}
