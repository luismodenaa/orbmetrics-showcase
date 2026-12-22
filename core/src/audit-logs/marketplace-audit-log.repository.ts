import { Injectable } from "@nestjs/common";
import { Marketplace, Prisma, PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export interface CreateMarketplaceWebhookLogInput {
  marketplace?: Marketplace | null;
  marketplaceAccountId?: string | null;
  userId?: string | null;
  providerDeliveryId?: string | null;
  topic?: string | null;
  resource?: string | null;
  externalUserId?: string | null;
  requestIp?: string | null;
  requestHeaders?: Prisma.InputJsonValue | null;
  requestBody?: Prisma.InputJsonValue | null;
  processingStatus: string;
  queueJobId?: string | null;
  processingError?: string | null;
  expiresAt: Date;
}

export interface UpdateMarketplaceWebhookLogInput {
  marketplaceAccountId?: string | null;
  userId?: string | null;
  topic?: string | null;
  resource?: string | null;
  externalUserId?: string | null;
  processingStatus?: string;
  queueJobId?: string | null;
  processingError?: string | null;
}

export interface CreateMarketplaceApiExchangeLogInput {
  marketplaceAccountId?: string | null;
  marketplace: Marketplace;
  requestName: string;
  method: string;
  url: string;
  requestHeaders?: Prisma.InputJsonValue | null;
  requestQuery?: Prisma.InputJsonValue | null;
  requestBody?: Prisma.InputJsonValue | null;
  responseStatus?: number | null;
  responseHeaders?: Prisma.InputJsonValue | null;
  responseBody?: Prisma.InputJsonValue | null;
  durationMs?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  expiresAt: Date;
}

@Injectable()
export class MarketplaceAuditLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get client(): PrismaClient {
    return this.prisma as PrismaClient;
  }

  createWebhookLog(input: CreateMarketplaceWebhookLogInput): Promise<{ id: string }> {
    return this.client.marketplaceWebhookLog.create({
      data: {
        marketplace: input.marketplace ?? null,
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        userId: input.userId ?? null,
        providerDeliveryId: input.providerDeliveryId ?? null,
        topic: input.topic ?? null,
        resource: input.resource ?? null,
        externalUserId: input.externalUserId ?? null,
        requestIp: input.requestIp ?? null,
        requestHeaders: input.requestHeaders ?? undefined,
        requestBody: input.requestBody ?? undefined,
        processingStatus: input.processingStatus,
        queueJobId: input.queueJobId ?? null,
        processingError: input.processingError ?? null,
        expiresAt: input.expiresAt,
      },
      select: { id: true },
    });
  }

  updateWebhookLog(id: string, input: UpdateMarketplaceWebhookLogInput): Promise<void> {
    return this.client.marketplaceWebhookLog
      .update({
        where: { id },
        data: {
          ...(input.marketplaceAccountId !== undefined && {
            marketplaceAccountId: input.marketplaceAccountId,
          }),
          ...(input.userId !== undefined && { userId: input.userId }),
          ...(input.topic !== undefined && { topic: input.topic }),
          ...(input.resource !== undefined && { resource: input.resource }),
          ...(input.externalUserId !== undefined && {
            externalUserId: input.externalUserId,
          }),
          ...(input.processingStatus !== undefined && {
            processingStatus: input.processingStatus,
          }),
          ...(input.queueJobId !== undefined && { queueJobId: input.queueJobId }),
          ...(input.processingError !== undefined && {
            processingError: input.processingError,
          }),
        },
      })
      .then(() => undefined);
  }

  createApiExchangeLog(input: CreateMarketplaceApiExchangeLogInput): Promise<void> {
    return this.client.marketplaceApiExchangeLog
      .create({
        data: {
          marketplaceAccountId: input.marketplaceAccountId ?? null,
          marketplace: input.marketplace,
          requestName: input.requestName,
          method: input.method,
          url: input.url,
          requestHeaders: input.requestHeaders ?? undefined,
          requestQuery: input.requestQuery ?? undefined,
          requestBody: input.requestBody ?? undefined,
          responseStatus: input.responseStatus ?? null,
          responseHeaders: input.responseHeaders ?? undefined,
          responseBody: input.responseBody ?? undefined,
          durationMs: input.durationMs ?? null,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          expiresAt: input.expiresAt,
        },
      })
      .then(() => undefined);
  }

  async findExpiredWebhookLogIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.client.marketplaceWebhookLog.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });

    return rows.map((row) => row.id);
  }

  deleteWebhookLogsByIds(ids: string[]): Promise<number> {
    return this.client.marketplaceWebhookLog
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  async findExpiredApiExchangeLogIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.client.marketplaceApiExchangeLog.findMany({
      where: { expiresAt: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take,
    });

    return rows.map((row) => row.id);
  }

  deleteApiExchangeLogsByIds(ids: string[]): Promise<number> {
    return this.client.marketplaceApiExchangeLog
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }
}
