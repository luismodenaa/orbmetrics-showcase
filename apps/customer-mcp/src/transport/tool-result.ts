import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { McpAuthorizationError, McpToolError, type McpToolOutput } from "@orbmetrics/core";

export const MAX_RESPONSE_BYTES = 61_440;

/** Every failure is the same shape; nothing reveals whether another account or tenant exists. */
export function toolError(code: string, detail?: string): CallToolResult {
  const error = detail ? { code, detail } : { code };
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error }) }] };
}

export function errorToResult(error: unknown): CallToolResult {
  if (error instanceof McpAuthorizationError) {
    return toolError(error.code);
  }
  if (error instanceof McpToolError) {
    return toolError(error.code, error.code === "INVALID_ARGUMENTS" ? error.detail : undefined);
  }
  return toolError("UNAVAILABLE");
}

export function outputToResult(output: McpToolOutput): CallToolResult {
  const payload = { data: output.data, meta: output.meta };
  const text = JSON.stringify(payload);
  if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) {
    return toolError("RESPONSE_TOO_LARGE", "reduce limit, page size or period");
  }
  return { structuredContent: payload, content: [{ type: "text", text }] };
}
