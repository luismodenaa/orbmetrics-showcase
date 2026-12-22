import { Injectable } from "@nestjs/common";
import {
  InAppAnnouncementAudience,
  InAppAnnouncementStatus,
  type Prisma,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { IInAppAnnouncementRepository } from "./interfaces/i-in-app-announcement.repository";
import type {
  InAppAnnouncementContentInput,
  InAppAnnouncementInteraction,
  InAppAnnouncementView,
} from "./in-app-announcement.types";

const ADMIN_INCLUDE = {
  _count: { select: { recipients: true } },
  recipients: { select: { userId: true } },
} as const;

@Injectable()
export class InAppAnnouncementRepository
  implements IInAppAnnouncementRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async listForAdmin(): Promise<InAppAnnouncementView[]> {
    const [rows, displayed, dismissed, clicked] = await Promise.all([
      this.prisma.inAppAnnouncement.findMany({
        include: ADMIN_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.inAppAnnouncementReceipt.groupBy({
        by: ["announcementId"],
        where: { firstDisplayedAt: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.inAppAnnouncementReceipt.groupBy({
        by: ["announcementId"],
        where: { dismissedAt: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.inAppAnnouncementReceipt.groupBy({
        by: ["announcementId"],
        where: {
          OR: [
            { primaryButtonClickedAt: { not: null } },
            { secondaryButtonClickedAt: { not: null } },
          ],
        },
        _count: { _all: true },
      }),
    ]);
    const displayedMap = this.countMap(displayed);
    const dismissedMap = this.countMap(dismissed);
    const clickedMap = this.countMap(clicked);
    return rows.map((row) =>
      this.toAdminView(row, {
        displayed: displayedMap.get(row.id) ?? 0,
        dismissed: dismissedMap.get(row.id) ?? 0,
        clicked: clickedMap.get(row.id) ?? 0,
      }),
    );
  }

  findById(id: string) {
    return this.prisma.inAppAnnouncement.findUnique({ where: { id } });
  }

  create(adminId: string, input: InAppAnnouncementContentInput) {
    return this.prisma.$transaction((tx) =>
      tx.inAppAnnouncement.create({
        data: {
          createdByAdminId: adminId,
          ...this.contentData(input),
          recipients:
            input.audience === InAppAnnouncementAudience.SELECTED
              ? {
                  createMany: {
                    data: (input.userIds ?? []).map((userId) => ({ userId })),
                  },
                }
              : undefined,
        },
      }),
    );
  }

  update(id: string, input: InAppAnnouncementContentInput) {
    return this.prisma.$transaction(async (tx) => {
      await tx.inAppAnnouncementRecipient.deleteMany({
        where: { announcementId: id },
      });
      return tx.inAppAnnouncement.update({
        where: { id },
        data: {
          ...this.contentData(input),
          recipients:
            input.audience === InAppAnnouncementAudience.SELECTED
              ? {
                  createMany: {
                    data: (input.userIds ?? []).map((userId) => ({ userId })),
                  },
                }
              : undefined,
        },
      });
    });
  }

  updateStatus(
    id: string,
    status: InAppAnnouncementStatus,
    publishedAt?: Date,
  ) {
    return this.prisma.inAppAnnouncement.update({
      where: { id },
      data: { status, ...(publishedAt ? { publishedAt } : {}) },
    });
  }

  findNextForUser(userId: string, now: Date) {
    return this.prisma.inAppAnnouncement.findFirst({
      where: {
        ...this.publishedWindowWhere(now),
        OR: [
          { audience: InAppAnnouncementAudience.ALL },
          { recipients: { some: { userId } } },
        ],
        receipts: { none: { userId, firstDisplayedAt: { not: null } } },
      },
      orderBy: [{ publishedAt: "asc" }, { createdAt: "asc" }],
    });
  }

  async isEligibleForUser(
    id: string,
    userId: string,
    now: Date,
  ): Promise<boolean> {
    const count = await this.prisma.inAppAnnouncement.count({
      where: {
        id,
        ...this.publishedWindowWhere(now),
        OR: [
          { audience: InAppAnnouncementAudience.ALL },
          { recipients: { some: { userId } } },
        ],
      },
    });
    return count === 1;
  }

  async recordInteraction(
    id: string,
    userId: string,
    interaction: InAppAnnouncementInteraction,
    at: Date,
  ): Promise<void> {
    const field =
      interaction === "displayed"
        ? { firstDisplayedAt: at }
        : interaction === "dismissed"
          ? { dismissedAt: at }
          : interaction === "primary_clicked"
            ? { primaryButtonClickedAt: at }
            : { secondaryButtonClickedAt: at };
    await this.prisma.inAppAnnouncementReceipt.upsert({
      where: { announcementId_userId: { announcementId: id, userId } },
      create: { announcementId: id, userId, ...field },
      update: field,
    });
  }

  async findExistingUserIds(userIds: string[]): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private contentData(
    input: InAppAnnouncementContentInput,
  ): Pick<
    Prisma.InAppAnnouncementUncheckedCreateInput,
    | "audience"
    | "eyebrow"
    | "title"
    | "bodyHtml"
    | "imageUrl"
    | "primaryButtonLabel"
    | "primaryButtonUrl"
    | "secondaryButtonLabel"
    | "secondaryButtonUrl"
    | "startsAt"
    | "endsAt"
  > {
    return {
      audience: input.audience,
      eyebrow: input.eyebrow ?? null,
      title: input.title,
      bodyHtml: input.bodyHtml,
      imageUrl: input.imageUrl ?? null,
      primaryButtonLabel: input.primaryButtonLabel ?? null,
      primaryButtonUrl: input.primaryButtonUrl ?? null,
      secondaryButtonLabel: input.secondaryButtonLabel ?? null,
      secondaryButtonUrl: input.secondaryButtonUrl ?? null,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
    };
  }

  private publishedWindowWhere(now: Date): Prisma.InAppAnnouncementWhereInput {
    return {
      status: InAppAnnouncementStatus.PUBLISHED,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    };
  }

  private toAdminView(
    row: Prisma.InAppAnnouncementGetPayload<{ include: typeof ADMIN_INCLUDE }>,
    metrics: { displayed: number; dismissed: number; clicked: number },
  ): InAppAnnouncementView {
    return {
      id: row.id,
      status: row.status,
      audience: row.audience,
      eyebrow: row.eyebrow,
      title: row.title,
      bodyHtml: row.bodyHtml,
      imageUrl: row.imageUrl,
      primaryButtonLabel: row.primaryButtonLabel,
      primaryButtonUrl: row.primaryButtonUrl,
      secondaryButtonLabel: row.secondaryButtonLabel,
      secondaryButtonUrl: row.secondaryButtonUrl,
      publishedAt: row.publishedAt,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      recipientCount: row._count.recipients,
      recipientUserIds: row.recipients.map((recipient) => recipient.userId),
      displayedCount: metrics.displayed,
      dismissedCount: metrics.dismissed,
      clickCount: metrics.clicked,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private countMap(
    rows: Array<{ announcementId: string; _count: { _all: number } }>,
  ): Map<string, number> {
    return new Map(rows.map((row) => [row.announcementId, row._count._all]));
  }
}
