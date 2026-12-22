import { Injectable } from "@nestjs/common";
import {
  PwaDisplayMode,
  Prisma,
  WebPushDeliveryStatus,
  WebPushDispatchStatus,
  WebPushSubscriptionStatus,
  type PwaInstallation,
  type WebPushDelivery,
  type WebPushSubscription,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  AdminWebPushUsersPage,
  WebPushInstallationInput,
  WebPushSubscriptionInput,
} from "./web-push.types";
import type {
  IWebPushRepository,
  WebPushDispatchWithNotification,
} from "./interfaces/i-web-push.repository";

const PWA_DETECTED_MODES: PwaDisplayMode[] = [
  PwaDisplayMode.STANDALONE,
  PwaDisplayMode.FULLSCREEN,
];
const PWA_RECENCY_DAYS = 30;

@Injectable()
export class WebPushRepository implements IWebPushRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertInstallation(
    userId: string,
    installationIdHash: string,
    input: WebPushInstallationInput,
  ): Promise<PwaInstallation> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.pwaInstallation.findUnique({
        where: { installationIdHash },
      });
      if (existing && existing.userId !== userId) {
        await tx.webPushSubscription.updateMany({
          where: {
            installationId: existing.id,
            status: WebPushSubscriptionStatus.ACTIVE,
          },
          data: {
            status: WebPushSubscriptionStatus.REVOKED,
            revokedAt: new Date(),
          },
        });
      }

      return tx.pwaInstallation.upsert({
        where: { installationIdHash },
        create: {
          userId,
          installationIdHash,
          displayMode: input.displayMode,
          platform: input.platform,
          pushPermission: input.pushPermission,
        },
        update: {
          userId,
          displayMode: input.displayMode,
          platform: input.platform,
          pushPermission: input.pushPermission,
          lastSeenAt: new Date(),
        },
      });
    });
  }

  async upsertSubscription(
    userId: string,
    installationIdHash: string,
    endpointHash: string,
    input: WebPushSubscriptionInput,
    vapidKeyId: string,
  ): Promise<WebPushSubscription> {
    return this.prisma.$transaction(async (tx) => {
      const installation = await tx.pwaInstallation.findFirstOrThrow({
        where: { installationIdHash, userId },
      });
      const existing = await tx.webPushSubscription.findUnique({
        where: { endpointHash },
      });

      const subscription = await tx.webPushSubscription.upsert({
        where: { endpointHash },
        create: {
          userId,
          installationId: installation.id,
          endpoint: input.endpoint,
          endpointHash,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          vapidKeyId,
          expirationTime:
            input.expirationTime == null
              ? null
              : new Date(input.expirationTime),
        },
        update: {
          userId,
          installationId: installation.id,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          vapidKeyId,
          expirationTime:
            input.expirationTime == null
              ? null
              : new Date(input.expirationTime),
          status: WebPushSubscriptionStatus.ACTIVE,
          revokedAt: null,
          lastSeenAt: new Date(),
        },
      });

      await tx.webPushSubscription.updateMany({
        where: {
          installationId: installation.id,
          status: WebPushSubscriptionStatus.ACTIVE,
          id: { not: subscription.id },
        },
        data: {
          status: WebPushSubscriptionStatus.REVOKED,
          revokedAt: new Date(),
        },
      });

      if (existing && existing.userId !== userId) {
        await tx.pwaInstallation.update({
          where: { id: installation.id },
          data: { lastSeenAt: new Date() },
        });
      }
      return subscription;
    });
  }

  async revokeInstallationSubscription(
    userId: string,
    installationIdHash: string,
  ): Promise<number> {
    const installation = await this.prisma.pwaInstallation.findFirst({
      where: { userId, installationIdHash },
      select: { id: true },
    });
    if (!installation) return 0;

    const result = await this.prisma.webPushSubscription.updateMany({
      where: {
        installationId: installation.id,
        userId,
        status: WebPushSubscriptionStatus.ACTIVE,
      },
      data: {
        status: WebPushSubscriptionStatus.REVOKED,
        revokedAt: new Date(),
      },
    });
    return result.count;
  }

  async getStatus(userId: string, installationIdHash?: string) {
    const installation = await this.prisma.pwaInstallation.findFirst({
      where: {
        userId,
        ...(installationIdHash ? { installationIdHash } : {}),
      },
      orderBy: { lastSeenAt: "desc" },
    });
    if (installationIdHash && !installation) {
      return { installation: null, activeSubscriptions: 0 };
    }
    const activeSubscriptions = await this.prisma.webPushSubscription.count({
      where: {
        userId,
        status: WebPushSubscriptionStatus.ACTIVE,
        OR: [{ expirationTime: null }, { expirationTime: { gt: new Date() } }],
        ...(installation ? { installationId: installation.id } : {}),
      },
    });
    return { installation, activeSubscriptions };
  }

  async listAdminUsers(input: {
    search?: string;
    pushEligible?: boolean;
    pwaDetected?: boolean;
    page: number;
    pageSize: number;
  }): Promise<AdminWebPushUsersPage> {
    const now = new Date();
    const detectedSince = new Date(
      now.getTime() - PWA_RECENCY_DAYS * 24 * 60 * 60 * 1000,
    );
    const where: Prisma.UserWhereInput = {
      memberOf: null,
      ...(input.search
        ? {
            OR: [
              { name: { contains: input.search, mode: "insensitive" } },
              { email: { contains: input.search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(input.pushEligible === true
        ? {
            webPushSubscriptions: {
              some: {
                status: WebPushSubscriptionStatus.ACTIVE,
                OR: [
                  { expirationTime: null },
                  { expirationTime: { gt: now } },
                ],
              },
            },
          }
        : input.pushEligible === false
          ? {
              webPushSubscriptions: {
                none: {
                  status: WebPushSubscriptionStatus.ACTIVE,
                  OR: [
                    { expirationTime: null },
                    { expirationTime: { gt: now } },
                  ],
                },
              },
            }
          : {}),
      ...(input.pwaDetected === true
        ? {
            pwaInstallations: {
              some: {
                displayMode: { in: PWA_DETECTED_MODES },
                lastSeenAt: { gte: detectedSince },
              },
            },
          }
        : input.pwaDetected === false
          ? {
              pwaInstallations: {
                none: {
                  displayMode: { in: PWA_DETECTED_MODES },
                  lastSeenAt: { gte: detectedSince },
                },
              },
            }
          : {}),
    };

    const [rows, total, detectedCount, eligibleCount] =
      await this.prisma.$transaction([
        this.prisma.user.findMany({
          where,
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
          select: {
            id: true,
            name: true,
            email: true,
            memberOf: { select: { id: true } },
            pwaInstallations: {
              where: {
                lastSeenAt: { gte: detectedSince },
              },
              orderBy: { lastSeenAt: "desc" },
              take: 20,
            },
            webPushSubscriptions: {
              where: {
                status: WebPushSubscriptionStatus.ACTIVE,
                OR: [
                  { expirationTime: null },
                  { expirationTime: { gt: now } },
                ],
              },
              select: { id: true },
            },
          },
        }),
        this.prisma.user.count({ where }),
        this.prisma.user.count({
          where: {
            memberOf: null,
            pwaInstallations: {
              some: {
                displayMode: { in: PWA_DETECTED_MODES },
                lastSeenAt: { gte: detectedSince },
              },
            },
          },
        }),
        this.prisma.user.count({
          where: {
            memberOf: null,
            webPushSubscriptions: {
              some: {
                status: WebPushSubscriptionStatus.ACTIVE,
                OR: [
                  { expirationTime: null },
                  { expirationTime: { gt: now } },
                ],
              },
            },
          },
        }),
      ]);

    return {
      users: rows.map((row) => {
        const installation = row.pwaInstallations[0] ?? null;
        const pwaDetected = row.pwaInstallations.some((candidate) =>
          PWA_DETECTED_MODES.includes(candidate.displayMode),
        );
        return {
          id: row.id,
          name: row.name,
          email: row.email,
          isMember: Boolean(row.memberOf),
          pwaDetected,
          lastDisplayMode: installation?.displayMode ?? null,
          platform: installation?.platform ?? null,
          pushPermission: installation?.pushPermission ?? null,
          pushEligible: row.webPushSubscriptions.length > 0,
          activeSubscriptions: row.webPushSubscriptions.length,
          lastSeenAt: installation?.lastSeenAt ?? null,
        };
      }),
      total,
      page: input.page,
      pageSize: input.pageSize,
      summary: {
        pwaDetected: detectedCount,
        pushEligible: eligibleCount,
      },
    };
  }

  async findExistingUserIds(userIds: string[]): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: userIds },
        memberOf: null,
      },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  countPushEligibleUsers(userIds: string[]): Promise<number> {
    return this.prisma.user.count({
      where: {
        id: { in: userIds },
        memberOf: null,
        webPushSubscriptions: {
          some: {
            status: WebPushSubscriptionStatus.ACTIVE,
            OR: [
              { expirationTime: null },
              { expirationTime: { gt: new Date() } },
            ],
          },
        },
      },
    });
  }

  async hasActiveSubscription(userId: string): Promise<boolean> {
    const count = await this.prisma.webPushSubscription.count({
      where: {
        userId,
        status: WebPushSubscriptionStatus.ACTIVE,
        OR: [
          { expirationTime: null },
          { expirationTime: { gt: new Date() } },
        ],
      },
    });
    return count > 0;
  }

  findDispatchById(id: string): Promise<WebPushDispatchWithNotification | null> {
    return this.prisma.webPushDispatch.findUnique({
      where: { id },
      include: { notification: true },
    });
  }

  async claimDispatch(id: string, staleBefore: Date): Promise<boolean> {
    const result = await this.prisma.webPushDispatch.updateMany({
      where: {
        id,
        OR: [
          {
            status: WebPushDispatchStatus.PENDING,
            nextAttemptAt: { lte: new Date() },
          },
          {
            status: WebPushDispatchStatus.PROCESSING,
            processingStartedAt: { lt: staleBefore },
          },
        ],
      },
      data: {
        status: WebPushDispatchStatus.PROCESSING,
        processingStartedAt: new Date(),
        attemptCount: { increment: 1 },
        lastErrorCode: null,
      },
    });
    return result.count === 1;
  }

  findActiveSubscriptions(userId: string): Promise<WebPushSubscription[]> {
    return this.prisma.webPushSubscription.findMany({
      where: {
        userId,
        status: WebPushSubscriptionStatus.ACTIVE,
        OR: [{ expirationTime: null }, { expirationTime: { gt: new Date() } }],
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async ensureDelivery(
    dispatchId: string,
    subscription: WebPushSubscription,
  ): Promise<WebPushDelivery> {
    return this.prisma.webPushDelivery.upsert({
      where: {
        dispatchId_subscriptionEndpointHash: {
          dispatchId,
          subscriptionEndpointHash: subscription.endpointHash,
        },
      },
      create: {
        dispatchId,
        subscriptionId: subscription.id,
        subscriptionEndpointHash: subscription.endpointHash,
      },
      update: {
        subscriptionId: subscription.id,
      },
    });
  }

  async markDeliverySent(deliveryId: string, statusCode: number): Promise<void> {
    await this.prisma.webPushDelivery.update({
      where: { id: deliveryId },
      data: {
        status: WebPushDeliveryStatus.SENT,
        providerStatusCode: statusCode,
        sentAt: new Date(),
        attemptCount: { increment: 1 },
        lastErrorCode: null,
      },
    });
  }

  async markDeliveryGone(deliveryId: string, statusCode: number): Promise<void> {
    await this.prisma.webPushDelivery.update({
      where: { id: deliveryId },
      data: {
        status: WebPushDeliveryStatus.GONE,
        providerStatusCode: statusCode,
        attemptCount: { increment: 1 },
        lastErrorCode: "subscription_gone",
      },
    });
  }

  async markDeliveryFailed(
    deliveryId: string,
    errorCode: string,
    statusCode?: number,
  ): Promise<void> {
    await this.prisma.webPushDelivery.update({
      where: { id: deliveryId },
      data: {
        status: WebPushDeliveryStatus.FAILED,
        providerStatusCode: statusCode,
        attemptCount: { increment: 1 },
        lastErrorCode: errorCode.slice(0, 64),
      },
    });
  }

  async revokeSubscription(
    subscriptionId: string,
    expired = false,
  ): Promise<void> {
    await this.prisma.webPushSubscription.update({
      where: { id: subscriptionId },
      data: {
        status: expired
          ? WebPushSubscriptionStatus.EXPIRED
          : WebPushSubscriptionStatus.REVOKED,
        revokedAt: new Date(),
      },
    });
  }

  async completeDispatch(dispatchId: string, skipped: boolean): Promise<void> {
    await this.prisma.webPushDispatch.update({
      where: { id: dispatchId },
      data: {
        status: skipped
          ? WebPushDispatchStatus.SKIPPED
          : WebPushDispatchStatus.COMPLETED,
        processingStartedAt: null,
        completedAt: new Date(),
        lastErrorCode: null,
      },
    });
  }

  async rescheduleDispatch(
    dispatchId: string,
    errorCode: string,
    nextAttemptAt: Date,
  ): Promise<void> {
    await this.prisma.webPushDispatch.update({
      where: { id: dispatchId },
      data: {
        status: WebPushDispatchStatus.PENDING,
        processingStartedAt: null,
        nextAttemptAt,
        lastErrorCode: errorCode.slice(0, 64),
      },
    });
  }

  async failDispatch(dispatchId: string, errorCode: string): Promise<void> {
    await this.prisma.webPushDispatch.update({
      where: { id: dispatchId },
      data: {
        status: WebPushDispatchStatus.FAILED,
        processingStartedAt: null,
        completedAt: new Date(),
        lastErrorCode: errorCode.slice(0, 64),
      },
    });
  }

  async findRecoverableDispatchIds(
    now: Date,
    staleBefore: Date,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.prisma.webPushDispatch.findMany({
      where: {
        expiresAt: { gt: now },
        OR: [
          {
            status: WebPushDispatchStatus.PENDING,
            nextAttemptAt: { lte: now },
          },
          {
            status: WebPushDispatchStatus.PROCESSING,
            processingStartedAt: { lt: staleBefore },
          },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async purgeExpired(before: Date, limit: number): Promise<number> {
    const rows = await this.prisma.webPushDispatch.findMany({
      where: { expiresAt: { lt: before } },
      orderBy: { expiresAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.webPushDispatch.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }

  async purgeInactiveSubscriptions(
    before: Date,
    limit: number,
  ): Promise<number> {
    const rows = await this.prisma.webPushSubscription.findMany({
      where: {
        status: {
          in: [
            WebPushSubscriptionStatus.REVOKED,
            WebPushSubscriptionStatus.EXPIRED,
          ],
        },
        revokedAt: { lt: before },
      },
      orderBy: { revokedAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.webPushSubscription.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }

  async purgeStaleInstallations(
    before: Date,
    limit: number,
  ): Promise<number> {
    const rows = await this.prisma.pwaInstallation.findMany({
      where: {
        lastSeenAt: { lt: before },
        subscriptions: { none: {} },
      },
      orderBy: { lastSeenAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.pwaInstallation.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }
}
