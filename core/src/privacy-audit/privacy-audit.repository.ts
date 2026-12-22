import { Injectable } from "@nestjs/common";
import {
  Prisma,
  PrismaClient,
  PrivacyRequest,
  PrivacyRequestStatus,
  PrivacyRequestType,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export interface CreatePrivacyRequestInput {
  type: PrivacyRequestType;
  status: PrivacyRequestStatus;
  receiptCode: string;
  userIdHash?: string | null;
  emailHash?: string | null;
  requestIpHash?: string | null;
  userAgentHash?: string | null;
  confirmationHash?: string | null;
  metadata?: Prisma.InputJsonValue;
  requestedAt: Date;
  retentionUntil: Date;
}

export interface CompletePrivacyRequestInput {
  completedAt: Date;
  metadata?: Prisma.InputJsonValue;
}

export interface FailPrivacyRequestInput {
  failedAt: Date;
  failureReason: string;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class PrivacyAuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get client(): PrismaClient {
    return this.prisma as PrismaClient;
  }

  create(input: CreatePrivacyRequestInput): Promise<PrivacyRequest> {
    return this.client.privacyRequest.create({
      data: {
        type: input.type,
        status: input.status,
        receiptCode: input.receiptCode,
        userIdHash: input.userIdHash ?? null,
        emailHash: input.emailHash ?? null,
        requestIpHash: input.requestIpHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        confirmationHash: input.confirmationHash ?? null,
        metadata: input.metadata ?? undefined,
        requestedAt: input.requestedAt,
        retentionUntil: input.retentionUntil,
      },
    });
  }

  findStatus(
    id: string,
  ): Promise<Pick<PrivacyRequest, "id" | "status"> | null> {
    return this.client.privacyRequest.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
  }

  async markCompleted(
    id: string,
    input: CompletePrivacyRequestInput,
  ): Promise<PrivacyRequest> {
    const result = await this.client.privacyRequest.updateMany({
      where: { id, status: PrivacyRequestStatus.PROCESSING },
      data: {
        status: PrivacyRequestStatus.COMPLETED,
        completedAt: input.completedAt,
        failedAt: null,
        failureReason: null,
        ...(input.metadata !== undefined && { metadata: input.metadata }),
      },
    });

    const request = await this.client.privacyRequest.findUniqueOrThrow({
      where: { id },
    });

    if (
      result.count === 0 &&
      request.status !== PrivacyRequestStatus.COMPLETED
    ) {
      throw new Error(
        `Solicitação LGPD ${id} não pode ser concluída no status ${request.status}`,
      );
    }

    return request;
  }

  async markFailed(
    id: string,
    input: FailPrivacyRequestInput,
  ): Promise<PrivacyRequest> {
    await this.client.privacyRequest.updateMany({
      where: { id, status: PrivacyRequestStatus.PROCESSING },
      data: {
        status: PrivacyRequestStatus.FAILED,
        failedAt: input.failedAt,
        failureReason: input.failureReason,
        ...(input.metadata !== undefined && { metadata: input.metadata }),
      },
    });

    return this.client.privacyRequest.findUniqueOrThrow({ where: { id } });
  }

  async findExpiredIds(expiresBefore: Date, take: number): Promise<string[]> {
    const rows = await this.client.privacyRequest.findMany({
      where: { retentionUntil: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { retentionUntil: "asc" },
      take,
    });

    return rows.map((row) => row.id);
  }

  deleteByIds(ids: string[]): Promise<number> {
    return this.client.privacyRequest
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  async findExpiredCookieConsentEventIds(
    expiresBefore: Date,
    take: number,
  ): Promise<string[]> {
    const rows = await this.client.cookieConsentEvent.findMany({
      where: { retentionUntil: { lt: expiresBefore } },
      select: { id: true },
      orderBy: { retentionUntil: "asc" },
      take,
    });

    return rows.map((row) => row.id);
  }

  deleteCookieConsentEventsByIds(ids: string[]): Promise<number> {
    return this.client.cookieConsentEvent
      .deleteMany({ where: { id: { in: ids } } })
      .then((result) => result.count);
  }

  deleteExpiredCookieConsentPreferences(expiresBefore: Date): Promise<number> {
    return this.client.cookieConsentPreference
      .deleteMany({ where: { expiresAt: { lt: expiresBefore } } })
      .then((result) => result.count);
  }
}
