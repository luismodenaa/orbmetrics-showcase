import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  SalesDigestService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import type { SalesDigestJobData } from "../sync-job.types";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.SALES_DIGEST, { concurrency: 4 })
export class SalesDigestProcessor extends BaseSyncProcessor<SalesDigestJobData> {
  constructor(
    private readonly salesDigestService: SalesDigestService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(SalesDigestProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<SalesDigestJobData>): Promise<void> {
    const { userId, slot, runKey } = job.data;
    this.logger.log(`sales digest job user=${userId} slot=${slot}`);
    await this.salesDigestService.processDigestJob(userId, slot, runKey);
  }
}
