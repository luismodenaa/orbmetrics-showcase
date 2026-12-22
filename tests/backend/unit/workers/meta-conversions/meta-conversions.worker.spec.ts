import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { META_CONVERSIONS_QUEUE } from "@orbmetrics/core";
import { MetaConversionsScheduler } from "@orbmetrics/workers/sync/schedulers/meta-conversions.scheduler";
import { MetaConversionsProcessor } from "@orbmetrics/workers/sync/processors/meta-conversions.processor";
import { processorTypesForWorkerRole, schedulerTypesForWorkerRole } from "@orbmetrics/workers/sync/worker-role.config";

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });
describe("Meta workers", () => {
  it("entrega por ID e pertence exclusivamente ao realtime", async () => {
    const ids: string[] = [];
    const processor = new MetaConversionsProcessor({ dispatch: async (id: string) => { ids.push(id); } } as never, {} as never);
    await processor.process({ data: { dispatchId: "reg_u1" } } as never);
    assert.deepEqual(ids, ["reg_u1"]);
    assert.equal(META_CONVERSIONS_QUEUE, "marketing.meta-conversions.dispatch");
    assert.ok(processorTypesForWorkerRole("realtime").includes(MetaConversionsProcessor));
    assert.ok(!processorTypesForWorkerRole("heavy").includes(MetaConversionsProcessor));
    assert.ok(schedulerTypesForWorkerRole("realtime").includes(MetaConversionsScheduler));
    assert.ok(!schedulerTypesForWorkerRole("heavy").includes(MetaConversionsScheduler));
  });
  it("recupera lotes, aplica backpressure e purga sequencialmente", async () => {
    process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ID = "1142458787308695";
    let counts: Record<string, number> = {}; let purged = false; const jobs: unknown[][] = [];
    const scheduler = new MetaConversionsScheduler({ recoverable: async () => ["reg_u1"], purge: async () => { purged = true; } } as never, {
      getJobCounts: async () => counts, add: async (...args: unknown[]) => { jobs.push(args); },
    } as never, { run: async (_meta: unknown, task: () => Promise<unknown>) => task(), runConditionally: async (_meta: unknown, task: () => Promise<{ jobsEnqueued: number }>, persist: (result: { jobsEnqueued: number }) => boolean) => { const result = await task(); assert.equal(persist(result), result.jobsEnqueued > 0); } } as never);
    await scheduler.recover(); assert.equal(jobs.length, 1);
    assert.deepEqual(jobs[0].slice(0, 2), ["dispatch", { dispatchId: "reg_u1" }]);
    counts = { active: 500 }; await scheduler.recover(); assert.equal(jobs.length, 1);
    counts = { active: 0, waiting: 0, delayed: 0 }; await scheduler.recover(); assert.equal(jobs.length, 2);
    process.env.META_CONVERSIONS_ENABLED = "false"; await scheduler.recover(); assert.equal(jobs.length, 2);
    await scheduler.purge(); assert.equal(purged, true);
  });
});
