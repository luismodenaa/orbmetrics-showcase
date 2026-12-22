import { Injectable, Logger } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import { addDays } from "date-fns";
import {
  CreateMarketplaceApiExchangeLogInput,
  CreateMarketplaceWebhookLogInput,
  MarketplaceAuditLogRepository,
  UpdateMarketplaceWebhookLogInput,
} from "./marketplace-audit-log.repository";

const WEBHOOK_RETENTION_DAYS = 30;
const API_SUCCESS_RETENTION_DAYS = 7;
const API_ERROR_RETENTION_DAYS = 30;
const MAX_JSON_CHARS = 20_000;
const MAX_ERROR_CHARS = 1_000;
const REDACTED_VALUE = "[REDACTED]";

const REDACTED_KEYS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "access_token",
  "refresh_token",
  "accesstoken",
  "refreshtoken",
  "client_secret",
  "clientsecret",
  "password",
  "token",
  "code",
  "shipping_address",
  "receiver_phone",
  "receiver_name",
  "receiver_address",
  "sender_address",
  "address_line",
  "street_name",
  "street_number",
  "zip_code",
  "latitude",
  "longitude",
  "phone",
]);

interface RecordWebhookLogInput extends Omit<
  CreateMarketplaceWebhookLogInput,
  "requestHeaders" | "requestBody" | "expiresAt"
> {
  requestHeaders?: unknown;
  requestBody?: unknown;
}

interface RecordApiExchangeLogInput extends Omit<
  CreateMarketplaceApiExchangeLogInput,
  | "requestHeaders"
  | "requestQuery"
  | "requestBody"
  | "responseHeaders"
  | "responseBody"
  | "expiresAt"
> {
  requestHeaders?: unknown;
  requestQuery?: unknown;
  requestBody?: unknown;
  responseHeaders?: unknown;
  responseBody?: unknown;
}

@Injectable()
export class MarketplaceAuditLogService {
  private readonly logger = new Logger(MarketplaceAuditLogService.name);

  constructor(private readonly repository: MarketplaceAuditLogRepository) {}

  async recordWebhookReceivedSafe(
    input: RecordWebhookLogInput,
  ): Promise<string | null> {
    try {
      const log = await this.repository.createWebhookLog({
        marketplace: input.marketplace ?? null,
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        userId: input.userId ?? null,
        providerDeliveryId: input.providerDeliveryId ?? null,
        topic: input.topic ?? null,
        resource: input.resource ?? null,
        externalUserId: input.externalUserId ?? null,
        requestIp: input.requestIp ?? null,
        requestHeaders: this.toPersistableJson(input.requestHeaders),
        requestBody: this.toPersistableJson(input.requestBody),
        processingStatus: input.processingStatus,
        queueJobId: input.queueJobId ?? null,
        processingError: this.truncateError(input.processingError),
        expiresAt: addDays(new Date(), WEBHOOK_RETENTION_DAYS),
      });
      return log.id;
    } catch (error) {
      this.logger.warn(
        `Falha ao persistir MarketplaceWebhookLog status=${input.processingStatus}: ${String(error)}`,
      );
      return null;
    }
  }

