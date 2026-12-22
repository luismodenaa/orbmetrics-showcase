import {
  Injectable,
  Logger,
  MessageEvent,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { EventEmitter } from "events";
import { Resend } from "resend";
import axios from "axios";
import type { Notification, NotificationType } from "@prisma/client";
import Redis from "ioredis";
import { randomUUID } from "crypto";
import { CacheService } from "../cache/cache.service";
import { NotificationRepository } from "./notification.repository";
import type {
  INotificationService,
  EmailSender,
  DiscordChannel,
  DiscordAlertLevel,
  DiscordAlertOptions,
} from "./interfaces/i-notification.service";
import { isLocalRuntimeEnvironment } from "../shared/utils/runtime-env.utils";
import {
  shouldCreateWebPushDispatch,
  WEB_PUSH_DISPATCH_REQUEST_CHANNEL,
} from "../web-push/web-push.types";

const WEB_PUSH_DISPATCH_TTL_MS = 24 * 60 * 60 * 1000;
const PUSH_ONLY_NOTIFICATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SENDER_FROM: Record<EmailSender, string> = {
  noreply: process.env.RESEND_FROM_NOREPLY ?? "OrbMetrics <no-reply@orbmetrics.example>",
  suporte: process.env.RESEND_FROM_SUPORTE ?? "OrbMetrics Suporte <suporte@orbmetrics.example>",
  contato: process.env.RESEND_FROM_CONTATO ?? "OrbMetrics <contato@orbmetrics.example>",
};

const DISCORD_COLORS: Record<DiscordAlertLevel, number> = {
  critical: 0xed4245,
  warning: 0xfee75c,
  info: 0x57f287,
};

const DISCORD_LEVEL_EMOJI: Record<DiscordAlertLevel, string> = {
  critical: "🚨",
  warning: "⚠️",
  info: "✅",
};

const DISCORD_LEVEL_LABEL: Record<DiscordAlertLevel, string> = {
  critical: "CRÍTICO",
  warning: "ATENÇÃO",
  info: "INFO",
};

const DISCORD_CHANNEL_LABEL: Record<DiscordChannel, string> = {
  workers: "⚙️  Workers",
  users: "👥  Users",
  suporte: "🎧  Suporte",
  logs: "📋  Logs",
  critical: "🔴  Critical",
};

/** Preview em log localhost: curto demais corta OTP/código no fim do HTML. */
const LOCALHOST_EMAIL_LOG_PREVIEW_MAX_CHARS = 2_000;
const NOTIFICATION_PUBSUB_CHANNEL = "orbmetrics:notifications:created";

type NotificationPubSubMessage = {
  originInstanceId: string;
  notification: Notification;
};

@Injectable()
export class NotificationService
  implements INotificationService, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationService.name);
  private readonly emitter = new EventEmitter();
  private readonly instanceId = randomUUID();
  private readonly isLocalRuntime = isLocalRuntimeEnvironment();
  private readonly resend?: Resend;
  private subscriber?: Redis;

  constructor(
    private readonly notificationRepository: NotificationRepository,
    private readonly cacheService: CacheService,
  ) {
    // Suporta até 500 usuários com SSE simultâneo sem warnings de memory leak
    this.emitter.setMaxListeners(500);

    if (!this.isLocalRuntime || process.env.RESEND_API_KEY?.trim()) {
      this.resend = new Resend(process.env.RESEND_API_KEY);
    }
  }

  async onModuleInit(): Promise<void> {
    this.subscriber = new Redis(process.env.REDIS_URL ?? "redis://localhost:6380", {
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    });
    this.subscriber.on("error", (err) =>
      this.logger.warn(`Redis pub/sub de notificações indisponível: ${err.message}`),
    );
    this.subscriber.on("message", (_channel, raw) => {
      this.handlePubSubMessage(raw);
    });

    try {
      await this.subscriber.subscribe(NOTIFICATION_PUBSUB_CHANNEL);
    } catch (error) {
      this.logger.warn(
        `Não foi possível assinar pub/sub de notificações: ${String(error)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber) {
      await this.subscriber.quit();
    }
  }

  async create(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<void> {
    const created = await this.notificationRepository.create({
      userId,
      type,
      title,
      body,
      data,
      inAppVisible: true,
      ...this.resolveWebPushDispatchIntent(type),
    });

    this.emitLocal(created.notification);
    await this.publishCreatedNotification(created.notification);
    await this.publishWebPushDispatch(created.webPushDispatchId);
  }

  async createOnce(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    dedupeKey: string,
    data?: Record<string, unknown>,
  ): Promise<boolean> {
    const created = await this.notificationRepository.createOnce({
      userId,
      type,
      title,
      body,
      dedupeKey,
      data,
      inAppVisible: true,
      ...this.resolveWebPushDispatchIntent(type),
    });
    if (!created) return false;

    this.emitLocal(created.notification);
    await this.publishCreatedNotification(created.notification);
    await this.publishWebPushDispatch(created.webPushDispatchId);
    return true;
  }

  async createPushOnlyOnce(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    dedupeKey: string,
    data?: Record<string, unknown>,
  ): Promise<boolean> {
    const created = await this.notificationRepository.createOnce({
      userId,
      type,
      title,
      body,
      dedupeKey,
      data,
      inAppVisible: false,
      expiresAt: new Date(Date.now() + PUSH_ONLY_NOTIFICATION_RETENTION_MS),
      ...this.resolveWebPushDispatchIntent(type),
    });
    if (!created) return false;

    await this.publishWebPushDispatch(created.webPushDispatchId);
    return true;
  }

  existsByDedupe(
    userId: string,
    type: NotificationType,
    dedupeKey: string,
  ): Promise<boolean> {
    return this.notificationRepository.existsByDedupe(userId, type, dedupeKey);
  }

  getByUserId(userId: string, limit = 20): Promise<Notification[]> {
    return this.notificationRepository.findByUserId(userId, limit);
  }

  markAsRead(id: string, userId: string): Promise<Notification> {
    return this.notificationRepository.markAsRead(id, userId);
  }

  markAllAsRead(userId: string): Promise<void> {
    return this.notificationRepository.markAllAsRead(userId);
  }

  countUnread(userId: string): Promise<number> {
    return this.notificationRepository.countUnread(userId);
  }

  purgeExpiredHidden(before: Date, limit: number): Promise<number> {
    return this.notificationRepository.purgeExpiredHidden(before, limit);
  }

  /**
   * Cria um stream SSE para o usuário.
   * Cada aba do browser cria uma subscription independente — múltiplas abas funcionam corretamente.
   * Heartbeat a cada 25s evita timeout de proxy/nginx.
   */
  createStream(userId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const listener = (notification: Notification) => {
        subscriber.next({ data: notification });
      };

      const heartbeat = setInterval(() => {
        subscriber.next({ data: "" });
      }, 25000);

      this.emitter.on(`notification:${userId}`, listener);

      return () => {
        clearInterval(heartbeat);
        this.emitter.off(`notification:${userId}`, listener);
      };
    });
  }

  private emitLocal(notification: Notification): void {
    this.emitter.emit(`notification:${notification.userId}`, notification);
  }

  private async publishCreatedNotification(notification: Notification): Promise<void> {
    try {
      await this.cacheService.publish(NOTIFICATION_PUBSUB_CHANNEL, {
        originInstanceId: this.instanceId,
        notification,
      } satisfies NotificationPubSubMessage);
    } catch (error) {
      this.logger.warn(`Falha ao publicar notificação no Redis: ${String(error)}`);
    }
  }

  private async publishWebPushDispatch(dispatchId: string | null): Promise<void> {
    if (!dispatchId) return;
    try {
      await this.cacheService.publish(WEB_PUSH_DISPATCH_REQUEST_CHANNEL, {
        dispatchId,
      });
    } catch {
      // O outbox no PostgreSQL permanece pendente e será recuperado pelo scheduler.
      this.logger.warn(
        `Falha ao sinalizar dispatch Web Push ${dispatchId}; recuperação agendada`,
      );
    }
  }

  private resolveWebPushDispatchIntent(
    type: NotificationType,
  ): { webPushDispatchExpiresAt: Date } | Record<string, never> {
    if (
      process.env.WEB_PUSH_ENABLED !== "true" ||
      !shouldCreateWebPushDispatch(type)
    ) {
      return {};
    }
    return {
      webPushDispatchExpiresAt: new Date(
        Date.now() + WEB_PUSH_DISPATCH_TTL_MS,
      ),
    };
  }

  private handlePubSubMessage(raw: string): void {
    try {
      const message = JSON.parse(raw) as NotificationPubSubMessage;
      if (message.originInstanceId === this.instanceId) return;
      if (!message.notification?.userId) return;
      this.emitLocal(message.notification);
    } catch {
      // Mensagem inválida no canal compartilhado; ignora para preservar SSE.
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    sender: EmailSender = "noreply",
    replyTo?: EmailSender,
  ): Promise<void> {
    if (this.isLocalRuntime) {
      this.logger.log(
        this.formatLocalhostSuppressedEmailLog("sendEmail", sender, replyTo, to, subject, html),
      );
      return;
    }

    if (!this.resend) {
      this.logger.warn(`sendEmail ignorado: Resend indisponível (to=${to})`);
      return;
    }

    const { error } = await this.resend.emails.send({
      from: SENDER_FROM[sender],
      to,
      subject,
      html,
      ...(replyTo ? { reply_to: SENDER_FROM[replyTo] } : {}),
    });

    if (error) {
      // Log e absorve a falha — a API key pode não estar configurada em dev.
      // O fluxo de negócio não pode travar por indisponibilidade de e-mail.
      this.logger.error(`sendEmail falhou (to=${to}): ${error.message}`);
    }
  }

  async sendEmailStrict(
    to: string,
    subject: string,
    html: string,
    sender: EmailSender = "noreply",
    replyTo?: EmailSender,
    idempotencyKey?: string,
  ): Promise<void> {
    if (this.isLocalRuntime) {
      this.logger.log(
        this.formatLocalhostSuppressedEmailLog(
          "sendEmailStrict",
          sender,
          replyTo,
          to,
          subject,
          html,
        ),
      );
      return;
    }

    if (!this.resend) {
      throw new Error(`Resend indisponível (to=${to})`);
    }

    const { error } = await this.resend.emails.send(
      {
        from: SENDER_FROM[sender],
        to,
        subject,
        html,
        ...(replyTo ? { reply_to: SENDER_FROM[replyTo] } : {}),
      },
      idempotencyKey ? { idempotencyKey } : undefined,
    );

    if (error) {
      throw new Error(error.message);
    }
  }

  async sendSensitiveEmailStrict(
    to: string,
    subject: string,
    html: string,
    sender: EmailSender = "noreply",
    replyTo?: EmailSender,
  ): Promise<void> {
    if (this.isLocalRuntime) {
      this.logger.log(
        this.formatLocalhostSuppressedEmailLog(
          "sendSensitiveEmailStrict",
          sender,
          replyTo,
          to,
          subject,
          html,
        ),
      );
      return;
    }

    if (!this.resend) {
      throw new Error("Entrega de e-mail sensível indisponível");
    }

    try {
      const { error } = await this.resend.emails.send({
        from: SENDER_FROM[sender],
        to,
        subject,
        html,
        ...(replyTo ? { reply_to: SENDER_FROM[replyTo] } : {}),
      });
      if (!error) return;
    } catch {
      // Nunca propaga o objeto do provedor: ele pode carregar destinatário/corpo.
    }
    throw new Error("Falha ao entregar e-mail sensível");
  }

  async sendDiscordAlert(options: DiscordAlertOptions): Promise<void> {
    const webhookUrl = this.getDiscordWebhookUrl(options.channel);
    if (!webhookUrl) {
      this.logger.warn(
        `sendDiscordAlert ignorado: webhook ausente para channel=${options.channel}`,
      );
      return;
    }

    const emoji = DISCORD_LEVEL_EMOJI[options.level];
    const levelLabel = DISCORD_LEVEL_LABEL[options.level];
    const channelLabel = DISCORD_CHANNEL_LABEL[options.channel];

    const fields = options.fields ?? [];

    // Separador visual entre description e fields quando ambos existem
    const separator =
      options.description && fields.length > 0
        ? [{ name: "\u200b", value: "\u200b", inline: false }]
        : [];

    const embed = {
      author: {
        name: channelLabel,
      },
      color: DISCORD_COLORS[options.level],
      title: `${emoji}  ${options.title}`,
      description: options.description
        ? `> ${options.description.replace(/\n/g, "\n> ")}`
        : undefined,
      fields: [...separator, ...fields],
      footer: {
        text: `OrbMetrics  ·  ${levelLabel}`,
      },
      timestamp: new Date().toISOString(),
    };

    const payload = {
      username: "OrbMetrics Monitor",
      embeds: [embed],
    };

    try {
      await axios.post(webhookUrl, payload, { timeout: 5_000 });
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `sendDiscordAlert falhou (channel=${options.channel}, status=${status ?? "n/a"}): ${message}`,
      );
    }
  }

  private getDiscordWebhookUrl(channel: DiscordChannel): string | undefined {
    if (channel === "workers") return process.env.DISCORD_WEBHOOK_WORKERS;
    if (channel === "users") return process.env.DISCORD_WEBHOOK_USERS;
    if (channel === "suporte") return process.env.DISCORD_WEBHOOK_SUPORTE;
    if (channel === "logs") return process.env.DISCORD_WEBHOOK_LOGS;
    if (channel === "critical") return process.env.DISCORD_WEBHOOK_CRITICAL;
    return undefined;
  }

  private formatLocalhostSuppressedEmailLog(
    method: "sendEmail" | "sendEmailStrict" | "sendSensitiveEmailStrict",
    sender: EmailSender,
    replyTo: EmailSender | undefined,
    to: string,
    subject: string,
    html: string,
  ): string {
    const links = this.extractEmailLinks(html);
    const linksPart = links.length > 0 ? ` links=${JSON.stringify(links)}` : "";

    return `[localhost] ${method} suprimido sender=${sender} replyTo=${replyTo ?? "none"} to=${to} subject=${JSON.stringify(subject)}${linksPart} preview=${JSON.stringify(this.buildEmailPreview(html))}`;
  }

  private extractEmailLinks(html: string): string[] {
    const links: string[] = [];
    const seen = new Set<string>();
    const hrefPattern = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

    let match: RegExpExecArray | null;
    while ((match = hrefPattern.exec(html)) !== null) {
      const href = (match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (
        !href ||
        href.startsWith("mailto:") ||
        href.startsWith("tel:") ||
        href.startsWith("javascript:")
      ) {
        continue;
      }
      if (seen.has(href)) continue;
      seen.add(href);
      links.push(href);
    }

    return links;
  }

  private buildEmailPreview(html: string): string {
    const plain = html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (plain.length <= LOCALHOST_EMAIL_LOG_PREVIEW_MAX_CHARS) {
      return plain;
    }

    return `${plain.slice(0, LOCALHOST_EMAIL_LOG_PREVIEW_MAX_CHARS)}… (${plain.length} chars no total)`;
  }
}
