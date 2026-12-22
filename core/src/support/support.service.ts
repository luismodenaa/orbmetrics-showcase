import {
  Injectable,
  Inject,
  Logger,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "crypto";
import type { SupportTicket, SupportMessage, SupportAttachment } from "@prisma/client";
import { SupportTicketStatus, SupportAuthorType } from "@prisma/client";
import { NotificationService } from "../notifications/notification.service";
import { UsersRepository } from "../users/users.repository";
import { STORAGE_SERVICE, type IStorageService } from "../storage/interfaces/i-storage.service";
import { SUPPORT_REPOSITORY, type ISupportRepository, type SupportTicketWithRelations, type SupportTicketWithUser, type StatusCounts } from "./interfaces/i-support.repository";
import type { ISupportService } from "./interfaces/i-support.service";
import type { CreateTicketDto } from "./dto/create-ticket.dto";
import type { CreateSupportMessageDto } from "./dto/create-message.dto";
import type { AdminReplyDto } from "./dto/admin-reply.dto";
import type { UnlockChatDto } from "./dto/unlock-chat.dto";
import type { UpdateTicketStatusDto } from "./dto/update-ticket-status.dto";
import type { ListTicketsAdminDto } from "./dto/list-tickets-admin.dto";
import type { PollTicketResult } from "./interfaces/i-support.repository";

const ALLOWED_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    return "&#39;";
  });
}

// ─── Email templates ──────────────────────────────────────────────────────────

function buildEmailWrapper(content: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <style>:root{color-scheme:light;supported-color-schemes:light}</style>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f4f5" style="background-color:#f4f4f5;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border-collapse:collapse">
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:28px 32px;text-align:center;border-radius:12px 12px 0 0;border-bottom:1px solid #f0f0f0">
            <img src="https://orbmetrics.example/orbmetrics-themelight.png" alt="OrbMetrics" width="160" style="display:block;margin:0 auto;border:0;width:160px;max-width:100%;height:auto">
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px 28px">
            ${content}
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:0 28px 24px;border-top:1px solid #f0f0f0;border-radius:0 0 12px 12px">
            <p style="margin:16px 0 0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5">
              Este é um e-mail automático — por favor, não responda a esta mensagem.<br>
              OrbMetrics · <a href="https://orbmetrics.example" style="color:#9ca3af;text-decoration:none">orbmetrics.example</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function buildTicketOpenedEmail(ticket: { id: string; reason: string; subject?: string | null; description: string }): string {
  const shortId = ticket.id.slice(-6).toUpperCase();
  const safeReason = escapeHtml(ticket.reason);
  const safeSubject = escapeHtml(ticket.subject ?? "(sem assunto)");
  const safeDescription = escapeHtml(ticket.description.slice(0, 600));
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Novo ticket de suporte</h2>
    <p style="margin:0 0 24px;color:#6b7280;font-size:13px">Ticket <strong>#${shortId}</strong> aberto e aguardando atendimento.</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb">
      <tr>
        <td style="padding:10px 14px;background:#f9fafb;color:#6b7280;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;width:90px;border-bottom:1px solid #e5e7eb">Motivo</td>
        <td style="padding:10px 14px;background:#ffffff;color:#111827;font-size:13px;border-bottom:1px solid #e5e7eb">${safeReason}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;background:#f9fafb;color:#6b7280;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">Assunto</td>
        <td style="padding:10px 14px;background:#ffffff;color:#111827;font-size:13px">${safeSubject}</td>
      </tr>
    </table>
    <p style="margin:0 0 8px;color:#6b7280;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">Descrição</p>
    <div style="padding:14px 16px;background:#f9fafb;border-left:3px solid #6366f1;border-radius:4px;color:#374151;font-size:13px;line-height:1.7;margin:0 0 24px;white-space:pre-wrap">${safeDescription}${ticket.description.length > 600 ? "…" : ""}</div>
    <p style="margin:0;color:#9ca3af;font-size:12px">ID completo: <code style="font-family:monospace;color:#374151">${ticket.id}</code></p>
  `);
}

function buildAdminRepliedEmail(userName: string, ticketId: string, subject?: string | null): string {
  const shortId = ticketId.slice(-6).toUpperCase();
  const dashboardUrl = `${process.env.FRONTEND_URL ?? "https://orbmetrics.example"}/dashboard/suporte/${ticketId}`;
  const safeUserName = escapeHtml(userName);
  const safeSubjectSuffix = subject ? ` — ${escapeHtml(subject)}` : "";
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Suporte respondeu ao seu ticket</h2>
    <p style="margin:0 0 16px;color:#374151">Olá, <strong>${safeUserName}</strong>!</p>
    <p style="margin:0 0 24px;color:#374151;line-height:1.6">
      Nossa equipe respondeu ao seu ticket <strong>#${shortId}</strong>${safeSubjectSuffix}.<br>
      Acesse a plataforma para visualizar a resposta.
    </p>
    <div style="text-align:center;margin:0 0 24px">
      <a href="${dashboardUrl}" style="display:inline-block;padding:12px 28px;background:#6366f1;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">
        Ver ticket
      </a>
    </div>
    <p style="margin:0;color:#9ca3af;font-size:12px;text-align:center">
      Ou acesse: <a href="${dashboardUrl}" style="color:#6366f1;text-decoration:none">${dashboardUrl}</a>
    </p>
  `);
}

