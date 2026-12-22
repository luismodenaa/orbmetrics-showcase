import { Processor } from "@nestjs/bullmq";
import type { Job } from "bullmq";
import {
  PositioningAnalysisJobData,
  PositioningAnalysisStateService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "./base-sync.processor";

@Processor(SYNC_QUEUES.POSITIONING_ANALYSIS)
export class PositioningAnalysisProcessor extends BaseSyncProcessor<PositioningAnalysisJobData> {
  constructor(
    private readonly stateService: PositioningAnalysisStateService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(PositioningAnalysisProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<PositioningAnalysisJobData>): Promise<void> {
    const { userId, requestId } = job.data;
    const state = await this.stateService.getState(userId, requestId);
    if (!state) return;

    const message = "A análise de posicionamento está indisponível nesta edição.";
    await this.stateService.setState({
      ...state,
      status: "failed",
      progress: 100,
      message,
      error: message,
      updatedAt: new Date().toISOString(),
    });
  }
}
