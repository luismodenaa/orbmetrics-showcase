import { Injectable } from "@nestjs/common";
import { AuditEvent } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuditEventRepository } from "./audit-event.repository";
import {
  AuditEventAdminFilters,
  RecordAuditEventInput,
} from "./audit-event.types";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "../observability/observability-sanitizer";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  observabilityExpiration,
} from "../observability/observability-retention";
import {
  auditEventIntegrityPayload,
  signAuditEvent,
  verifyAuditEventIntegrity,
} from "./audit-integrity";

@Injectable()
export class AuditEventService {
  constructor(private readonly repository: AuditEventRepository) {}

  record(input: RecordAuditEventInput): Promise<AuditEvent> {
    const occurredAt = input.occurredAt ?? new Date();
    const sequence = input.sequence;
    const expiresAt = observabilityExpiration(
      "AUDIT_EVENT_RETENTION_DAYS",
      OBSERVABILITY_RETENTION_DEFAULTS.auditEventsDays,
      occurredAt,
    );
    const normalized = {
      id: sanitizeObservabilityText(input.id ?? randomUUID(), 200),
      operationId: sanitizeObservabilityText(
        input.operationId ?? randomUUID(),
        200,
      ),
      sequence:
        typeof sequence === "number" &&
        Number.isInteger(sequence) &&
        sequence > 0
          ? sequence
          : 1,
      actorType: input.actor.type,
      actorUserId: input.actor.userId
        ? sanitizeObservabilityText(input.actor.userId, 200)
        : null,
      actorRole: input.actor.role
        ? sanitizeObservabilityText(input.actor.role, 100)
        : null,
      action: sanitizeObservabilityText(input.action, 160),
      targetType: sanitizeObservabilityText(input.targetType, 120),
      targetId: input.targetId
        ? sanitizeObservabilityText(input.targetId, 500)
        : null,
      outcome: input.outcome,
      reason: input.reason
        ? sanitizeObservabilityText(input.reason, 2_000)
        : null,
      requestId: input.requestId
        ? sanitizeObservabilityText(input.requestId, 200)
        : null,
      traceId: input.traceId
        ? sanitizeObservabilityText(input.traceId, 200)
        : null,
      source: sanitizeObservabilityText(input.source, 160),
      requestedChange: toSanitizedJson(input.requestedChange),
      beforeState: toSanitizedJson(input.beforeState),
      afterState: toSanitizedJson(input.afterState),
      metadata: toSanitizedJson(input.metadata),
      occurredAt,
      expiresAt,
    };
    const integrity = signAuditEvent(auditEventIntegrityPayload(normalized));

    return this.repository.create({
      ...normalized,
      ...integrity,
    });
  }

  findForAdmin(
    filters: AuditEventAdminFilters,
    page = 1,
    pageSize = 50,
  ) {
    return this.repository
      .findForAdmin(filters, page, pageSize)
      .then((events) =>
        events.map((event) => ({
          ...event,
          integrityStatus: verifyAuditEventIntegrity(event),
        })),
      );
  }

  countForAdmin(filters: AuditEventAdminFilters): Promise<number> {
    return this.repository.countForAdmin(filters);
  }

  summarizeOutcomes(filters: AuditEventAdminFilters) {
    return this.repository.summarizeOutcomes(filters);
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    auditEventsDeleted: number;
    auditPurgeLimitReached: boolean;
  }> {
    let auditEventsDeleted = 0;
    const expiresBefore = new Date();
    let batches = 0;

    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) break;
      auditEventsDeleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) break;
    }

    return {
      auditEventsDeleted,
      auditPurgeLimitReached: batches === maxBatches,
    };
  }
}
