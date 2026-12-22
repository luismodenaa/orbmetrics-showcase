import { Injectable } from "@nestjs/common";
import {
  Prisma,
  SalesDigestDeliveryStatus,
  type NotificationDeliveryChannel,
  type SalesDigestSlot,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CreateSalesDigestReportInput,
  ISalesDigestReportRepository,
} from "./interfaces/i-sales-digest-report.repository";

@Injectable()
export class SalesDigestReportRepository
  implements ISalesDigestReportRepository
{
  constructor(private readonly prisma: PrismaService) {}

  upsertReport(input: CreateSalesDigestReportInput) {
    return this.prisma.salesDigestReport.upsert({
      where: {
        userId_runKey: {
          userId: input.userId,
          runKey: input.runKey,
        },
      },
      create: {
        userId: input.userId,
        slot: input.slot,
        runKey: input.runKey,
        scheduledDayKey: input.scheduledDayKey,
        reportDayKey: input.reportDayKey,
        timezone: input.timezone,
        tone: input.tone,
        payload: input.payload as unknown as Prisma.InputJsonValue,
        expiresAt: input.expiresAt,
      },
      update: {},
    });
  }

  findByIdentity(
    userId: string,
    runKey: string,
  ) {
    return this.prisma.salesDigestReport.findUnique({
      where: { userId_runKey: { userId, runKey } },
    });
  }

  findByIdForUser(id: string, userId: string) {
    return this.prisma.salesDigestReport.findFirst({
      where: { id, userId, expiresAt: { gt: new Date() } },
    });
  }

  ensureDelivery(reportId: string, channel: NotificationDeliveryChannel) {
    return this.prisma.salesDigestDelivery.upsert({
      where: { reportId_channel: { reportId, channel } },
      create: { reportId, channel },
      update: {},
    });
  }

  async markDeliveryProcessing(id: string): Promise<boolean> {
    const result = await this.prisma.salesDigestDelivery.updateMany({
      where: {
        id,
        OR: [
          {
            status: {
              in: [
                SalesDigestDeliveryStatus.PENDING,
                SalesDigestDeliveryStatus.FAILED,
              ],
            },
          },
          {
            status: SalesDigestDeliveryStatus.PROCESSING,
            updatedAt: { lte: new Date(Date.now() - 60_000) },
          },
        ],
      },
      data: {
        status: SalesDigestDeliveryStatus.PROCESSING,
        attemptCount: { increment: 1 },
        lastErrorCode: null,
      },
    });
    return result.count === 1;
  }

  async markDeliverySent(id: string): Promise<void> {
    await this.prisma.salesDigestDelivery.update({
      where: { id },
      data: {
        status: SalesDigestDeliveryStatus.SENT,
        sentAt: new Date(),
        lastErrorCode: null,
      },
    });
  }

  async markDeliverySkipped(id: string, reason: string): Promise<void> {
    await this.prisma.salesDigestDelivery.update({
      where: { id },
      data: {
        status: SalesDigestDeliveryStatus.SKIPPED,
        lastErrorCode: reason.slice(0, 64),
      },
    });
  }

  async markDeliveryFailed(id: string, reason: string): Promise<void> {
    await this.prisma.salesDigestDelivery.update({
      where: { id },
      data: {
        status: SalesDigestDeliveryStatus.FAILED,
        lastErrorCode: reason.slice(0, 64),
      },
    });
  }

  async purgeExpired(before: Date, limit: number): Promise<number> {
    const rows = await this.prisma.salesDigestReport.findMany({
      where: { expiresAt: { lt: before } },
      orderBy: { expiresAt: "asc" },
      take: limit,
      select: { id: true },
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.salesDigestReport.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }
}