  async updateWebhookStatusSafe(
    logId: string | null | undefined,
    input: UpdateMarketplaceWebhookLogInput,
  ): Promise<void> {
    if (!logId) {
      return;
    }

    try {
      await this.repository.updateWebhookLog(logId, {
        marketplaceAccountId: input.marketplaceAccountId,
        userId: input.userId,
        topic: input.topic,
        resource: input.resource,
        externalUserId: input.externalUserId,
        processingStatus: input.processingStatus,
        queueJobId: input.queueJobId,
        processingError: this.truncateError(input.processingError),
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao atualizar MarketplaceWebhookLog id=${logId}: ${String(error)}`,
      );
    }
  }

  async recordApiExchangeSafe(input: RecordApiExchangeLogInput): Promise<void> {
    try {
      await this.repository.createApiExchangeLog({
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        marketplace: input.marketplace,
        requestName: input.requestName,
        method: input.method,
        url: input.url,
        requestHeaders: this.toPersistableJson(input.requestHeaders),
        requestQuery: this.toPersistableJson(input.requestQuery),
        requestBody: this.toPersistableJson(input.requestBody),
        responseStatus: input.responseStatus ?? null,
        responseHeaders: this.toPersistableJson(input.responseHeaders),
        responseBody: this.toPersistableJson(input.responseBody),
        durationMs: input.durationMs ?? null,
        errorCode: input.errorCode ?? null,
        errorMessage: this.truncateError(input.errorMessage),
        expiresAt: this.buildApiExpiration(input.responseStatus ?? null),
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao persistir MarketplaceApiExchangeLog request=${input.requestName}: ${String(error)}`,
      );
    }
  }

  async purgeExpiredLogs(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    webhookLogsDeleted: number;
    apiExchangeLogsDeleted: number;
    marketplaceAuditPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let webhookLogsDeleted = 0;
    let apiExchangeLogsDeleted = 0;

    let webhookBatches = 0;
    while (webhookBatches < maxBatches) {
      const ids = await this.repository.findExpiredWebhookLogIds(
        expiresBefore,
        batchSize,
      );
      if (ids.length === 0) {
        break;
      }

      webhookLogsDeleted += await this.repository.deleteWebhookLogsByIds(ids);
      webhookBatches += 1;
      if (ids.length < batchSize) {
        break;
      }
    }

    let apiExchangeBatches = 0;
    while (apiExchangeBatches < maxBatches) {
      const ids = await this.repository.findExpiredApiExchangeLogIds(
        expiresBefore,
        batchSize,
      );
      if (ids.length === 0) {
        break;
      }

      apiExchangeLogsDeleted +=
        await this.repository.deleteApiExchangeLogsByIds(ids);
      apiExchangeBatches += 1;
      if (ids.length < batchSize) {
        break;
      }
    }

    return {
      webhookLogsDeleted,
      apiExchangeLogsDeleted,
      marketplaceAuditPurgeLimitReached:
        webhookBatches === maxBatches || apiExchangeBatches === maxBatches,
    };
  }

  private buildApiExpiration(responseStatus: number | null): Date {
    const retentionDays =
      responseStatus !== null && responseStatus >= 200 && responseStatus < 400
        ? API_SUCCESS_RETENTION_DAYS
        : API_ERROR_RETENTION_DAYS;

    return addDays(new Date(), retentionDays);
  }

  private truncateError(
    value: string | null | undefined,
  ): string | null | undefined {
    if (typeof value !== "string") {
      return value ?? undefined;
    }

    return value.length > MAX_ERROR_CHARS
      ? `${value.slice(0, MAX_ERROR_CHARS)}...`
      : value;
  }

  private toPersistableJson(value: unknown): Prisma.InputJsonValue | undefined {
    const normalized = this.normalizeValue(value, new WeakSet<object>());
    if (normalized === undefined) {
      return undefined;
    }

    const redacted = this.redactSensitiveValues(normalized);
    const serialized = JSON.stringify(redacted);

    if (serialized.length <= MAX_JSON_CHARS) {
      return redacted;
    }

    return {
      truncated: true,
      originalLength: serialized.length,
      preview: serialized.slice(0, MAX_JSON_CHARS),
    } satisfies Prisma.InputJsonObject;
  }

  private normalizeValue(
    value: unknown,
    seen: WeakSet<object>,
  ): Prisma.InputJsonValue | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return value as Prisma.InputJsonValue;
    }

    if (typeof value === "bigint") {
      return value.toString();
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    if (value instanceof URL) {
      return value.toString();
    }

    if (value instanceof URLSearchParams) {
      return this.normalizeValue(Object.fromEntries(value.entries()), seen);
    }

    if (value instanceof Error) {
      return {
        name: value.name,
        message: value.message,
        stack: value.stack ?? null,
      } satisfies Prisma.InputJsonObject;
    }

    if (Buffer.isBuffer(value)) {
      return `<Buffer ${value.length} bytes>`;
    }

    if (Array.isArray(value)) {
      return value.map((entry) => this.normalizeValue(entry, seen) ?? null);
    }

    if (typeof value === "object") {
      if (seen.has(value)) {
        return "[Circular]";
      }
      seen.add(value);

      const withJson = value as { toJSON?: () => unknown };
      if (typeof withJson.toJSON === "function") {
        try {
          return this.normalizeValue(withJson.toJSON(), seen);
        } catch {
          return "[Unserializable]";
        }
      }

      const entries = Object.entries(value as Record<string, unknown>);
      const result: Record<string, Prisma.InputJsonValue> = {};
      for (const [key, entry] of entries) {
        result[key] = this.normalizeValue(entry, seen) ?? null;
      }
      return result as Prisma.InputJsonObject;
    }

    return String(value);
  }

  private redactSensitiveValues(
    value: Prisma.InputJsonValue,
  ): Prisma.InputJsonValue {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return value;
    }

    if (Array.isArray(value)) {
      return value.map((entry) => this.redactSensitiveValues(entry));
    }

    const result: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        result[key] = REDACTED_VALUE;
        continue;
      }

      result[key] = this.redactSensitiveValues(entry as Prisma.InputJsonValue);
    }
    return result as Prisma.InputJsonObject;
  }
}
