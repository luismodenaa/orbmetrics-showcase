import { Inject, Injectable } from "@nestjs/common";
import { SystemRole } from "@prisma/client";
import { hasScreenPermission } from "../../roles/permissions.types";
import { resolveMcpEntitlement } from "../helpers/mcp-entitlement";
import { MCP_LIMITS } from "../helpers/mcp-tool-catalog";
import { hashMcpToken, isWellFormedMcpToken } from "../helpers/mcp-token";
import {
  IMcpAccessRepository,
  MCP_ACCESS_REPOSITORY,
} from "../interfaces/i-mcp-access.repository";
import {
  IMcpAuthorizationService,
  McpAuthorizationError,
  McpAuthorizationRequirement,
  McpCallContext,
  McpDeniedSubject,
} from "../interfaces/i-mcp-authorization.service";
import type { McpErrorCode } from "../interfaces/mcp-access.types";
import {
  IMcpConnectionRepository,
  MCP_CONNECTION_REPOSITORY,
} from "../interfaces/i-mcp-connection.repository";

@Injectable()
export class McpAuthorizationService implements IMcpAuthorizationService {
  constructor(
    @Inject(MCP_CONNECTION_REPOSITORY) private readonly connections: IMcpConnectionRepository,
    @Inject(MCP_ACCESS_REPOSITORY) private readonly access: IMcpAccessRepository,
  ) {}

  async authorize(
    token: unknown,
    requirement: McpAuthorizationRequirement,
    now = new Date(),
  ): Promise<McpCallContext> {
    if (!isWellFormedMcpToken(token)) {
      throw new McpAuthorizationError("UNAUTHENTICATED");
    }
    const connection = await this.connections.findByTokenHash(hashMcpToken(token));
    // Unknown, revoked and expired credentials are indistinguishable to the caller.
    if (!connection || connection.revokedAt || connection.expiresAt.getTime() <= now.getTime()) {
      throw new McpAuthorizationError("UNAUTHENTICATED");
    }

    const deny = (code: McpErrorCode) =>
      new McpAuthorizationError(code, {
        connectionId: connection.id,
        ownerId: connection.ownerId,
        userId: connection.userId,
      });

    const [subscription, identity] = await Promise.all([
      this.access.findSubscription(connection.ownerId),
      this.access.findIdentity(connection.userId),
    ]);
    if (!identity || identity.systemRole === SystemRole.ADMIN) {
      throw deny("FORBIDDEN");
    }

    const entitlement = await resolveMcpEntitlement(this.access, connection.ownerId, subscription, now);
    if (!entitlement.eligible) {
      // Medição ainda não pronta é indisponibilidade transitória, não falta de plano nem cota excedida.
      throw deny("reason" in entitlement && entitlement.reason === "ORDER_QUOTA_UNAVAILABLE" ? "UNAVAILABLE" : "PLAN_REQUIRED");
    }

    const isOwner = connection.userId === connection.ownerId;
    const membership = identity.membership;
    if (isOwner) {
      if (membership) {
        throw deny("FORBIDDEN");
      }
    } else if (
      !membership ||
      membership.ownerId !== connection.ownerId ||
      !membership.isActive ||
      membership.deletedAt
    ) {
      throw deny("FORBIDDEN");
    }

    const permissions = isOwner ? null : (membership?.permissions ?? null);
    if (
      !isOwner &&
      !requirement.screens.every((screen) => hasScreenPermission(permissions, screen, "read"))
    ) {
      throw deny("FORBIDDEN");
    }

    const [authorized, ownerActiveAccounts] = await Promise.all([
      this.access.findAccounts(connection.ownerId, connection.accountIds),
      this.access.countActiveAccounts(connection.ownerId),
    ]);
    const accounts = authorized.filter((account) => account.isActive);
    const allowedIds = new Set(accounts.map((account) => account.id));
    const requested = requirement.requestedAccountIds ?? [];
    // A valid id sent by the client never proves access: it must be in the live scope.
    if (requested.some((id) => !allowedIds.has(id))) {
      throw deny("FORBIDDEN");
    }

    return {
      connectionId: connection.id,
      connectionPublicId: connection.publicId,
      ownerId: connection.ownerId,
      userId: connection.userId,
      isOwner,
      systemRole: identity.systemRole,
      timezone: identity.timezone,
      permissions,
      entitlement: { plan: entitlement.plan, source: entitlement.source },
      accounts,
      accountIds: accounts.map((account) => account.id),
      effectiveAccountIds: requested.length > 0 ? [...new Set(requested)] : accounts.map((account) => account.id),
      coversAllOwnerAccounts: accounts.length > 0 && accounts.length === ownerActiveAccounts,
    };
  }

  async authenticate(token: unknown, now = new Date()): Promise<McpDeniedSubject> {
    const context = await this.authorize(token, { screens: [] }, now);
    return { connectionId: context.connectionId, ownerId: context.ownerId, userId: context.userId };
  }

  /** The only business-neutral write besides audit; failures never block a query. */
  async recordUse(connectionId: string, now = new Date()): Promise<void> {
    try {
      await this.connections.touchLastUsed(
        connectionId,
        now,
        new Date(now.getTime() - MCP_LIMITS.lastUsedWriteIntervalMs),
      );
    } catch {
      // lastUsedAt is informative; keep serving authorized reads.
    }
  }
}
