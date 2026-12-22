import { Request, Response } from "express";
import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { AdmissionGate } from "./admission-gate";
import { OperationalHttpOptions } from "./operational-http-options";
import { RequestAuditContext, RequestAuditContexts } from "./request-audit-context";

const MAX_RESPONSE_BYTES = 40_960;

interface ToolHandlerDependencies {
  req: Request;
  res: Response;
  context: RequestAuditContext;
  contexts: RequestAuditContexts;
  gate: AdmissionGate;
  execute: OperationalHttpOptions["execute"];
  timeoutMs: number;
}

function toolError(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

function countResults(result: Record<string, unknown>): number {
  if (Array.isArray(result.data)) {
    return result.data.length;
  }
  return result.data == null ? 0 : 1;
}

function unavailableErrorCode(reason: unknown): RequestAuditContext["errorCode"] {
  if (reason === "DATABASE_UNAVAILABLE") {
    return "DATABASE_UNAVAILABLE";
  }
  return reason === "BUSY" ? "BUSY" : "OPERATIONAL_UNAVAILABLE";
}

/**
 * Builds the callback registered for each tool. The result is returned only
 * after the final audit record is accepted; failures return sanitized codes.
 */
export function createToolHandler(deps: ToolHandlerDependencies) {
  const { req, res, context, contexts, gate, execute, timeoutMs } = deps;

  return (tool: OperationalMcpTool) =>
    async (input: unknown): Promise<CallToolResult> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const work = gate.trackQuery(() => execute(tool, input));
        const timeout = new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        });
        const result = await Promise.race([work, timeout]);

        if (result === null) {
          context.errorCode = "TIMEOUT";
          contexts.finish(req, "TIMEOUT");
          return toolError("OPERATIONAL_TIMEOUT");
        }

        const json = JSON.stringify(result);
        if (Buffer.byteLength(json) > MAX_RESPONSE_BYTES) {
          context.errorCode = "RESPONSE_LIMIT";
          throw new Error("Response limit");
        }

        context.resultCount = countResults(result);
        if (res.destroyed || res.writableEnded) {
          return toolError("REQUEST_ENDED");
        }

        const unavailable = result.status === "unavailable";
        if (unavailable) {
          context.errorCode = unavailableErrorCode(result.reason);
        }
        if (!contexts.finish(req, unavailable ? "FAILED" : "SUCCESS")) {
          return toolError("AUDIT_UNAVAILABLE");
        }
        return { structuredContent: result, content: [{ type: "text", text: json }] };
      } catch {
        context.errorCode ??= "QUERY_FAILED";
        contexts.finish(req, "FAILED");
        return toolError("OPERATIONAL_QUERY_FAILED");
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
      }
    };
}
