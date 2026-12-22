import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ISupportRepository,
  SupportTicketWithRelations,
  SupportTicketWithUser,
  CreateTicketData,
  CreateMessageData,
  CreateAttachmentData,
  CreateStatusHistoryData,
  PollTicketResult,
  StatusCounts,
} from "./interfaces/i-support.repository";
import type {
  SupportTicket,
  SupportMessage,
  SupportAttachment,
  SupportStatusHistory,
} from "@prisma/client";
import type { ListTicketsAdminDto } from "./dto/list-tickets-admin.dto";

const SUPPORT_TICKET_USER_SELECT = {
  id: true,
  name: true,
  email: true,
} as const;

const SUPPORT_MARKETPLACE_ACCOUNT_SELECT = {
  id: true,
  marketplace: true,
  externalId: true,
  sellerName: true,
  isActive: true,
  syncStatus: true,
  tokenStatus: true,
} as const;

@Injectable()
export class SupportRepository implements ISupportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createTicket(data: CreateTicketData): Promise<SupportTicket> {
    return this.prisma.supportTicket.create({ data });
  }

  async findTicketById(id: string): Promise<SupportTicketWithRelations | null> {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            ...SUPPORT_TICKET_USER_SELECT,
            marketplaceAccounts: {
              select: SUPPORT_MARKETPLACE_ACCOUNT_SELECT,
              orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
            },
          },
        },
        requesterUser: { select: SUPPORT_TICKET_USER_SELECT },
        messages: {
          orderBy: { createdAt: "asc" },
          include: { attachments: true },
        },
        attachments: { orderBy: { createdAt: "asc" } },
        history: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!ticket) return null;
    const { user, ...rest } = ticket;
    return {
      ...rest,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      marketplaceAccounts: user.marketplaceAccounts,
    } as SupportTicketWithRelations;
  }

  async findTicketsByUserId(userId: string): Promise<SupportTicket[]> {
    return this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
    });
  }

  async listTickets(filters: ListTicketsAdminDto): Promise<{ tickets: SupportTicketWithUser[]; total: number }> {
    const where: Record<string, unknown> = {};

    if (filters.status) where.status = filters.status;
    if (filters.reason) where.reason = filters.reason;
    if (filters.userId) where.userId = filters.userId;
    if (filters.assignedAdminId) where.assignedAdminId = filters.assignedAdminId;
    if (filters.unassigned) where.assignedAdminId = null;

    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {
        ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
        ...(filters.dateTo ? { lte: new Date(filters.dateTo + "T23:59:59.999Z") } : {}),
      };
    }

    const limit = filters.limit ?? 20;
    const offset = filters.offset ?? 0;

    const [tickets, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        take: limit,
        skip: offset,
        include: {
          user: {
            select: {
              ...SUPPORT_TICKET_USER_SELECT,
              marketplaceAccounts: {
                select: SUPPORT_MARKETPLACE_ACCOUNT_SELECT,
                orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
              },
            },
          },
          requesterUser: { select: SUPPORT_TICKET_USER_SELECT },
        },
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return {
      tickets: tickets.map(({ user, ...ticket }) => ({
        ...ticket,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
        },
        marketplaceAccounts: user.marketplaceAccounts,
      })) as SupportTicketWithUser[],
      total,
    };
  }

  async updateTicket(id: string, data: Partial<SupportTicket>): Promise<SupportTicket> {
    return this.prisma.supportTicket.update({ where: { id }, data });
  }

  async createMessage(data: CreateMessageData): Promise<SupportMessage> {
    return this.prisma.supportMessage.create({ data });
  }

  async createAttachment(data: CreateAttachmentData): Promise<SupportAttachment> {
    return this.prisma.supportAttachment.create({ data });
  }

  async findAttachmentById(id: string): Promise<SupportAttachment | null> {
    return this.prisma.supportAttachment.findUnique({ where: { id } });
  }

  async countAttachmentsByTicketId(ticketId: string): Promise<number> {
    return this.prisma.supportAttachment.count({ where: { ticketId } });
  }

  async createStatusHistory(data: CreateStatusHistoryData): Promise<SupportStatusHistory> {
    return this.prisma.supportStatusHistory.create({ data });
  }

  async pollTicket(id: string): Promise<PollTicketResult | null> {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: {
        status: true,
        userChatLocked: true,
        userMessagesRemaining: true,
        lastAdminMessageAt: true,
        lastUserMessageAt: true,
        updatedAt: true,
      },
    });
    return ticket;
  }

  async countsByStatus(): Promise<StatusCounts> {
    const groups = await this.prisma.supportTicket.groupBy({
      by: ["status"],
      _count: { id: true },
    });

    const counts: StatusCounts = {
      open: 0,
      waitingAdmin: 0,
      waitingUser: 0,
      resolved: 0,
      closed: 0,
    };

    for (const g of groups) {
      if (g.status === "OPEN") counts.open = g._count.id;
      else if (g.status === "WAITING_ADMIN") counts.waitingAdmin = g._count.id;
      else if (g.status === "WAITING_USER") counts.waitingUser = g._count.id;
      else if (g.status === "RESOLVED") counts.resolved = g._count.id;
      else if (g.status === "CLOSED") counts.closed = g._count.id;
    }

    return counts;
  }
}
