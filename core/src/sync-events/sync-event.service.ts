import { Injectable, Logger } from "@nestjs/common";
import { SyncEvent } from "@prisma/client";
import {
  CreateSyncEventInput,
  SyncEventAdminFilters,
  SyncEventRepository,
} from "./sync-event.repository";
import { emitPosthogLog } from "../observability/posthog-otel-logs";
import { POSTHOG_API_EVENTS } from "../observability/posthog-events";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  readPositiveIntegerEnv,
} from "../observability/observability-retention";

@Injectable()
export class SyncEventService {
  private readonly logger = new Logger(SyncEventService.name);

  constructor(private readonly repository: SyncEventRepository) {}

  create(input: CreateSyncEventInput): Promise<SyncEvent> {
    return this.repository.create(input);
  }

  async recordSafe(input: CreateSyncEventInput): Promise<void> {
    emitSyncEventLog(input);

    try {
      await this.repository.create(input);
    } catch (error) {
      emitPosthogLog({
        loggerName: "orbmetrics.sync",
        eventName: POSTHOG_API_EVENTS.syncEventPersistFailed,
        severity: "warn",
        body: "Falha ao persistir evento de sync",
        attributes: {
          event: POSTHOG_API_EVENTS.syncEventPersistFailed,
          source: input.source,
          eventType: input.eventType,
          marketplaceAccountId: input.marketplaceAccountId,
          marketplace: input.marketplace,
          queue: input.queueName,
          jobId: input.jobId,
          attempt: input.attempt,
          phase: input.phase,
          status: input.status,
          error_type: error instanceof Error ? error.name : typeof error,
        },
        exception: error,
      });
      this.logger.warn(
        `Falha ao persistir SyncEvent source=${input.source} eventType=${input.eventType} account=${input.marketplaceAccountId ?? "n/a"}: ${String(error)}`,
      );
    }
  }

  findRecentByMarketplaceAccountId(
    marketplaceAccountId: string,
    take = 50,
  ): Promise<SyncEvent[]> {
    return this.repository.findRecentByMarketplaceAccountId(
      marketplaceAccountId,
      take,
    );
  }

  findForAdmin(filters: SyncEventAdminFilters, page = 1, pageSize = 50) {
    return this.repository.findForAdmin(filters, page, pageSize);
  }

  countForAdmin(filters: SyncEventAdminFilters): Promise<number> {
    return this.repository.countForAdmin(filters);
  }

  summarizeForAdmin(filters: SyncEventAdminFilters) {
    return this.repository.summarizeForAdmin(filters);
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    syncEventsDeleted: number;
    syncPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let syncEventsDeleted = 0;
    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) break;
      syncEventsDeleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) break;
    }
    return {
      syncEventsDeleted,
      syncPurgeLimitReached: batches === maxBatches,
    };
  }

  async backfillExpiration(
    batchSize = 2_000,
    maxBatches = 5,
  ): Promise<{
    syncEventsBackfilled: number;
    syncBackfillLimitReached: boolean;
  }> {
    const retentionDays = readPositiveIntegerEnv(
      "SYNC_EVENT_RETENTION_DAYS",
      OBSERVABILITY_RETENTION_DEFAULTS.syncEventsDays,
    );
    let syncEventsBackfilled = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const updated = await this.repository.backfillExpiresAtBatch(
        retentionDays,
        batchSize,
      );
      syncEventsBackfilled += updated;
      batches += 1;
      if (updated < batchSize) {
        return { syncEventsBackfilled, syncBackfillLimitReached: false };
      }
    }

    return { syncEventsBackfilled, syncBackfillLimitReached: true };
  }
}

function emitSyncEventLog(input: CreateSyncEventInput): void {
  const metadata = isRecord(input.metadata) ? input.metadata : {};
  const baseAttributes = {
    source: input.source,
    eventType: input.eventType,
    status: input.status,
    marketplaceAccountId: input.marketplaceAccountId,
    ownerId: input.userId,
    marketplace: input.marketplace,
    queue: input.queueName,
    jobId: input.jobId,
    attempt: input.attempt,
    phase: input.phase,
    endpoint: pickMetadataString(metadata, ["endpoint", "mlEndpoint"]),
    duration_ms: pickMetadataNumber(metadata, ["durationMs", "duration_ms"]),
    error_type: pickMetadataString(metadata, [
      "errorType",
      "error_type",
      "failureType",
      "failureReason",
    ]),
    metadata,
  };

  emitPosthogLog({
    loggerName: "orbmetrics.sync",
    eventName: POSTHOG_API_EVENTS.syncEvent,
    severity: severityForSyncStatus(input.status),
    body: input.message ?? input.eventType,
    attributes: {
      event: POSTHOG_API_EVENTS.syncEvent,
      ...baseAttributes,
    },
  });

  if (input.eventType === "rate_limit_hit") {
    emitPosthogLog({
      loggerName: "orbmetrics.sync",
      eventName: POSTHOG_API_EVENTS.mlRateLimitHit,
      severity: "warn",
      body: input.message ?? "ML rate limit hit",
      attributes: {
        event: POSTHOG_API_EVENTS.mlRateLimitHit,
        ...baseAttributes,
      },
    });
  }

  if (input.eventType === "job_failed") {
    emitPosthogLog({
      loggerName: "orbmetrics.sync",
      eventName: POSTHOG_API_EVENTS.workerJobFailed,
      severity: "error",
      body: input.message ?? "Worker job failed",
      attributes: {
        event: POSTHOG_API_EVENTS.workerJobFailed,
        ...baseAttributes,
      },
    });
  }
}

function severityForSyncStatus(status: string): "info" | "warn" | "error" {
  const normalized = status.toLowerCase();
  if (normalized.includes("fail") || normalized.includes("error")) return "error";
  if (
    normalized.includes("retry") ||
    normalized.includes("requeue") ||
    normalized.includes("warn")
  ) {
    return "warn";
  }
  return "info";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickMetadataString(
  metadata: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return null;
}

function pickMetadataNumber(
  metadata: Record<string, unknown>,
  keys: string[],
): number | null {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}
