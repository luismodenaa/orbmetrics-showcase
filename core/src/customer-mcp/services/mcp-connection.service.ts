import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { hasScreenPermission } from "../../roles/permissions.types";
import { resolveMcpEntitlement } from "../helpers/mcp-entitlement";
import {
  MCP_FRESHNESS_DISCLAIMER,
  MCP_LIMITS,
  MCP_TOOL_CATALOG,
} from "../helpers/mcp-tool-catalog";
import { generateMcpToken, mcpTokenHint } from "../helpers/mcp-token";
import {
  IMcpAccessRepository,
  MCP_ACCESS_REPOSITORY,
} from "../interfaces/i-mcp-access.repository";
import {
  IMcpConnectionRepository,
  MCP_CONNECTION_REPOSITORY,
  McpConnectionContentionError,
} from "../interfaces/i-mcp-connection.repository";
import {
  CreateMcpConnectionInput,
  IMcpConnectionService,
  McpAccountView,
  McpConnectionView,
  McpOverview,
} from "../interfaces/i-mcp-connection.service";
import type {
  McpAccountSummary,
  McpConnectionRecord,
  McpManagementPrincipal,
} from "../interfaces/mcp-access.types";

const DAY_MS = 86_400_000;

function accountView(account: McpAccountSummary): McpAccountView {
  return { id: account.id, marketplace: account.marketplace, label: account.label };
}

@Injectable()
export class McpConnectionService implements IMcpConnectionService {
  constructor(
    @Inject(MCP_CONNECTION_REPOSITORY) private readonly connections: IMcpConnectionRepository,
    @Inject(MCP_ACCESS_REPOSITORY) private readonly access: IMcpAccessRepository,
  ) {}

  async overview(principal: McpManagementPrincipal, now = new Date()): Promise<McpOverview> {
    const [subscription, accounts] = await Promise.all([
      this.access.findSubscription(principal.ownerId),
      this.access.findAccounts(principal.ownerId),
    ]);
    const entitlement = await resolveMcpEntitlement(this.access, principal.ownerId, subscription, now);
    return {
      eligible: entitlement.eligible,
      ineligibleReason: "reason" in entitlement ? entitlement.reason : null,
      entitlement: entitlement.eligible
        ? {
            plan: entitlement.plan,
            source: entitlement.source,
            endsAt: entitlement.endsAt?.toISOString() ?? null,
          }
        : null,
      isMember: principal.isMember,
      ownerName: principal.ownerName,
      endpointUrl: process.env.CUSTOMER_MCP_PUBLIC_URL?.trim() || null,
      limits: {
        maxActiveConnections: MCP_LIMITS.maxActiveConnectionsPerUser,
        maxExpiryDays: MCP_LIMITS.maxExpiryDays,
        defaultExpiryDays: MCP_LIMITS.defaultExpiryDays,
        maxAccounts: MCP_LIMITS.maxAccountsPerConnection,
      },
      tools: MCP_TOOL_CATALOG.map((tool) => ({
        name: tool.name,
        group: tool.group,
        requiredPermissions: [...tool.requiredScreens],
        allowed: this.canUseTool(principal, tool.requiredScreens),
      })),
      accounts: accounts.filter((account) => account.isActive).map(accountView),
      canRevokeTeamConnections: !principal.isMember,
      copy: {
        freshness: MCP_FRESHNESS_DISCLAIMER,
        revocation: "Revogar interrompe novas consultas imediatamente.",
      },
    };
  }