function buildUserRepliedEmail(ticketId: string, subject: string | null | undefined, messageBody: string): string {
  const shortId = ticketId.slice(-6).toUpperCase();
  const safeSubject = subject ? `Assunto: <strong>${escapeHtml(subject)}</strong>` : `ID: ${ticketId}`;
  const safeMessageBody = escapeHtml(messageBody.slice(0, 600));
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Usuário respondeu no ticket #${shortId}</h2>
    <p style="margin:0 0 24px;color:#6b7280;font-size:13px">${safeSubject}</p>
    <p style="margin:0 0 8px;color:#6b7280;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em">Mensagem</p>
    <div style="padding:14px 16px;background:#f9fafb;border-left:3px solid #6366f1;border-radius:4px;color:#374151;font-size:13px;line-height:1.7;margin:0 0 24px;white-space:pre-wrap">${safeMessageBody}${messageBody.length > 600 ? "…" : ""}</div>
    <p style="margin:0;color:#9ca3af;font-size:12px">Cota de mensagens esgotada — libere a próxima resposta no painel de suporte.</p>
  `);
}

function buildTicketResolvedEmail(userName: string, ticketId: string, resolved: boolean): string {
  const shortId = ticketId.slice(-6).toUpperCase();
  const action = resolved ? "resolvido" : "encerrado";
  const dashboardUrl = `${process.env.FRONTEND_URL ?? "https://orbmetrics.example"}/dashboard/suporte`;
  const safeUserName = escapeHtml(userName);
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Ticket ${action}</h2>
    <p style="margin:0 0 16px;color:#374151">Olá, <strong>${safeUserName}</strong>!</p>
    <p style="margin:0 0 24px;color:#374151;line-height:1.6">
      Seu ticket <strong>#${shortId}</strong> foi ${action} pela nossa equipe de suporte.
      ${resolved ? "Esperamos ter ajudado!" : ""}
    </p>
    ${resolved ? "" : `<p style="margin:0 0 24px;color:#374151;line-height:1.6">Se precisar de mais ajuda, abra um novo ticket a qualquer momento.</p>`}
    <div style="text-align:center;margin:0 0 24px">
      <a href="${dashboardUrl}" style="display:inline-block;padding:12px 28px;background:#6366f1;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">
        ${resolved ? "Ver meus tickets" : "Abrir novo ticket"}
      </a>
    </div>
  `);
}

