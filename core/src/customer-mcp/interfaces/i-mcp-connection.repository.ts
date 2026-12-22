import type { McpConnectionRecord, NewMcpConnection } from "./mcp-access.types";

export const MCP_CONNECTION_REPOSITORY = Symbol("MCP_CONNECTION_REPOSITORY");

/** The serializable create kept conflicting after every bounded retry; the caller may try again later. */
export class McpConnectionContentionError extends Error {
  constructor() {
    super("MCP_CONNECTION_CONTENTION");
    this.name = "McpConnectionContentionError";
  }
}

export interface IMcpConnectionRepository {
  /**
   * Atomically counts the user's active connections and creates one in a single
   * serializable transaction. Returns null when `limit` is already reached.
   * Concurrent creations cannot exceed the limit; serialization conflicts (P2034)
   * are retried a bounded number of times, then reported as McpConnectionContentionError.
   */
  createWithinLimit(data: NewMcpConnection, now: Date, limit: number): Promise<McpConnectionRecord | null>;
  create(data: NewMcpConnection): Promise<McpConnectionRecord>;
  findByTokenHash(tokenHash: string): Promise<McpConnectionRecord | null>;
  findOwned(id: string, ownerId: string): Promise<McpConnectionRecord | null>;
  listByUser(userId: string, ownerId: string): Promise<McpConnectionRecord[]>;
  listByOwner(ownerId: string): Promise<McpConnectionRecord[]>;
  countActiveByUser(userId: string, now: Date): Promise<number>;
  /** Returns true only when this call changed an active connection. */
  revoke(id: string, ownerId: string, revokedByUserId: string, now: Date): Promise<boolean>;
  /** Technical write: only advances `lastUsedAt` when it is older than `olderThan`. */
  touchLastUsed(id: string, now: Date, olderThan: Date): Promise<void>;
}
