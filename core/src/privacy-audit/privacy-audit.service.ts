import { Injectable, Logger } from "@nestjs/common";
import { Prisma, PrivacyRequest, PrivacyRequestStatus, PrivacyRequestType } from "@prisma/client";
import { addDays } from "date-fns";
import { createHmac, randomBytes } from "node:crypto";
import { PrivacyAuditRepository } from "./privacy-audit.repository";

const PRIVACY_AUDIT_RETENTION_DAYS = 365 * 5;
const MAX_FAILURE_REASON_CHARS = 1_000;

export interface AccountDeletionAuditInput {
  userId: string;
  email: string;
  requestIp?: string | null;
  userAgent?: string | null;
  confirmation: string;
  metadata?: Prisma.InputJsonValue;
}

export interface DataExportAuditInput {
  userId: string;
  email: string;
  requestIp?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export interface PrivacyRequestReceipt {
  id: string;
  receiptCode: string;
  requestedAt: Date;
  retentionUntil: Date;
}

export interface PrivacyRequestCompletion {
  receiptCode: string;
  requestedAt: Date;
  completedAt: Date;
  retentionUntil: Date;
}

@Injectable()
export class PrivacyAuditService {
  private readonly logger = new Logger(PrivacyAuditService.name);

  constructor(private readonly repository: PrivacyAuditRepository) {}

  async recordAccountDeletionRequest(
    input: AccountDeletionAuditInput,
  ): Promise<PrivacyRequestReceipt> {
    return this.recordRequest({
      type: PrivacyRequestType.ACCOUNT_DELETION,
      userId: input.userId,
      email: input.email,
      requestIp: input.requestIp,
      userAgent: input.userAgent,
      confirmation: input.confirmation,
      metadata: input.metadata,
    });
  }

  async recordDataExportRequest(
    input: DataExportAuditInput,
  ): Promise<PrivacyRequestReceipt> {
    return this.recordRequest({
      type: PrivacyRequestType.DATA_EXPORT,
      userId: input.userId,
      email: input.email,
      requestIp: input.requestIp,
      userAgent: input.userAgent,
      confirmation: null,
      metadata: input.metadata,
    });
  }

  private async recordRequest(input: {
    type: PrivacyRequestType;
    userId: string;
    email: string;
    requestIp?: string | null;
    userAgent?: string | null;
    confirmation: string | null;
    metadata?: Prisma.InputJsonValue;
  }): Promise<PrivacyRequestReceipt> {
    const requestedAt = new Date();
    const request = await this.repository.create({
      type: input.type,
      status: PrivacyRequestStatus.PROCESSING,
      receiptCode: this.generateReceiptCode(),
      userIdHash: this.hmac(input.userId),
      emailHash: this.hmac(input.email.trim().toLowerCase()),
      requestIpHash: this.hmacNullable(input.requestIp),
      userAgentHash: this.hmacNullable(input.userAgent),
      confirmationHash: input.confirmation ? this.hmac(input.confirmation) : null,
      metadata: input.metadata,
      requestedAt,
      retentionUntil: addDays(requestedAt, PRIVACY_AUDIT_RETENTION_DAYS),
    });

    return this.toReceipt(request);
  }

  async markCompleted(
    requestId: string,
    metadata?: Prisma.InputJsonValue,
    completedAt = new Date(),
  ): Promise<PrivacyRequestCompletion> {
    const request = await this.withSingleRetry(() =>
      this.repository.markCompleted(requestId, {
        completedAt,
        metadata,
      }),
    );

    return {
      receiptCode: request.receiptCode,
      requestedAt: request.requestedAt,
      completedAt: request.completedAt ?? completedAt,
      retentionUntil: request.retentionUntil,
    };
  }

  async assertCanComplete(requestId: string): Promise<void> {
    const request = await this.repository.findStatus(requestId);
    if (!request) {
      throw new Error(`Solicitação LGPD ${requestId} não encontrada`);
    }

    if (request.status !== PrivacyRequestStatus.PROCESSING) {
      throw new Error(
        `Solicitação LGPD ${requestId} não pode ser concluída no status ${request.status}`,
      );
    }
  }

  async markFailedSafe(
    requestId: string | null | undefined,
    error: unknown,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    if (!requestId) return;

    try {
      await this.repository.markFailed(requestId, {
        failedAt: new Date(),
        failureReason: this.truncateFailureReason(error),
        metadata,
      });
    } catch (auditError) {
      this.logger.warn(
        `Falha ao registrar erro da solicitação LGPD id=${requestId}: ${String(auditError)}`,
      );
    }
  }

  async purgeExpiredRequests(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    privacyRequestsDeleted: number;
    privacyRequestPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let privacyRequestsDeleted = 0;

    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) {
        break;
      }

      privacyRequestsDeleted += await this.repository.deleteByIds(ids);
      batches += 1;
      if (ids.length < batchSize) {
        break;
      }
    }

    return {
      privacyRequestsDeleted,
      privacyRequestPurgeLimitReached: batches === maxBatches,
    };
  }

  async purgeExpiredCookieConsentData(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    cookieConsentPreferencesDeleted: number;
    cookieConsentEventsDeleted: number;
    cookieConsentPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let cookieConsentEventsDeleted = 0;

    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredCookieConsentEventIds(
        expiresBefore,
        batchSize,
      );
      if (ids.length === 0) {
        break;
      }

      cookieConsentEventsDeleted +=
        await this.repository.deleteCookieConsentEventsByIds(ids);
      batches += 1;
      if (ids.length < batchSize) {
        break;
      }
    }

    const cookieConsentPreferencesDeleted =
      await this.repository.deleteExpiredCookieConsentPreferences(expiresBefore);

    return {
      cookieConsentPreferencesDeleted,
      cookieConsentEventsDeleted,
      cookieConsentPurgeLimitReached: batches === maxBatches,
    };
  }

  private toReceipt(request: PrivacyRequest): PrivacyRequestReceipt {
    return {
      id: request.id,
      receiptCode: request.receiptCode,
      requestedAt: request.requestedAt,
      retentionUntil: request.retentionUntil,
    };
  }

  private generateReceiptCode(): string {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return `LGPD-${date}-${randomBytes(8).toString("hex").toUpperCase()}`;
  }

  private hmacNullable(value: string | null | undefined): string | null {
    const normalized = value?.trim();
    return normalized ? this.hmac(normalized) : null;
  }

  private hmac(value: string): string {
    const secret =
      process.env.PRIVACY_AUDIT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
    if (!secret) {
      throw new Error("PRIVACY_AUDIT_SECRET ou JWT_SECRET deve estar configurado");
    }

    return createHmac("sha256", secret).update(value).digest("hex");
  }

  private truncateFailureReason(error: unknown): string {
    const value = error instanceof Error ? error.message : String(error);
    return value.length > MAX_FAILURE_REASON_CHARS
      ? `${value.slice(0, MAX_FAILURE_REASON_CHARS)}...`
      : value;
  }

  private async withSingleRetry<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      return operation();
    }
  }
}
