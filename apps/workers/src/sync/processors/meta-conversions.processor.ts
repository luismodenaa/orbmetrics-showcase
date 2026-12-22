import { Processor } from "@nestjs/bullmq";
import type { Job } from "bullmq";
import {
  META_CONVERSIONS_QUEUE,
  MetaConversionsService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(META_CONVERSIONS_QUEUE, { concurrency: 2 })
export class MetaConversionsProcessor extends BaseSyncProcessor<{
  dispatchId: string;
}> {
  constructor(
    private readonly service: MetaConversionsService,
    executions: WorkerJobExecutionService,
  ) {
    super(MetaConversionsProcessor.name, executions);
  }
  process(job: Job<{ dispatchId: string }>): Promise<void> {
    return this.service.dispatch(job.data.dispatchId);
  }
}
