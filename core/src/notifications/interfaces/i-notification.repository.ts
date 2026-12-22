import type { Notification, NotificationType } from '@prisma/client';

export type { Notification };

export type CreateNotificationData = {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  dedupeKey?: string | null;
  inAppVisible?: boolean;
  expiresAt?: Date;
  webPushDispatchExpiresAt?: Date;
};

export type CreatedNotification = {
  notification: Notification;
  webPushDispatchId: string | null;
};

export interface INotificationRepository {
  create(data: CreateNotificationData): Promise<CreatedNotification>;
  createOnce(data: CreateNotificationData & { dedupeKey: string }): Promise<CreatedNotification | null>;
  existsByDedupe(
    userId: string,
    type: NotificationType,
    dedupeKey: string,
  ): Promise<boolean>;
  findByUserId(userId: string, limit: number): Promise<Notification[]>;
  markAsRead(id: string, userId: string): Promise<Notification>;
  markAllAsRead(userId: string): Promise<void>;
  countUnread(userId: string): Promise<number>;
  purgeExpiredHidden(before: Date, limit: number): Promise<number>;
}
