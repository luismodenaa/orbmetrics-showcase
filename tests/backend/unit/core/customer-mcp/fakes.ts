import { BillingPlan, Marketplace, SubscriptionStatus, SystemRole } from "@prisma/client";
import type { IMcpAccessRepository } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-access.repository";
import type { IMcpConnectionRepository } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-connection.repository";
import type {
  McpAccountSummary,
  McpConnectionRecord,
  McpIdentity,
  McpSubscriptionFacts,
  NewMcpConnection,
} from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";

export const NOW = new Date("2026-11-08T12:00:00.000Z");
export const FUTURE = new Date("2026-12-08T12:00:00.000Z");

export function account(id: string, overrides: Partial<McpAccountSummary> = {}): McpAccountSummary {
  return {
    id,
    marketplace: Marketplace.MERCADO_LIVRE,
    label: `Loja ${id}`,
    isActive: true,
    lastSyncAt: null,
    ...overrides,
  };
}

export class FakeAccessRepository implements IMcpAccessRepository {
  subscriptions = new Map<string, McpSubscriptionFacts | null>();
  identities = new Map<string, McpIdentity | null>();
  accounts = new Map<string, McpAccountSummary[]>();
  calls: string[] = [];
  freePlanAvailable = false;

  async findFreePlanAvailable() {
    return this.freePlanAvailable;
  }

  async findSubscription(ownerId: string) {
    this.calls.push(`subscription:${ownerId}`);
    return this.subscriptions.get(ownerId) ?? null;
  }

  orderUsage = new Map<string, { used: number; ready: boolean }>();

  async findOrderUsage(ownerId: string, periodKey: string) {
    this.calls.push(`order-usage:${ownerId}:${periodKey}`);
    return this.orderUsage.get(ownerId) ?? { used: 0, ready: false };
  }

  async findIdentity(userId: string) {
    this.calls.push(`identity:${userId}`);
    return this.identities.get(userId) ?? null;
  }

  async countActiveAccounts(ownerId: string) {
    this.calls.push(`count:${ownerId}`);
    return (this.accounts.get(ownerId) ?? []).filter((item) => item.isActive).length;
  }

  async findAccounts(ownerId: string, ids?: string[]) {
    this.calls.push(`accounts:${ownerId}`);
    const all = this.accounts.get(ownerId) ?? [];
    return ids ? all.filter((item) => ids.includes(item.id)) : all;
  }
}

export class FakeConnectionRepository implements IMcpConnectionRepository {
  records: McpConnectionRecord[] = [];
  touches: Array<{ id: string; now: Date; olderThan: Date }> = [];
  failTouch = false;
  private sequence = 0;

  createError: Error | null = null;

  async createWithinLimit(data: NewMcpConnection, now: Date, limit: number) {
    if (this.createError) {
      throw this.createError;
    }
    const active = this.records.filter((r) => r.userId === data.userId && !r.revokedAt && r.expiresAt > now).length;
    return active >= limit ? null : this.create(data);
  }

  async create(data: NewMcpConnection) {
    const record: McpConnectionRecord = {
      id: `conn-${++this.sequence}`,
      publicId: data.publicId,
      ownerId: data.ownerId,
      userId: data.userId,
      userName: `Usuário ${data.userId}`,
      name: data.name,
      expiresAt: data.expiresAt,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: NOW,
      accountIds: data.accountIds,
    };
    this.records.push(record);
    this.hashes.set(data.tokenHash, record.id);
    return record;
  }

  hashes = new Map<string, string>();

  async findByTokenHash(tokenHash: string) {
    const id = this.hashes.get(tokenHash);
    return this.records.find((record) => record.id === id) ?? null;
  }

  async findOwned(id: string, ownerId: string) {
    return this.records.find((record) => record.id === id && record.ownerId === ownerId) ?? null;
  }

  async listByUser(userId: string, ownerId: string) {
    return this.records.filter((record) => record.userId === userId && record.ownerId === ownerId);
  }

  async listByOwner(ownerId: string) {
    return this.records.filter((record) => record.ownerId === ownerId);
  }

  async countActiveByUser(userId: string, now: Date) {
    return this.records.filter(
      (record) => record.userId === userId && !record.revokedAt && record.expiresAt > now,
    ).length;
  }

  async revoke(id: string, ownerId: string, _revokedByUserId: string, now: Date) {
    const record = this.records.find((item) => item.id === id && item.ownerId === ownerId);
    if (!record || record.revokedAt) {
      return false;
    }
    record.revokedAt = now;
    return true;
  }

  async touchLastUsed(id: string, now: Date, olderThan: Date) {
    if (this.failTouch) {
      throw new Error("touch failed");
    }
    this.touches.push({ id, now, olderThan });
  }
}

export function proSubscription(overrides: Partial<McpSubscriptionFacts> = {}): McpSubscriptionFacts {
  return {
    plan: BillingPlan.PRO,
    status: SubscriptionStatus.ACTIVE,
    trialEndsAt: NOW,
    accessEndsAt: FUTURE,
    manualAccess: null,
    ...overrides,
  };
}

export function ownerIdentity(id: string, overrides: Partial<McpIdentity> = {}): McpIdentity {
  return {
    id,
    name: `Owner ${id}`,
    timezone: "America/Sao_Paulo",
    systemRole: SystemRole.USER,
    membership: null,
    ...overrides,
  };
}

import { SystemRole as Role } from "@prisma/client";
import type { McpCallContext } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-authorization.service";
import type { RolePermissions } from "@orbmetrics/core/roles/permissions.types";

export function callContext(overrides: Partial<McpCallContext> = {}): McpCallContext {
  const accounts = overrides.accounts ?? [account("acc-1"), account("acc-2")];
  return {
    connectionId: "conn-1",
    connectionPublicId: "pub-1",
    ownerId: "owner-1",
    userId: "owner-1",
    isOwner: true,
    systemRole: Role.USER,
    timezone: "America/Sao_Paulo",
    permissions: null,
    entitlement: { plan: "PRO", source: "PAID" },
    accounts,
    accountIds: accounts.map((item) => item.id),
    effectiveAccountIds: accounts.map((item) => item.id),
    coversAllOwnerAccounts: true,
    ...overrides,
  };
}

export function memberContext(
  permissions: RolePermissions,
  overrides: Partial<McpCallContext> = {},
): McpCallContext {
  return callContext({ isOwner: false, userId: "member-1", permissions, ...overrides });
}
