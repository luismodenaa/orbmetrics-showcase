import { createHash, randomBytes } from "node:crypto";

export const MCP_TOKEN_PREFIX = "omcp_";
const PUBLIC_ID_BYTES = 9;
const SECRET_BYTES = 32;
const TOKEN_PATTERN = /^omcp_[A-Za-z0-9_-]{12}\.[A-Za-z0-9_-]{43}$/;

export interface GeneratedMcpToken {
  /** Shown to the user exactly once; never persisted. */
  token: string;
  /** Random public identifier, independent from the secret; safe to display and log. */
  publicId: string;
  tokenHash: string;
}

export function hashMcpToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateMcpToken(): GeneratedMcpToken {
  const publicId = randomBytes(PUBLIC_ID_BYTES).toString("base64url");
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  const token = `${MCP_TOKEN_PREFIX}${publicId}.${secret}`;
  return { token, publicId, tokenHash: hashMcpToken(token) };
}

/** Shape check before any database lookup; the value itself is never logged. */
export function isWellFormedMcpToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function mcpTokenHint(publicId: string): string {
  return `${MCP_TOKEN_PREFIX}${publicId}…`;
}
