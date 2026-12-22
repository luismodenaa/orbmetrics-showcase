import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { OrderQuotaUsage } from "../../billing/billing-order-quota";
import type { RolePermissions } from "../../roles/permissions.types";
import type { IMcpAccessRepository } from "../interfaces/i-mcp-access.repository";
import type {
  McpAccountSummary,
  McpIdentity,
  McpSubscriptionFacts,
} from "../interfaces/mcp-access.types";

@Injectable()
export class McpAccessRepository implements IMcpAccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  findSubscription(ownerId: string): Promise<McpSubscriptionFacts | null> {
    return this.prisma.userSubscription.findUnique({
      where: { userId: ownerId },
      select: {
        plan: true,
        status: true,
        trialEndsAt: true,
        accessEndsAt: true,
        pricingTermsVersion: true,
        freePlanEligible: true,
        firstMarketplaceConnectedAt: true,
        manualAccess: { select: { plan: true, endsAt: true, revokedAt: true } },
      },
    });
  }

  async findFreePlanAvailable(): Promise<boolean> {
    const configuration = await this.prisma.billingConfiguration.findUnique({
      where: { id: "orbmetrics" },
      select: { paidModeActivatedAt: true, plansV2ActivatedAt: true },
    });
    return Boolean(configuration?.paidModeActivatedAt && configuration.plansV2ActivatedAt);
  }

  async findOrderUsage(ownerId: string, periodKey: string): Promise<OrderQuotaUsage> {
    const [usage, ready] = await Promise.all([
      this.prisma.orderQuotaUsage.findUnique({
        where: { ownerId_periodKey: { ownerId, periodKey } },
        select: { countedOrders: true },
      }),
      this.prisma.orderQuotaBackfill.findFirst({
        where: { status: "COMPLETED", periodKey: { lte: periodKey } },
        select: { periodKey: true },
      }),
    ]);
    return { used: usage ? usage.countedOrders : 0, ready: ready !== null };
  }

  async findIdentity(userId: string): Promise<McpIdentity | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        timezone: true,
        role: true,
        memberOf: {
          select: {
            ownerId: true,
            isActive: true,
            deletedAt: true,
            role: { select: { permissions: true } },
          },
        },
      },
    });
    if (!user) {
      return null;
    }
    return {
      id: user.id,
      name: user.name,
      timezone: user.timezone,
      systemRole: user.role,
      membership: user.memberOf
        ? {
            ownerId: user.memberOf.ownerId,
            isActive: user.memberOf.isActive,
            deletedAt: user.memberOf.deletedAt,
            permissions: user.memberOf.role.permissions as RolePermissions | null,
          }
        : null,
    };
  }

  countActiveAccounts(ownerId: string): Promise<number> {
    return this.prisma.marketplaceAccount.count({ where: { userId: ownerId, isActive: true } });
  }

  async findAccounts(ownerId: string, ids?: string[]): Promise<McpAccountSummary[]> {
    const rows = await this.prisma.marketplaceAccount.findMany({
      where: { userId: ownerId, ...(ids ? { id: { in: ids } } : {}) },
      select: {
        id: true,
        marketplace: true,
        sellerName: true,
        externalId: true,
        isActive: true,
        lastSyncAt: true,
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return rows.map((row) => ({
      id: row.id,
      marketplace: row.marketplace,
      label: row.sellerName?.trim() || row.externalId,
      isActive: row.isActive,
      lastSyncAt: row.lastSyncAt,
    }));
  }
}