@Injectable()
export class SupportService implements ISupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @Inject(SUPPORT_REPOSITORY) private readonly repo: ISupportRepository,
    private readonly notificationService: NotificationService,
    private readonly usersRepository: UsersRepository,
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
    private readonly config: ConfigService,
  ) {}

  // ─── User operations ──────────────────────────────────────────────────────

  async createTicket(
    userId: string,
    dto: CreateTicketDto,
    requesterUserId?: string,
  ): Promise<SupportTicket> {
    const ticket = await this.repo.createTicket({
      userId,
      requesterUserId: requesterUserId ?? userId,
      reason: dto.reason,
      subject: dto.subject,
      description: dto.description,
    });

    const updated = await this.repo.updateTicket(ticket.id, {
      status: SupportTicketStatus.WAITING_ADMIN,
    });

    await this.repo.createStatusHistory({
      ticketId: ticket.id,
      fromStatus: SupportTicketStatus.OPEN,
      toStatus: SupportTicketStatus.WAITING_ADMIN,
    });

    this._notifyTicketOpened(updated).catch((e) =>
      this.logger.error(`Falha ao notificar abertura de ticket: ${String(e)}`),
    );

    return updated;
  }

  async getUserTickets(userId: string): Promise<SupportTicket[]> {
    return this.repo.findTicketsByUserId(userId);
  }

  async getTicketForUser(ticketId: string, userId: string): Promise<SupportTicketWithRelations> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== userId) throw new ForbiddenException("Acesso não autorizado");

    const filteredMessages = {
      ...ticket,
      messages: ticket.messages.filter((m) => m.visibleToUser),
    };
    return filteredMessages as SupportTicketWithRelations;
  }

  async addUserMessage(
    ticketId: string,
    userId: string,
    dto: CreateSupportMessageDto,
    requesterUserId?: string,
  ): Promise<SupportMessage> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== userId) throw new ForbiddenException("Acesso não autorizado");

    if (ticket.status === SupportTicketStatus.CLOSED) {
      throw new ForbiddenException("Ticket encerrado definitivamente");
    }
    if (ticket.userChatLocked || ticket.userMessagesRemaining <= 0) {
      throw new ForbiddenException("Chat bloqueado — aguarde o suporte liberar uma resposta");
    }

    const message = await this.repo.createMessage({
      ticketId,
      authorType: SupportAuthorType.USER,
      authorUserId: requesterUserId ?? userId,
      body: dto.body,
      visibleToUser: true,
    });

    const remaining = ticket.userMessagesRemaining - 1;
    const shouldLock = remaining <= 0;

    await this.repo.updateTicket(ticketId, {
      userMessagesRemaining: remaining,
      userChatLocked: shouldLock,
      lastUserMessageAt: new Date(),
      status: shouldLock ? SupportTicketStatus.WAITING_ADMIN : ticket.status,
    });

    if (shouldLock) {
      this._notifyUserReplied(ticket, message).catch((e) =>
        this.logger.error(`Falha ao notificar resposta do usuário: ${String(e)}`),
      );
    }

    return message;
  }

  async markReadByUser(ticketId: string, userId: string): Promise<void> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== userId) throw new ForbiddenException("Acesso não autorizado");
    await this.repo.updateTicket(ticketId, { lastReadByUserAt: new Date() });
  }

  async pollTicket(ticketId: string, userId: string): Promise<PollTicketResult> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== userId) throw new ForbiddenException("Acesso não autorizado");

    const poll = await this.repo.pollTicket(ticketId);
    if (!poll) throw new NotFoundException("Ticket não encontrado");
    return poll;
  }

  // ─── Admin operations ─────────────────────────────────────────────────────

  async listAllTickets(filters: ListTicketsAdminDto): Promise<{ tickets: SupportTicketWithUser[]; total: number }> {
    return this.repo.listTickets(filters);
  }

  async getTicketForAdmin(ticketId: string): Promise<SupportTicketWithRelations> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    return ticket;
  }

  async assignTicket(ticketId: string, adminId: string): Promise<SupportTicket> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    return this.repo.updateTicket(ticketId, { assignedAdminId: adminId });
  }

  async addAdminMessage(ticketId: string, adminId: string, dto: AdminReplyDto): Promise<SupportMessage> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");

    if (ticket.status === SupportTicketStatus.CLOSED) {
      throw new ForbiddenException("Ticket encerrado definitivamente");
    }

    const message = await this.repo.createMessage({
      ticketId,
      authorType: SupportAuthorType.ADMIN,
      authorAdminId: adminId,
      body: dto.body,
      visibleToUser: dto.visibleToUser ?? true,
    });

    const allowedUserMessages = dto.allowedUserMessages ?? 0;
    const shouldUnlock = allowedUserMessages > 0;

    const updates: Partial<SupportTicket> = {
      lastAdminMessageAt: new Date(),
      assignedAdminId: adminId,
    };

    if (shouldUnlock) {
      updates.userChatLocked = false;
      updates.userMessagesRemaining = allowedUserMessages;
      updates.status = SupportTicketStatus.WAITING_USER;
    }

    await this.repo.updateTicket(ticketId, updates);

    if (message.visibleToUser) {
      const updatedTicket = await this.repo.findTicketById(ticketId);
      if (updatedTicket) {
        this._notifyAdminReplied(updatedTicket, message, shouldUnlock, allowedUserMessages).catch((e) =>
          this.logger.error(`Falha ao notificar resposta do admin: ${String(e)}`),
        );
      }
    }

    return message;
  }

  async lockChat(ticketId: string, _adminId: string): Promise<SupportTicket> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    return this.repo.updateTicket(ticketId, {
      userChatLocked: true,
      userMessagesRemaining: 0,
    });
  }

  async unlockChat(ticketId: string, _adminId: string, dto: UnlockChatDto): Promise<SupportTicket> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    return this.repo.updateTicket(ticketId, {
      userChatLocked: false,
      userMessagesRemaining: dto.allowedMessages,
      status: SupportTicketStatus.WAITING_USER,
    });
  }

  async updateStatus(ticketId: string, adminId: string, dto: UpdateTicketStatusDto): Promise<SupportTicket> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");

    const isClosed =
      dto.status === SupportTicketStatus.RESOLVED ||
      dto.status === SupportTicketStatus.CLOSED;

    const updates: Partial<SupportTicket> = {
      status: dto.status,
      ...(isClosed ? { closedAt: new Date(), userChatLocked: true, userMessagesRemaining: 0 } : {}),
    };

    const updated = await this.repo.updateTicket(ticketId, updates);

    await this.repo.createStatusHistory({
      ticketId,
      fromStatus: ticket.status,
      toStatus: dto.status,
      changedByAdminId: adminId,
    });

    if (isClosed && ticket.status !== dto.status) {
      this._notifyTicketResolved(updated).catch((e) =>
        this.logger.error(`Falha ao notificar encerramento: ${String(e)}`),
      );
    }

    return updated;
  }

  async markReadByAdmin(ticketId: string): Promise<void> {
    await this.repo.updateTicket(ticketId, { lastReadByAdminAt: new Date() });
  }

  async getStatusCounts(): Promise<StatusCounts> {
    return this.repo.countsByStatus();
  }

  // ─── Attachments ──────────────────────────────────────────────────────────

  async uploadAttachment(
    ticketId: string,
    userId: string,
    file: Buffer,
    fileName: string,
    contentType: string,
    sizeBytes: number,
  ): Promise<SupportAttachment> {
    const ticket = await this.repo.findTicketById(ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== userId) throw new ForbiddenException("Acesso não autorizado");
    if (
      ticket.status === SupportTicketStatus.CLOSED ||
      ticket.status === SupportTicketStatus.RESOLVED
    ) {
      throw new ForbiddenException("Ticket não aceita novos anexos");
    }

    const initialAttachmentGraceMs =
      this.config.get<number>("SUPPORT_INITIAL_ATTACHMENT_GRACE_MS") ?? 300_000;
    const isInitialAttachmentWindow =
      ticket.messages.length === 0 &&
      ticket.status === SupportTicketStatus.WAITING_ADMIN &&
      Date.now() - ticket.createdAt.getTime() <= initialAttachmentGraceMs;

    if (
      !isInitialAttachmentWindow &&
      (ticket.userChatLocked || ticket.userMessagesRemaining <= 0)
    ) {
      throw new ForbiddenException(
        "Anexos só podem ser enviados ao abrir o ticket ou quando o chat estiver liberado",
      );
    }

    if (!ALLOWED_CONTENT_TYPES.includes(contentType)) {
      throw new BadRequestException(
        `Tipo de arquivo não permitido. Tipos aceitos: ${ALLOWED_CONTENT_TYPES.join(", ")}`,
      );
    }

    const maxBytes = this.config.get<number>("SUPPORT_ATTACHMENT_MAX_SIZE_BYTES") ?? 5_242_880;
    if (sizeBytes > maxBytes) {
      throw new BadRequestException(
        `Arquivo muito grande. Tamanho máximo: ${Math.round(maxBytes / 1024 / 1024)}MB`,
      );
    }

    const maxPerTicket = this.config.get<number>("SUPPORT_ATTACHMENT_MAX_PER_TICKET") ?? 10;
    const existingCount = await this.repo.countAttachmentsByTicketId(ticketId);
    if (existingCount >= maxPerTicket) {
      throw new BadRequestException(`Limite de ${maxPerTicket} anexos por ticket atingido`);
    }

    const prefix = this.config.get<string>("SUPPORT_ATTACHMENT_PREFIX") ?? "support";
    const ext = fileName.split(".").pop() ?? "jpg";
    const storageKey = `${prefix}/${ticketId}/${randomUUID()}.${ext}`;

    await this.storageService.uploadFile(storageKey, file, contentType);

    return this.repo.createAttachment({
      ticketId,
      uploadedByType: SupportAuthorType.USER,
      storageKey,
      fileName,
      contentType,
      sizeBytes,
    });
  }

  async getAttachmentDownloadUrl(attachmentId: string, requesterId: string): Promise<{ url: string }> {
    const attachment = await this.repo.findAttachmentById(attachmentId);
    if (!attachment) throw new NotFoundException("Anexo não encontrado");

    const ticket = await this.repo.findTicketById(attachment.ticketId);
    if (!ticket) throw new NotFoundException("Ticket não encontrado");
    if (ticket.userId !== requesterId) throw new ForbiddenException("Acesso não autorizado");

    const url = await this.storageService.createDownloadUrl(attachment.storageKey);
    return { url };
  }

  async getAttachmentDownloadUrlAdmin(attachmentId: string): Promise<{ url: string }> {
    const attachment = await this.repo.findAttachmentById(attachmentId);
    if (!attachment) throw new NotFoundException("Anexo não encontrado");
    const url = await this.storageService.createDownloadUrl(attachment.storageKey);
    return { url };
  }

  // ─── Notificações (fire-and-forget) ──────────────────────────────────────

  private async _notifyTicketOpened(ticket: SupportTicket): Promise<void> {
    const to = this.config.get<string>("SUPPORT_EMAIL_TO") ?? "contato@orbmetrics.example";
    const subject = `[Suporte] Novo ticket #${ticket.id.slice(-6).toUpperCase()} — ${ticket.reason}`;
    const user = await this.usersRepository.findById(ticket.userId);

    await this.notificationService.sendEmail(to, subject, buildTicketOpenedEmail(ticket), "contato");
    await this.notificationService.sendDiscordAlert({
      channel: "suporte",
      level: "info",
      title: `🎫 Novo ticket #${ticket.id.slice(-6).toUpperCase()}`,
      description: ticket.description.slice(0, 300) + (ticket.description.length > 300 ? "…" : ""),
      fields: [
        { name: "Usuário", value: user ? `${user.name} (${user.email})` : ticket.userId, inline: false },
        { name: "Assunto", value: ticket.subject ?? "(sem assunto)", inline: false },
        { name: "Motivo", value: ticket.reason, inline: true },
        { name: "Status", value: ticket.status, inline: true },
        { name: "ID completo", value: ticket.id, inline: false },
      ],
    });
  }

  private async _notifyAdminReplied(
    ticket: SupportTicket,
    message: SupportMessage,
    unlocked: boolean,
    allowedMessages: number,
  ): Promise<void> {
    const user = await this.usersRepository.findById(ticket.userId);
    if (!user) return;

    const title = "Suporte respondeu ao seu ticket";
    const body = `O suporte respondeu ao seu ticket #${ticket.id.slice(-6).toUpperCase()}${ticket.subject ? ` — ${ticket.subject}` : ""}`;

    await this.notificationService.createOnce(
      ticket.userId,
      "SUPPORT_TICKET_REPLY",
      title,
      body,
      `support-reply:${message.id}`,
      {
        ticketId: ticket.id,
        actionUrl: `/dashboard/suporte/${ticket.id}`,
      },
    );

    await this.notificationService.sendEmail(
      user.email,
      `Suporte respondeu ao seu ticket #${ticket.id.slice(-6).toUpperCase()}`,
      buildAdminRepliedEmail(user.name, ticket.id, ticket.subject),
      "suporte",
    );
  }

  private async _notifyUserReplied(ticket: SupportTicket, message: SupportMessage): Promise<void> {
    const to = this.config.get<string>("SUPPORT_EMAIL_TO") ?? "contato@orbmetrics.example";
    const subject = `[OrbMetrics] Usuário respondeu no ticket #${ticket.id.slice(-6).toUpperCase()}`;
    const user = await this.usersRepository.findById(ticket.userId);

    await this.notificationService.sendEmail(
      to,
      subject,
      buildUserRepliedEmail(ticket.id, ticket.subject, message.body),
      "contato",
    );
    await this.notificationService.sendDiscordAlert({
      channel: "suporte",
      level: "info",
      title: `💬 Usuário respondeu — ticket #${ticket.id.slice(-6).toUpperCase()}`,
      description: `"${message.body.slice(0, 300)}${message.body.length > 300 ? "…" : ""}"`,
      fields: [
        { name: "Usuário", value: user ? `${user.name} (${user.email})` : ticket.userId, inline: false },
        { name: "Assunto", value: ticket.subject ?? "(sem assunto)", inline: false },
        { name: "Motivo", value: ticket.reason, inline: true },
        { name: "Status", value: ticket.status, inline: true },
        { name: "ID completo", value: ticket.id, inline: false },
      ],
    });
  }

  private async _notifyTicketResolved(ticket: SupportTicket): Promise<void> {
    const user = await this.usersRepository.findById(ticket.userId);
    if (!user) return;

    const isResolved = ticket.status === SupportTicketStatus.RESOLVED;
    const title = isResolved ? "Ticket resolvido" : "Ticket encerrado";
    const body = `Seu ticket #${ticket.id.slice(-6).toUpperCase()} foi ${isResolved ? "resolvido" : "encerrado"}.`;

    await this.notificationService.createOnce(
      ticket.userId,
      "SUPPORT_TICKET_RESOLVED",
      title,
      body,
      `support-resolved:${ticket.id}:${ticket.status}:${ticket.updatedAt.toISOString()}`,
      {
        ticketId: ticket.id,
        actionUrl: `/dashboard/suporte/${ticket.id}`,
      },
    );

    await this.notificationService.sendEmail(
      user.email,
      `Seu ticket #${ticket.id.slice(-6).toUpperCase()} foi ${isResolved ? "resolvido" : "encerrado"}`,
      buildTicketResolvedEmail(user.name, ticket.id, isResolved),
      "suporte",
    );
  }
}
