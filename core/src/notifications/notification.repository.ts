import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  INotificationRepository,
  CreateNotificationData,
  CreatedNotification,
} from './interfaces/i-notification.repository';
import type { Notification, NotificationType } from '@prisma/client';
import { Prisma } from '@prisma/client';

@Injectable()
export class NotificationRepository implements INotificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateNotificationData): Promise<CreatedNotification> {
    const input: Prisma.NotificationUncheckedCreateInput = {
      userId: data.userId,
      type: data.type,
      title: data.title,
      body: data.body,
      ...(data.dedupeKey !== undefined && { dedupeKey: data.dedupeKey }),
      ...(data.data !== undefined && {
        data: data.data as Prisma.InputJsonValue,
      }),
      ...(data.inAppVisible !== undefined && {
        inAppVisible: data.inAppVisible,
      }),
      ...(data.expiresAt !== undefined && { expiresAt: data.expiresAt }),
    };
    if (!data.webPushDispatchExpiresAt) {
      const notification = await this.prisma.notification.create({
        data: input,
      });
      return {
        notification,
        webPushDispatchId: null,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const notification = await tx.notification.create({ data: input });
      const dispatch = await tx.webPushDispatch.create({
        data: {
          notificationId: notification.id,
          expiresAt: data.webPushDispatchExpiresAt,
        },
        select: { id: true },
      });
      return { notification, webPushDispatchId: dispatch.id };
    });
  }

  async createOnce(
    data: CreateNotificationData & { dedupeKey: string },
  ): Promise<CreatedNotification | null> {
    try {
      return await this.create(data);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return null;
      }
      throw error;
    }
  }

  async existsByDedupe(
    userId: string,
    type: NotificationType,
    dedupeKey: string,
  ): Promise<boolean> {
    const row = await this.prisma.notification.findUnique({
      where: { userId_type_dedupeKey: { userId, type, dedupeKey } },
      select: { id: true },
    });
    return row !== null;
  }

  findByUserId(userId: string, limit: number): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: {
        userId,
        OR: [{ inAppVisible: true }, { inAppVisible: null }],
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  markAsRead(id: string, userId: string): Promise<Notification> {
    return this.prisma.notification.update({
      where: { id, userId },
      data: { read: true },
    });
  }

  async markAllAsRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: {
        userId,
        read: false,
        OR: [{ inAppVisible: true }, { inAppVisible: null }],
      },
      data: { read: true },
    });
  }

  countUnread(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: {
        userId,
        read: false,
        OR: [{ inAppVisible: true }, { inAppVisible: null }],
      },
    });
  }

  async purgeExpiredHidden(before: Date, limit: number): Promise<number> {
    const rows = await this.prisma.notification.findMany({
      where: { inAppVisible: false, expiresAt: { lt: before } },
      orderBy: { expiresAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.notification.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }
}