  async create(principal: McpManagementPrincipal, input: CreateMcpConnectionInput, now = new Date()) {
    if (input.consent !== true) {
      throw new BadRequestException({ message: "Consentimento obrigatório", code: "MCP_CONSENT_REQUIRED" });
    }
    const entitlement = await resolveMcpEntitlement(
      this.access,
      principal.ownerId,
      await this.access.findSubscription(principal.ownerId),
      now,
    );
    if (!entitlement.eligible) {
      if ("reason" in entitlement && entitlement.reason === "ORDER_QUOTA_EXCEEDED") {
        throw new ForbiddenException({
          message: "Você atingiu o limite de pedidos do plano neste mês",
          code: "MCP_ORDER_QUOTA_EXCEEDED",
        });
      }
      if ("reason" in entitlement && entitlement.reason === "ORDER_QUOTA_UNAVAILABLE") {
        throw new ServiceUnavailableException({
          message: "A medição de pedidos do plano está sendo preparada; tente novamente em instantes",
          code: "MCP_ORDER_QUOTA_UNAVAILABLE",
        });
      }
      throw new ForbiddenException({ message: "Plano PRO ou SCALE vigente é necessário", code: "MCP_PLAN_REQUIRED" });
    }
    const readable = MCP_TOOL_CATALOG.some(
      (tool) => tool.requiredScreens.length > 0 && this.canUseTool(principal, tool.requiredScreens),
    );
    if (!readable) {
      throw new ForbiddenException({ message: "Sem permissão de leitura para as ferramentas", code: "MCP_PERMISSION_REQUIRED" });
    }
    const accountIds = [...new Set(input.accountIds)];
    if (accountIds.length === 0 || accountIds.length > MCP_LIMITS.maxAccountsPerConnection) {
      throw new BadRequestException({ message: "Selecione de 1 a 20 contas", code: "MCP_ACCOUNTS_INVALID" });
    }
    const owned = await this.access.findAccounts(principal.ownerId, accountIds);
    const usable = owned.filter((account) => account.isActive);
    if (usable.length !== accountIds.length) {
      throw new BadRequestException({ message: "Conta fora do escopo autorizado", code: "MCP_ACCOUNTS_INVALID" });
    }
    if (
      input.expiresInDays < 1 ||
      input.expiresInDays > MCP_LIMITS.maxExpiryDays ||
      !Number.isInteger(input.expiresInDays)
    ) {
      throw new BadRequestException({ message: "Expiração inválida", code: "MCP_EXPIRY_INVALID" });
    }
    const generated = generateMcpToken();
    const record = await this.connections
      .createWithinLimit(
        {
          ownerId: principal.ownerId,
          userId: principal.userId,
          name: input.name.trim(),
          publicId: generated.publicId,
          tokenHash: generated.tokenHash,
          expiresAt: new Date(now.getTime() + input.expiresInDays * DAY_MS),
          accountIds,
        },
        now,
        MCP_LIMITS.maxActiveConnectionsPerUser,
      )
      .catch((error: unknown) => {
        if (error instanceof McpConnectionContentionError) {
          throw new ServiceUnavailableException({
            message: "Não foi possível criar a conexão agora; tente novamente",
            code: "MCP_CONNECTION_BUSY",
          });
        }
        throw error;
      });
    if (!record) {
      throw new ConflictException({ message: "Limite de conexões ativas atingido", code: "MCP_CONNECTION_LIMIT" });
    }
    return { connection: this.view(record, usable, principal, now, false), token: generated.token };
  }

  async list(principal: McpManagementPrincipal, scope: "mine" | "team", now = new Date()) {
    if (scope === "team" && principal.isMember) {
      throw new ForbiddenException({ message: "Somente o owner lista a equipe", code: "MCP_OWNER_REQUIRED" });
    }
    // Listing never depends on the plan: expired or downgraded tenants must still clean up.
    const [records, accounts] = await Promise.all([
      scope === "team"
        ? this.connections.listByOwner(principal.ownerId)
        : this.connections.listByUser(principal.userId, principal.ownerId),
      this.access.findAccounts(principal.ownerId),
    ]);
    return { items: records.map((record) => this.view(record, accounts, principal, now, scope === "team")) };
  }

  async revoke(principal: McpManagementPrincipal, id: string, now = new Date()): Promise<void> {
    const record = await this.connections.findOwned(id, principal.ownerId);
    if (!record || (principal.isMember && record.userId !== principal.userId)) {
      throw new NotFoundException({ message: "Conexão não encontrada", code: "MCP_CONNECTION_NOT_FOUND" });
    }
    await this.connections.revoke(record.id, principal.ownerId, principal.userId, now);
  }

  private canUseTool(principal: McpManagementPrincipal, screens: readonly string[]): boolean {
    if (!principal.isMember) {
      return true;
    }
    return screens.every((screen) =>
      hasScreenPermission(principal.permissions, screen as Parameters<typeof hasScreenPermission>[1], "read"),
    );
  }

  private view(
    record: McpConnectionRecord,
    accounts: McpAccountSummary[],
    principal: McpManagementPrincipal,
    now: Date,
    includeOwner: boolean,
  ): McpConnectionView {
    const byId = new Map(accounts.map((account) => [account.id, account]));
    const status = record.revokedAt
      ? "REVOKED"
      : record.expiresAt.getTime() <= now.getTime()
        ? "EXPIRED"
        : "ACTIVE";
    return {
      id: record.id,
      name: record.name,
      status,
      createdAt: record.createdAt.toISOString(),
      expiresAt: record.expiresAt.toISOString(),
      revokedAt: record.revokedAt?.toISOString() ?? null,
      lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
      tokenHint: mcpTokenHint(record.publicId),
      accounts: record.accountIds
        .map((id) => byId.get(id))
        .filter((account): account is McpAccountSummary => Boolean(account))
        .map(accountView),
      owner: includeOwner
        ? { userId: record.userId, name: record.userName, isOwner: record.userId === principal.ownerId }
        : null,
    };
  }
}
