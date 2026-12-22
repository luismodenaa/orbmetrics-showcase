import { Module } from "@nestjs/common";
import { WorkerHeartbeatRepository } from "./worker-heartbeat.repository";
import { WorkerHeartbeatService } from "./worker-heartbeat.service";
import { WorkerJobExecutionRepository } from "./worker-job-execution.repository";
import { WorkerJobExecutionService } from "./worker-job-execution.service";

@Module({
  providers: [
    WorkerHeartbeatRepository,
    WorkerHeartbeatService,
    WorkerJobExecutionRepository,
    WorkerJobExecutionService,
  ],
  exports: [
    WorkerHeartbeatRepository,
    WorkerHeartbeatService,
    WorkerJobExecutionRepository,
    WorkerJobExecutionService,
  ],
})
export class WorkerObservabilityModule {}
