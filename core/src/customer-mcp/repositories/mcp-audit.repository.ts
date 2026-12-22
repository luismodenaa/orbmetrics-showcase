import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { IMcpAuditRepository } from "../interfaces/i-mcp-audit.repository";
import type { McpAuditEntry } from "../interfaces/mcp-access.types";

@Injectable()
export class McpAuditRepository implements IMcpAuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: McpAuditEntry): Promise<void> {
    await this.prisma.mcpAuditEvent.create({ data: entry });
  }

  async findExpiredIds(before: Date, limit: number): Promise<string[]> {
    const rows = await this.prisma.mcpAuditEvent.findMany({
      where: { expiresAt: { lt: before } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take: limit,
    });
    return rows.map((row) => row.id);
  }

  async deleteExpiredByIds(ids: string[]): Promise<number> {
    const result = await this.prisma.mcpAuditEvent.deleteMany({ where: { id: { in: ids } } });
    return result.count;
  }
}
