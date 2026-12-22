import { createHash } from "node:crypto";
import { RequestHandler } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  OPERATIONAL_MCP_TOOLS,
  OperationalMcpTool,
} from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { FailClosedAudit } from "../audit/fail-closed-audit";
import { AdmissionGate } from "./admission-gate";
import { OperationalHttpOptions } from "./operational-http-options";
import { RequestAuditContexts } from "./request-audit-context";
import { OPERATIONAL_TOOL_SCHEMAS } from "./tool-schemas";
import { createToolHandler } from "./tool-handler";

const SUPPORTED_METHODS = [
  "initialize",
  "notifications/initialized",
  "ping",
  "tools/list",
  "tools/call",
];
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

interface McpEndpointDependencies {
  options: OperationalHttpOptions;
  timeoutMs: number;
  clock: () => number;
  audit: FailClosedAudit;
  contexts: RequestAuditContexts;
  gate: AdmissionGate;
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
  if (typeof envelope.method !== "string") {
    return false;
  }
  if (!SUPPORTED_METHODS.includes(envelope.method)) {
    return false;
  }
  if (envelope.id === undefined) {
    return true;
  }
  return (
    (typeof envelope.id === "number" && Number.isFinite(envelope.id)) ||
    (typeof envelope.id === "string" && REQUEST_ID_PATTERN.test(envelope.id))
  );
}

function isKnownTool(name: unknown): name is OperationalMcpTool {
  return OPERATIONAL_MCP_TOOLS.includes(name as OperationalMcpTool);
}

/**
 * POST /mcp. A fresh stateless SDK server and transport serve each request and
 * are always closed afterwards; only the fixed tool allowlist is registered.
 */
export function createMcpEndpoint(deps: McpEndpointDependencies): RequestHandler {
  const { options, timeoutMs, clock, audit, contexts, gate } = deps;

  return async (req, res) => {
    const body = req.body;
    if (!isSupportedEnvelope(body)) {
      contexts.finish(req, "INVALID");
      res.status(400).json({ error: "INVALID_REQUEST" });
      return;
    }

    const context = contexts.get(req);
    if (!context) {
      res.status(503).json({ error: "OPERATIONAL_UNAVAILABLE" });
      return;
    }

    const isToolCall = body.method === "tools/call";
    const requestedTool = isToolCall ? body.params?.name : undefined;
    const tool = isKnownTool(requestedTool) ? requestedTool : undefined;
    if (tool) {
      context.tool = tool;
    }
    if (
      isToolCall &&
      (!tool || !OPERATIONAL_TOOL_SCHEMAS[tool].safeParse(body.params?.arguments ?? {}).success)
    ) {
      contexts.finish(req, "INVALID");
      res.status(400).json({ error: "INVALID_ARGUMENTS" });
      return;
    }
    if (tool) {
      context.filterDigest = createHash("sha256")
        .update(JSON.stringify(body.params?.arguments ?? {}))
        .digest("hex");
    }

    const server = new McpServer({ name: "orbmetrics-operational", version: options.version });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const handlerFor = createToolHandler({
      req,
      res,
      context,
      contexts,
      gate,
      execute: options.execute,
      timeoutMs,
    });
    for (const registered of OPERATIONAL_MCP_TOOLS) {
      server.registerTool(
        registered,
        {
          description: "Bounded read-only operational evidence; missing telemetry is not health.",
          inputSchema: OPERATIONAL_TOOL_SCHEMAS[registered],
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
          },
        },
        handlerFor(registered),
      );
    }

    try {
      // Deny before querying if an audit record cannot be accepted.
      if (tool) {
        audit.record({
          observedAt: new Date(clock()).toISOString(),
          credentialId: context.credentialId,
          tool,
          durationMs: Math.max(0, clock() - context.started),
          filterDigest: context.filterDigest,
          outcome: "STARTED",
        });
      }
      if (!tool && !contexts.finish(req, "SUCCESS")) {
        res.status(503).json({ error: "AUDIT_UNAVAILABLE" });
        return;
      }
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      contexts.finish(req, "FAILED");
      if (!res.headersSent) {
        res.status(503).json({ error: "OPERATIONAL_UNAVAILABLE" });
      }
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  };
}
