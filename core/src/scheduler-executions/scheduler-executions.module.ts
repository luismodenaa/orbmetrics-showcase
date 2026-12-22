import { Module } from "@nestjs/common";
import { SchedulerExecutionRepository } from "./scheduler-execution.repository";
import { SchedulerExecutionService } from "./scheduler-execution.service";
import { SchedulerExecutionRunnerService } from "./scheduler-execution-runner.service";

@Module({
  providers: [
    SchedulerExecutionRepository,
    SchedulerExecutionService,
    SchedulerExecutionRunnerService,
  ],
  exports: [
    SchedulerExecutionRepository,
    SchedulerExecutionService,
    SchedulerExecutionRunnerService,
  ],
})
export class SchedulerExecutionsModule {}
