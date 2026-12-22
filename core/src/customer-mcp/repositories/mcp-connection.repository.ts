import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  McpConnectionContentionError,
  type IMcpConnectionRepository,
} from "../interfaces/i-mcp-connection.repository";
import type { McpConnectionRecord, NewMcpConnection } from "../interfaces/mcp-access.types";

const connectionInclude = {
  accounts: { select: { marketplaceAccountId: true } },
  user: { select: { name: true } },
} as const;

type ConnectionRow = {
  id: string;
  publicId: string;
  ownerId: string;
  userId: string;
  name: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  accounts: Array<{ marketplaceAccountId: string }>;
  user: { name: string };
};

function toRecord(row: ConnectionRow): McpConnectionRecord {
  return {
    id: row.id,
    publicId: row.publicId,
    ownerId: row.ownerId,
    userId: row.userId,
    userName: row.user.name,
    name: row.name,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
    accountIds: row.accounts.map((account) => account.marketplaceAccountId),
  };
}

const SERIALIZATION_ATTEMPTS = 5;

@Injectable()
export class McpConnectionRepository implements IMcpConnectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createWithinLimit(data: NewMcpConnection, now: Date, limit: number): Promise<McpConnectionRecord | null> {
    for (let attempt = 1; attempt <= SERIALIZATION_ATTEMPTS; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const active = await tx.mcpConnection.count({
              where: { userId: data.userId, revokedAt: null, expiresAt: { gt: now } },
            });
            if (active >= limit) {
              return null;
            }
            const row = await tx.mcpConnection.create({
              data: {
                ownerId: data.ownerId,
                userId: data.userId,
                name: data.name,
                publicId: data.publicId,
                tokenHash: data.tokenHash,
                expiresAt: data.expiresAt,
                accounts: { create: data.accountIds.map((marketplaceAccountId) => ({ marketplaceAccountId })) },
              },
              include: connectionInclude,
            });
            return toRecord(row);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error: unknown) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") {
          throw error;
        }
      }
    }
    throw new McpConnectionContentionError();
  }

  async create(data: NewMcpConnection): Promise<McpConnectionRecord> {
    const row = await this.prisma.mcpConnection.create({
      data: {
        ownerId: data.ownerId,
        userId: data.userId,
        name: data.name,
        publicId: data.publicId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        accounts: {
          create: data.accountIds.map((marketplaceAccountId) => ({ marketplaceAccountId })),
        },
      },
      include: connectionInclude,
    });
    return toRecord(row);
  }

  async findByTokenHash(tokenHash: string): Promise<McpConnectionRecord | null> {
    const row = await this.prisma.mcpConnection.findUnique({
      where: { tokenHash },
      include: connectionInclude,
    });
    return row ? toRecord(row) : null;
  }

  async findOwned(id: string, ownerId: string): Promise<McpConnectionRecord | null> {
    const row = await this.prisma.mcpConnection.findFirst({
      where: { id, ownerId },
      include: connectionInclude,
    });
    return row ? toRecord(row) : null;
  }

  async listByUser(userId: string, ownerId: string): Promise<McpConnectionRecord[]> {
    const rows = await this.prisma.mcpConnection.findMany({
      where: { userId, ownerId },
      include: connectionInclude,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map(toRecord);
  }

  async listByOwner(ownerId: string): Promise<McpConnectionRecord[]> {
    const rows = await this.prisma.mcpConnection.findMany({
      where: { ownerId },
      include: connectionInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map(toRecord);
  }

  countActiveByUser(userId: string, now: Date): Promise<number> {
    return this.prisma.mcpConnection.count({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
    });
  }

  async revoke(id: string, ownerId: string, revokedByUserId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.mcpConnection.updateMany({
      where: { id, ownerId, revokedAt: null },
      data: { revokedAt: now, revokedByUserId },
    });
    return result.count === 1;
  }

  async touchLastUsed(id: string, now: Date, olderThan: Date): Promise<void> {
    await this.prisma.mcpConnection.updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: olderThan } }] },
      data: { lastUsedAt: now },
    });
  }
}
