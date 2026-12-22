import type { Marketplace } from "@prisma/client";
import type { McpEntitlementSource, McpIneligibleReason } from "../helpers/mcp-entitlement";
import type { McpToolGroup, McpToolName } from "../helpers/mcp-tool-catalog";
import type { McpManagementPrincipal } from "./mcp-access.types";

export const MCP_CONNECTION_SERVICE = Symbol("MCP_CONNECTION_SERVICE");

export interface CreateMcpConnectionInput {
  name: string;
  expiresInDays: number;
  /** Explicit snapshot of the accounts the connection may read; future accounts are not added. */
  accountIds: string[];
  consent: boolean;
}

export interface McpAccountView {
  id: string;
  marketplace: Marketplace;
  label: string;
}

export interface McpConnectionView {
  id: string;
  name: string;
  status: "ACTIVE" | "EXPIRED" | "REVOKED";
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  tokenHint: string;
  accounts: McpAccountView[];
  owner: { userId: string; name: string | null; isOwner: boolean } | null;
}

export interface McpOverview {
  eligible: boolean;
  ineligibleReason: McpIneligibleReason | null;
  entitlement: { plan: "PRO" | "SCALE" | "FREE"; source: McpEntitlementSource; endsAt: string | null } | null;
  isMember: boolean;
  ownerName: string | null;
  endpointUrl: string | null;
  limits: { maxActiveConnections: number; maxExpiryDays: number; defaultExpiryDays: number; maxAccounts: number };
  tools: Array<{
    name: McpToolName;
    group: McpToolGroup;
    requiredPermissions: string[];
    allowed: boolean;
  }>;
  accounts: McpAccountView[];
  canRevokeTeamConnections: boolean;
  copy: { freshness: string; revocation: string };
}

export interface IMcpConnectionService {
  overview(principal: McpManagementPrincipal, now?: Date): Promise<McpOverview>;
  create(
    principal: McpManagementPrincipal,
    input: CreateMcpConnectionInput,
    now?: Date,
  ): Promise<{ connection: McpConnectionView; token: string }>;
  list(
    principal: McpManagementPrincipal,
    scope: "mine" | "team",
    now?: Date,
  ): Promise<{ items: McpConnectionView[] }>;
  revoke(principal: McpManagementPrincipal, id: string, now?: Date): Promise<void>;
}
