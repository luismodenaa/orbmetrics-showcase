import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { SYNC_QUEUES, WebPushRepository } from "@orbmetrics/core";
import type {
  SchedulerRunResult,
  WebPushDispatchJobData,
} from "../sync-job.types";

@Injectable()
export class WebPushRecoveryScheduler {
  constructor(
    private readonly repository: WebPushRepository,
    @InjectQueue(SYNC_QUEUES.WEB_PUSH_DISPATCH)
    private readonly queue: Queue<WebPushDispatchJobData>,
  ) {}

  async scheduleRecovery(): Promise<SchedulerRunResult> {
    const counts = await this.queue.getJobCounts(
      "active",
      "waiting",
      "delayed",
      "prioritized",
    );
    const pending =
      (counts.active ?? 0) +
      (counts.waiting ?? 0) +
      (counts.delayed ?? 0) +
      (counts.prioritized ?? 0);
    if (pending >= 1_000) {
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message: `backpressure pending=${pending}`,
        metadata: { pending },
      };
    }

    const now = new Date();
    const staleBefore = new Date(now.getTime() - 10 * 60_000);
    const dispatchIds = await this.repository.findRecoverableDispatchIds(
      now,
      staleBefore,
      200,
    );
    const recoverySlot = Math.floor(now.getTime() / 60_000);

    for (const dispatchId of dispatchIds) {
      await this.queue.add(
        "recover",
        { dispatchId },
        { jobId: `web-push-recovery-${dispatchId}-${recoverySlot}` },
      );
    }

    return {
      status: "completed",
      jobsEnqueued: dispatchIds.length,
      message: `dispatches=${dispatchIds.length}`,
      metadata: { dispatches: dispatchIds.length },
    };
  }
}
