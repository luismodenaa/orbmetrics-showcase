import type { SystemRole } from "@prisma/client";
import type { PermissionScreen, RolePermissions } from "../../roles/permissions.types";
import type { McpEntitlementSource } from "../helpers/mcp-entitlement";
import type { McpAccountSummary, McpErrorCode } from "./mcp-access.types";

export const MCP_AUTHORIZATION_SERVICE = Symbol("MCP_AUTHORIZATION_SERVICE");

export interface McpAuthorizationRequirement {
  /** Every screen needs `read`. Empty for tools that only list authorized accounts. */
  screens: PermissionScreen[];
  /** Ids sent by the client; each one must be inside the connection scope. */
  requestedAccountIds?: string[];
}

export interface McpCallContext {
  connectionId: string;
  connectionPublicId: string;
  ownerId: string;
  userId: string;
  isOwner: boolean;
  systemRole: SystemRole;
  timezone: string;
  /** Null for owners (full access); the live role permissions for members. */
  permissions: RolePermissions | null;
  entitlement: { plan: "PRO" | "SCALE" | "FREE"; source: McpEntitlementSource };
  /** Accounts authorized by the connection snapshot AND currently active for the owner. */
  accounts: McpAccountSummary[];
  accountIds: string[];
  /**
   * Single source of the account scope a call may read: the validated requested subset
   * (never wider than `accountIds`), else the whole live connection scope.
   * `accountIds` stays the full scope for coverage reporting.
   */
  effectiveAccountIds: string[];
  /** True when the live authorized scope equals every active account of the tenant. */
  coversAllOwnerAccounts: boolean;
}

/** Identifiers of a connection that was authenticated before the denial; used for the technical audit. */
export interface McpDeniedSubject {
  connectionId: string;
  ownerId: string;
  userId: string;
}

export class McpAuthorizationError extends Error {
  constructor(
    readonly code: McpErrorCode,
    readonly subject?: McpDeniedSubject,
  ) {
    super(code);
    this.name = "McpAuthorizationError";
  }
}

export interface IMcpAuthorizationService {
  /**
   * Authenticates the opaque token and re-reads plan, membership, role and
   * account scope. Nothing is cached between calls.
   */
  authorize(
    token: unknown,
    requirement: McpAuthorizationRequirement,
    now?: Date,
  ): Promise<McpCallContext>;
  /**
   * Admission only: runs the same live checks as `authorize` without screen
   * requirements and returns verified identifiers, never secrets or PII.
   * It is a pure read and does not touch `lastUsedAt`.
   */
  authenticate(token: unknown, now?: Date): Promise<McpDeniedSubject>;
  /**
   * Marks the connection as used (throttled, best effort). Callers invoke it only
   * after a data query succeeded with proven data presence.
   */
  recordUse(connectionId: string, now?: Date): Promise<void>;
}
