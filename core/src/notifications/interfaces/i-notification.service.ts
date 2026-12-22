import type { Notification, NotificationType } from "@prisma/client";
import type { Observable } from "rxjs";
import type { MessageEvent } from "@nestjs/common";

export type EmailSender = "noreply" | "suporte" | "contato";

export type DiscordChannel = "workers" | "users" | "suporte" | "logs" | "critical";
export type DiscordAlertLevel = "critical" | "warning" | "info";

export interface DiscordAlertOptions {
  channel: DiscordChannel;
  level: DiscordAlertLevel;
  title: string;
  description?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
}

export interface INotificationService {
  create(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<void>;
  createOnce(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    dedupeKey: string,
    data?: Record<string, unknown>,
  ): Promise<boolean>;
  createPushOnlyOnce(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    dedupeKey: string,
    data?: Record<string, unknown>,
  ): Promise<boolean>;
  existsByDedupe(
    userId: string,
    type: NotificationType,
    dedupeKey: string,
  ): Promise<boolean>;
  getByUserId(userId: string, limit?: number): Promise<Notification[]>;
  markAsRead(id: string, userId: string): Promise<Notification>;
  markAllAsRead(userId: string): Promise<void>;
  countUnread(userId: string): Promise<number>;
  createStream(userId: string): Observable<MessageEvent>;
  sendEmail(
    to: string,
    subject: string,
    html: string,
    sender?: EmailSender,
    replyTo?: EmailSender,
  ): Promise<void>;
  sendEmailStrict(
    to: string,
    subject: string,
    html: string,
    sender?: EmailSender,
    replyTo?: EmailSender,
    idempotencyKey?: string,
  ): Promise<void>;
  sendSensitiveEmailStrict(
    to: string,
    subject: string,
    html: string,
    sender?: EmailSender,
    replyTo?: EmailSender,
  ): Promise<void>;
  purgeExpiredHidden(before: Date, limit: number): Promise<number>;
  sendDiscordAlert(options: DiscordAlertOptions): Promise<void>;
}
