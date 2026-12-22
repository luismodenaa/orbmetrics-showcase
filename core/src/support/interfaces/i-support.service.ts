import type { SupportTicket, SupportMessage, SupportAttachment } from "@prisma/client";
import type { CreateTicketDto } from "../dto/create-ticket.dto";
import type { CreateSupportMessageDto } from "../dto/create-message.dto";
import type { AdminReplyDto } from "../dto/admin-reply.dto";
import type { UnlockChatDto } from "../dto/unlock-chat.dto";
import type { UpdateTicketStatusDto } from "../dto/update-ticket-status.dto";
import type { ListTicketsAdminDto } from "../dto/list-tickets-admin.dto";
import type {
  SupportTicketWithRelations,
  SupportTicketWithUser,
  PollTicketResult,
  StatusCounts,
} from "./i-support.repository";

export interface ISupportService {
  // User operations
  createTicket(
    userId: string,
    dto: CreateTicketDto,
    requesterUserId?: string,
  ): Promise<SupportTicket>;
  getUserTickets(userId: string): Promise<SupportTicket[]>;
  getTicketForUser(ticketId: string, userId: string): Promise<SupportTicketWithRelations>;
  addUserMessage(
    ticketId: string,
    userId: string,
    dto: CreateSupportMessageDto,
    requesterUserId?: string,
  ): Promise<SupportMessage>;
  markReadByUser(ticketId: string, userId: string): Promise<void>;
  pollTicket(ticketId: string, userId: string): Promise<PollTicketResult>;
  // Admin operations
  listAllTickets(filters: ListTicketsAdminDto): Promise<{ tickets: SupportTicketWithUser[]; total: number }>;
  getTicketForAdmin(ticketId: string): Promise<SupportTicketWithRelations>;
  assignTicket(ticketId: string, adminId: string): Promise<SupportTicket>;
  addAdminMessage(ticketId: string, adminId: string, dto: AdminReplyDto): Promise<SupportMessage>;
  lockChat(ticketId: string, adminId: string): Promise<SupportTicket>;
  unlockChat(ticketId: string, adminId: string, dto: UnlockChatDto): Promise<SupportTicket>;
  updateStatus(ticketId: string, adminId: string, dto: UpdateTicketStatusDto): Promise<SupportTicket>;
  markReadByAdmin(ticketId: string): Promise<void>;
  getStatusCounts(): Promise<StatusCounts>;
  // Attachments
  uploadAttachment(ticketId: string, userId: string, file: Buffer, fileName: string, contentType: string, sizeBytes: number): Promise<SupportAttachment>;
  getAttachmentDownloadUrl(attachmentId: string, requesterId: string): Promise<{ url: string }>;
  getAttachmentDownloadUrlAdmin(attachmentId: string): Promise<{ url: string }>;
}

export const SUPPORT_SERVICE = Symbol("SUPPORT_SERVICE");
