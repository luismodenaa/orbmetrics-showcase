import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  type AdminBroadcastJobPayload,
  NotificationService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.ADMIN_BROADCAST, { concurrency: 5 })
export class AdminBroadcastProcessor extends BaseSyncProcessor<AdminBroadcastJobPayload> {
  constructor(
    private readonly notificationService: NotificationService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(AdminBroadcastProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<AdminBroadcastJobPayload>): Promise<void> {
    const { broadcastId, userId, email, subject, html, sender, replyTo } = job.data;
    this.logger.log(`admin broadcast send broadcastId=${broadcastId} user=${userId}`);
    await this.notificationService.sendEmailStrict(
      email,
      subject,
      html,
      sender,
      replyTo,
    );
  }
}
