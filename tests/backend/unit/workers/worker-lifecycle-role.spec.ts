import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { WorkerLifecycleService } from "@orbmetrics/workers/worker-lifecycle.service";

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  WORKER_READY_FILE: process.env.WORKER_READY_FILE,
  WORKER_ROLE: process.env.WORKER_ROLE,
};

afterEach(() => {
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("WorkerLifecycleService | role", () => {
  it("identifica heartbeat e metadados pelo processo", () => {
    process.env.WORKER_ROLE = "heavy";
    const service = new WorkerLifecycleService(
      {} as never,
      {} as never,
      {} as never,
    );
    const internals = service as unknown as {
      workerRole: string;
      serviceName: string;
    };

    assert.equal(internals.workerRole, "heavy");
    assert.equal(internals.serviceName, "orbmetrics-workers-heavy");
  });

  it("propaga ambiente e role no heartbeat inicial e periódico", async () => {
    process.env.NODE_ENV = "capacity-test";
    process.env.WORKER_ROLE = "realtime";
    process.env.WORKER_READY_FILE = `/tmp/orbmetrics-worker-role-${process.pid}`;
    const beats: Array<Record<string, unknown>> = [];
    const intervalCallbacks: Array<() => void> = [];
    const originalSetInterval = global.setInterval;
    global.setInterval = ((callback: () => void) => {
      intervalCallbacks.push(callback);
      return { unref: () => undefined } as unknown as NodeJS.Timeout;
    }) as typeof setInterval;
    const service = new WorkerLifecycleService(
      {
        beatSafe: async (input: Record<string, unknown>) => void beats.push(input),
        markStoppedSafe: async () => undefined,
      } as never,
      { recoverStaleRunning: async () => undefined } as never,
      { recoverStaleRunning: async () => undefined } as never,
    );

    try {
      await service.onApplicationBootstrap();
      intervalCallbacks[0]?.();
      await Promise.resolve();

      assert.equal(beats.length, 2);
      for (const beat of beats) {
        assert.equal(beat.serviceName, "orbmetrics-workers-realtime");
        assert.deepEqual(beat.metadata, {
          environment: "capacity-test",
          role: "realtime",
        });
      }
    } finally {
      global.setInterval = originalSetInterval;
      await service.beforeApplicationShutdown("test");
    }
  });
});
