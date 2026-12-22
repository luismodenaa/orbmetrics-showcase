import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  SaleNotificationService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import type { SaleNotificationJobData } from "../sync-job.types";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.SALE_NOTIFICATIONS, { concurrency: 8 })
export class SaleNotificationProcessor extends BaseSyncProcessor<SaleNotificationJobData> {
  constructor(
    private readonly saleNotificationService: SaleNotificationService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(SaleNotificationProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<SaleNotificationJobData>): Promise<void> {
    await this.saleNotificationService.notifyConfirmedSale(job.data);
  }
}
