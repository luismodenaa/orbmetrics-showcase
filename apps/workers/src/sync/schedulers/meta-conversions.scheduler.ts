import { Injectable } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import {
  META_CONVERSIONS_QUEUE,
  META_CONVERSIONS_ENABLED,
  MetaConversionsRepository,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

@Injectable()
export class MetaConversionsScheduler {
  constructor(
    private readonly repository: MetaConversionsRepository,
    @InjectQueue(META_CONVERSIONS_QUEUE)
    private readonly queue: Queue<{ dispatchId: string }>,
    private readonly runner: SchedulerExecutionRunnerService,
  ) {}

  @Cron("*/15 * * * * *", {
    name: "meta-conversions-recovery",
    waitForCompletion: true,
  })
  async recover(): Promise<void> {
    if (!META_CONVERSIONS_ENABLED()) return;
    await this.runner.runConditionally(
      { schedulerName: "scheduler.marketing.meta-conversions" },
      async () => {
        const counts = await this.queue.getJobCounts(
          "active",
          "waiting",
          "delayed",
        );
        if (
          (counts.active ?? 0) +
            (counts.waiting ?? 0) +
            (counts.delayed ?? 0) >=
          500
        )
          return { status: "skipped" as const, jobsEnqueued: 0 };
        const ids = await this.repository.recoverable();
        for (const dispatchId of ids) {
          await this.queue.add(
            "dispatch",
            { dispatchId },
            {
              jobId: `meta-${dispatchId}`,
              attempts: 10,
              backoff: { type: "exponential", delay: 60_000 },
              removeOnComplete: true,
              removeOnFail: true,
            },
          );
        }
        return { status: "completed" as const, jobsEnqueued: ids.length };
      },
      (outcome) => outcome.jobsEnqueued > 0,
    );
  }

  @Cron("0 47 * * * *", {
    name: "meta-conversions-retention",
    waitForCompletion: true,
  })
  async purge(): Promise<void> {
    await this.runner.run(
      { schedulerName: "scheduler.marketing.meta-conversions-retention" },
      async () => {
        await this.repository.purge();
        return { status: "completed", jobsEnqueued: 0 };
      },
    );
  }
}
