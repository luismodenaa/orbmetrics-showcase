import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  AuditEventJobPayload,
  AuditEventService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.ADMIN_AUDIT, { concurrency: 2 })
export class AdminAuditProcessor extends BaseSyncProcessor<AuditEventJobPayload> {
  constructor(
    private readonly auditEventService: AuditEventService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(AdminAuditProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<AuditEventJobPayload>): Promise<void> {
    await this.auditEventService.record({
      ...job.data,
      occurredAt: new Date(job.data.occurredAt),
    });
  }
}
