import type {
  Marketplace,
  SupportTicket,
  SupportMessage,
  SupportAttachment,
  SupportStatusHistory,
  SupportTicketStatus,
  SupportAuthorType,
  SupportTicketReason,
} from "@prisma/client";
import type { ListTicketsAdminDto } from "../dto/list-tickets-admin.dto";

export type SupportTicketUser = { id: string; name: string; email: string };

export type SupportTicketMarketplaceAccount = {
  id: string;
  marketplace: Marketplace;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  syncStatus: string;
  tokenStatus: string;
};

export type SupportTicketWithRelations = SupportTicket & {
  user: SupportTicketUser;
  requesterUser: SupportTicketUser | null;
  marketplaceAccounts: SupportTicketMarketplaceAccount[];
  messages: (SupportMessage & { attachments: SupportAttachment[] })[];
  attachments: SupportAttachment[];
  history: SupportStatusHistory[];
};

export type SupportTicketWithUser = SupportTicket & {
  user: SupportTicketUser;
  requesterUser: SupportTicketUser | null;
  marketplaceAccounts: SupportTicketMarketplaceAccount[];
};

export type CreateTicketData = {
  userId: string;
  requesterUserId?: string;
  reason: SupportTicketReason;
  subject?: string;
  description: string;
};

export type CreateMessageData = {
  ticketId: string;
  authorType: SupportAuthorType;
  authorUserId?: string;
  authorAdminId?: string;
  body: string;
  visibleToUser?: boolean;
};

export type CreateAttachmentData = {
  ticketId: string;
  messageId?: string;
  uploadedByType: SupportAuthorType;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
};

export type CreateStatusHistoryData = {
  ticketId: string;
  fromStatus: SupportTicketStatus;
  toStatus: SupportTicketStatus;
  changedByAdminId?: string;
};

export type PollTicketResult = {
  status: SupportTicketStatus;
  userChatLocked: boolean;
  userMessagesRemaining: number;
  lastAdminMessageAt: Date | null;
  lastUserMessageAt: Date | null;
  updatedAt: Date;
};

export type StatusCounts = {
  open: number;
  waitingAdmin: number;
  waitingUser: number;
  resolved: number;
  closed: number;
};

export interface ISupportRepository {
  createTicket(data: CreateTicketData): Promise<SupportTicket>;
  findTicketById(id: string): Promise<SupportTicketWithRelations | null>;
  findTicketsByUserId(userId: string): Promise<SupportTicket[]>;
  listTickets(filters: ListTicketsAdminDto): Promise<{ tickets: SupportTicketWithUser[]; total: number }>;
  updateTicket(id: string, data: Partial<SupportTicket>): Promise<SupportTicket>;
  createMessage(data: CreateMessageData): Promise<SupportMessage>;
  createAttachment(data: CreateAttachmentData): Promise<SupportAttachment>;
  findAttachmentById(id: string): Promise<SupportAttachment | null>;
  countAttachmentsByTicketId(ticketId: string): Promise<number>;
  createStatusHistory(data: CreateStatusHistoryData): Promise<SupportStatusHistory>;
  pollTicket(id: string): Promise<PollTicketResult | null>;
  countsByStatus(): Promise<StatusCounts>;
}

export const SUPPORT_REPOSITORY = Symbol("SUPPORT_REPOSITORY");
