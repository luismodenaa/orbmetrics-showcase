import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import { Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import { SYNC_QUEUES } from "../sync/sync-queue-names";
import {
  AuditEventJobPayload,
  RecordAuditEventInput,
} from "./audit-event.types";

const AUDIT_EVENT_JOB_NAME = "audit.event.persist";

@Injectable()
export class AuditEventDispatcherService {
  private readonly logger = new Logger(AuditEventDispatcherService.name);

  constructor(
    @InjectQueue(SYNC_QUEUES.ADMIN_AUDIT)
    private readonly queue: Queue<AuditEventJobPayload>,
  ) {}

  async dispatchSafe(input: RecordAuditEventInput): Promise<void> {
    const payload: AuditEventJobPayload = {
      ...input,
      id: input.id ?? randomUUID(),
      operationId: input.operationId ?? randomUUID(),
      sequence: input.sequence ?? 1,
      occurredAt: (input.occurredAt ?? new Date()).toISOString(),
    };
    const timeoutMs = readPositiveIntegerEnv("AUDIT_DISPATCH_TIMEOUT_MS", 250);

    try {
      await withTimeout(
        this.queue.add(AUDIT_EVENT_JOB_NAME, payload, {
          jobId: payload.id,
          attempts: 10,
          backoff: { type: "exponential", delay: 1_000 },
          removeOnComplete: 1_000,
          removeOnFail: 10_000,
        }),
        timeoutMs,
      );
    } catch (error) {
      this.logger.error(
        `Falha ao enfileirar AuditEvent action=${input.action} outcome=${input.outcome}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timeout após ${timeoutMs}ms`)),
      timeoutMs,
    );
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
