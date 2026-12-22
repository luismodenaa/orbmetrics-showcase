import * as assert from "node:assert/strict";
import { test } from "node:test";
import { WorkerHeartbeatRepository } from "@orbmetrics/core/worker-observability/worker-heartbeat.repository";

test("worker heartbeat repository preserva defaults e mapeia ids expirados", async () => {
  const calls: Record<string, unknown>[] = [];
  const repository = new WorkerHeartbeatRepository({
    workerHeartbeat: {
      upsert: async (input: Record<string, unknown>) => {
        calls.push(input);
        return { instanceId: "worker-1" };
      },
      updateMany: async (input: Record<string, unknown>) => {
        calls.push(input);
        return { count: 1 };
      },
      findMany: async (input: Record<string, unknown>) => {
        calls.push(input);
        if (input.select) return [{ instanceId: "expired-1" }, { instanceId: "expired-2" }];
        return [{ instanceId: "worker-1" }];
      },
      deleteMany: async (input: Record<string, unknown>) => {
        calls.push(input);
        return { count: 2 };
      },
    },
  } as never);
  const now = new Date("2026-08-21T12:00:00Z");

  await repository.upsert({
    instanceId: "worker-1",
    serviceName: "worker",
    status: "running",
    hostname: "host",
    processId: 12,
    startedAt: now,
    lastHeartbeatAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
  });
  assert.equal((await repository.markStopped("worker-1", now)), 1);
  assert.deepEqual(await repository.findRecent(), [{ instanceId: "worker-1" }]);
  assert.deepEqual(await repository.findExpiredIds(now, 10), ["expired-1", "expired-2"]);
  assert.equal(await repository.deleteExpiredByIds(["expired-1", "expired-2"]), 2);

  assert.deepEqual(calls[0].create, {
    instanceId: "worker-1",
    serviceName: "worker",
    status: "running",
    hostname: "host",
    processId: 12,
    startedAt: now,
    lastHeartbeatAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
  });
  assert.deepEqual(calls[calls.length - 1], {
    where: { instanceId: { in: ["expired-1", "expired-2"] } },
  });
});
