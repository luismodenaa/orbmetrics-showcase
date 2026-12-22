import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Job } from "bullmq";
import { SchedulerProcessor } from "@orbmetrics/workers/sync/processors/scheduler.processor";
import {
  SCHEDULER_JOB_NAMES,
  type SchedulerJobData,
} from "@orbmetrics/workers/sync/sync-job.types";

describe("SchedulerProcessor", () => {
  it("dispatches every managed Shopee Ads scheduler", async () => {
    const calls: string[] = [];
    const shopeeAdsScheduler = {
      scheduleReconcile: async () => {
        calls.push("reconcile");
        return { status: "completed" as const, jobsEnqueued: 1 };
      },
      scheduleAudit: async () => {
        calls.push("audit");
        return { status: "completed" as const, jobsEnqueued: 1 };
      },
      scheduleLiveCostRefresh: async () => {
        calls.push("live-cost");
        return { status: "completed" as const, jobsEnqueued: 1 };
      },
    };
    const processor = new SchedulerProcessor(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      shopeeAdsScheduler as never,
      {
        run: async (
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      } as never,
      { criticalSchedulerFailure: async () => undefined } as never,
      {} as never,
    );

    const schedulerNames = [
      SCHEDULER_JOB_NAMES.SHOPEE_ADS_RECONCILE,
      SCHEDULER_JOB_NAMES.SHOPEE_ADS_AUDIT,
      SCHEDULER_JOB_NAMES.SHOPEE_ADS_LIVE_COST_REFRESH,
    ];
    for (const [index, schedulerName] of schedulerNames.entries()) {
      await processor.process({
        id: `job-${index}`,
        attemptsMade: 0,
        data: { schedulerName },
      } as Job<SchedulerJobData>);
    }

    assert.deepEqual(calls, ["reconcile", "audit", "live-cost"]);
  });
});
