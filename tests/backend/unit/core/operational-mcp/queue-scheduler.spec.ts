import * as assert from "node:assert/strict";
import { it } from "node:test";
import { QueueSchedulerRepository } from "@orbmetrics/core/operational-mcp/repositories/queue-scheduler.repository";
import { QueueSchedulerService } from "@orbmetrics/core/operational-mcp/services/queue-scheduler.service";

const NOW = new Date("2026-11-06T12:00:00.000Z");
const FROM = new Date("2026-11-05T12:00:00.000Z");

function serviceWith(queueRows: unknown[] = [], schedulerRows: unknown[] = [], fail = false) {
  const calls: Array<{ kind: string; args: unknown }> = [];
  const repository = {
    queueExecutions: async (...args: unknown[]) => {
      calls.push({ kind: "queue", args });
      if (fail) throw new Error("SENSITIVE DATABASE MESSAGE");
      return queueRows;
    },
    schedulerExecutions: async (...args: unknown[]) => {
      calls.push({ kind: "scheduler", args });
      if (fail) throw new Error("SENSITIVE DATABASE MESSAGE");
      return schedulerRows;
    },
  };
  return { service: new QueueSchedulerService(repository as never), calls };
}

function queueRow(overrides: Record<string, unknown> = {}) {
  return {
    queueName: "marketplace.orders.recent.reconcile",
    status: "failed",
    errorType: "MlRateLimitError",
    startedAt: new Date("2026-11-06T11:00:00.000Z"),
    finishedAt: new Date("2026-11-06T11:00:01.000Z"),
    durationMs: 1000,
    workerInstanceId: "worker-safe-id",
    serviceVersion: "v1.2.3",
    errorMessage: "PII secret token=synthetic",
    errorStack: "SENSITIVE STACK",
    metadata: { payload: "SENSITIVE PAYLOAD" },
    marketplaceAccountId: "SENSITIVE ACCOUNT",
    ...overrides,
  };
}

function schedulerRow(overrides: Record<string, unknown> = {}) {
  return {
    schedulerName: "scheduler.orders.recent.reconcile",
    status: "failed",
    startedAt: new Date("2026-11-06T11:00:00.000Z"),
    finishedAt: new Date("2026-11-06T11:00:02.000Z"),
    durationMs: 2000,
    jobsEnqueued: 3,
    message: "SENSITIVE MESSAGE",
    metadata: { token: "SENSITIVE TOKEN" },
    workerInstanceId: "SENSITIVE INSTANCE",
    ...overrides,
  };
}

it("rejeita filtros extras, arrays, protótipos, getters e datas inválidas antes de consultar", async () => {
  const { service, calls } = serviceWith();
  const inputs: unknown[] = [
    { queueName: "marketplace.orders.reconcile", limit: 10 },
    [],
    Object.assign(Object.create({ inherited: true }), { queueName: "marketplace.orders.reconcile" }),
    Object.defineProperty({}, "queueName", { enumerable: true, get: () => "marketplace.orders.reconcile" }),
    { queueName: "marketplace.orders.reconcile", period: { from: "2026-11-01", to: "2026-11-02" } },
    { period: { from: "2026-10-30T00:00:00.000Z", to: "2026-11-06T12:00:00.000Z" } },
    { queueName: "token=secret" },
  ];
  for (const input of inputs) await assert.rejects(service.queueHealth(input, NOW), /Invalid operational health input/);
  await assert.rejects(service.schedulerHealth({ schedulerName: "scheduler.x", period: { from: FROM.toISOString(), to: NOW.toISOString(), extra: true } }, NOW));
  assert.equal(calls.length, 0);
});

it("usa janela half-open default de 24h, limite 51 e comandos somente leitura com timeout", async () => {
  const sql: string[] = [];
  const queryArgs: unknown[] = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { sql.push(strings.join("")); },
    workerJobExecution: { findMany: async (args: unknown) => { queryArgs.push(args); return []; } },
    schedulerExecution: { findMany: async (args: unknown) => { queryArgs.push(args); return []; } },
  };
  const prisma = { $transaction: async (callback: (value: typeof tx) => Promise<unknown>, options: unknown) => {
    assert.deepEqual(options, { maxWait: 500, timeout: 3000 });
    return callback(tx);
  } };
  const repository = new QueueSchedulerRepository(prisma as never);
  await repository.queueExecutions({ from: FROM, to: NOW }, "marketplace.orders.recent.reconcile");
  await repository.schedulerExecutions({ from: FROM, to: NOW }, "scheduler.orders.recent.reconcile");
  assert.deepEqual(sql, ["SET TRANSACTION READ ONLY", "SET LOCAL statement_timeout = '2s'", "SET TRANSACTION READ ONLY", "SET LOCAL statement_timeout = '2s'"]);
  const queueArgsValue = queryArgs[0] as { where: { startedAt: { gte: Date; lt: Date } }; take: number; select: Record<string, unknown>; orderBy: unknown };
  assert.deepEqual(queueArgsValue.where.startedAt, { gte: FROM, lt: NOW });
  assert.equal(queueArgsValue.take, 51);
  assert.equal(queueArgsValue.select.errorMessage, undefined);
  assert.equal(queueArgsValue.select.errorStack, undefined);
  assert.equal(queueArgsValue.select.metadata, undefined);
  const schedulerArgs = queryArgs[1] as {
    where: { startedAt: { gte: Date; lt: Date }; schedulerName: string };
    take: number;
    select: Record<string, unknown>;
    orderBy: unknown;
  };
  assert.deepEqual(schedulerArgs.where, { startedAt: { gte: FROM, lt: NOW }, schedulerName: "scheduler.orders.recent.reconcile" });
  assert.equal(schedulerArgs.take, 51);
  assert.deepEqual(schedulerArgs.orderBy, [{ startedAt: "desc" }, { id: "desc" }]);
  assert.equal(schedulerArgs.select.message, undefined);
  assert.equal(schedulerArgs.select.metadata, undefined);
  assert.equal(schedulerArgs.select.workerInstanceId, undefined);

  const { service, calls } = serviceWith();
  const empty = await service.queueHealth({}, NOW);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, [{ from: FROM, to: NOW }, undefined]);
  assert.deepEqual(empty.period, { from: FROM.toISOString(), to: NOW.toISOString() });
});

it("reports queue telemetry as sampled and leaves Redis state unavailable", async () => {
  const { service } = serviceWith([
    queueRow(),
    queueRow({ status: "completed", errorType: null }),
    queueRow({ queueName: "unsafe queue name", status: "failed", errorType: "Bearer token=secret" }),
    queueRow({ errorType: "TypeError" }),
  ]);
  const result = await service.queueHealth({ queueName: "marketplace.orders.recent.reconcile", period: { from: FROM.toISOString(), to: NOW.toISOString() } }, NOW);
  assert.equal(result.status, "unknown");
  assert.deepEqual(result.data.queueState, { status: "unavailable", reason: "QUEUE_STATE_NOT_COLLECTED" });
  assert.deepEqual(result.data.executionGroups, [
    { queueName: "marketplace.orders.recent.reconcile", status: "failed", errorType: "MlRateLimitError", sampledCount: 1 },
    { queueName: "marketplace.orders.recent.reconcile", status: "completed", sampledCount: 1 },
    { queueName: "unclassified", status: "failed", sampledCount: 1 },
    { queueName: "marketplace.orders.recent.reconcile", status: "failed", errorType: "TypeError", sampledCount: 1 },
  ]);
  assert.equal(result.data.coverage, "RECENT_EXECUTIONS_SAMPLE_ONLY");
  const serialized = JSON.stringify(result);
  for (const secret of ["SENSITIVE", "payload", "token=", "worker-safe-id", "v1.2.3"]) assert.equal(serialized.includes(secret), false);
});

it("returns unknown for absent queue or scheduler telemetry and sanitizes database errors", async () => {
  const empty = serviceWith();
  const queue = await empty.service.queueHealth({}, NOW);
  const scheduler = await empty.service.schedulerHealth({}, NOW);
  assert.equal(queue.status, "unknown");
  assert.deepEqual(queue.facts, []);
  assert.equal(scheduler.status, "unknown");
  assert.deepEqual(scheduler.data.schedulers, []);

  const unavailable = serviceWith([], [], true);
  const failedQueue = await unavailable.service.queueHealth({}, NOW);
  const failedScheduler = await unavailable.service.schedulerHealth({}, NOW);
  assert.equal(failedQueue.status, "unavailable");
  assert.equal(failedScheduler.status, "unavailable");
  assert.equal(JSON.stringify([failedQueue, failedScheduler]).includes("SENSITIVE DATABASE MESSAGE"), false);
  assert.equal(JSON.stringify([failedQueue, failedScheduler]).includes("Error"), false);
});

it("orders scheduler executions newest first and treats idle skipped ticks as unknown", async () => {
  const { service, calls } = serviceWith([], [
    schedulerRow({ status: "skipped", startedAt: new Date("2026-11-06T11:00:00.000Z"), jobsEnqueued: 0 }),
    schedulerRow({ status: "failed", startedAt: new Date("2026-11-06T10:00:00.000Z") }),
    schedulerRow({ schedulerName: "scheduler.idle", status: "skipped", startedAt: new Date("2026-11-06T09:00:00.000Z"), jobsEnqueued: 0 }),
  ]);
  const result = await service.schedulerHealth({}, NOW);
  assert.equal(calls.length, 1);
  assert.equal(result.status, "unknown");
  assert.deepEqual(result.data.schedulers[0], {
    schedulerName: "scheduler.orders.recent.reconcile", status: "skipped",
    startedAt: "2026-11-06T11:00:00.000Z", finishedAt: "2026-11-06T11:00:02.000Z",
    durationMs: 2000, jobsEnqueued: 0, expectedNext: "unknown", observedConsecutiveFailures: 0,
  });
  assert.equal(result.data.schedulers[1].status, "skipped");
  assert.deepEqual(result.data.schedule, { status: "unknown", reason: "SCHEDULE_NOT_COLLECTED" });
  const serialized = JSON.stringify(result);
  for (const secret of ["SENSITIVE", "metadata", "workerInstanceId"]) assert.equal(serialized.includes(secret), false);
});

it("calculates consecutive scheduler failures only over a complete sampled window", async () => {
  const rows = [
    schedulerRow({ startedAt: new Date("2026-11-06T11:00:00.000Z") }),
    schedulerRow({ startedAt: new Date("2026-11-06T10:00:00.000Z") }),
    schedulerRow({ status: "completed", startedAt: new Date("2026-11-06T09:00:00.000Z") }),
  ];
  const complete = await serviceWith([], rows).service.schedulerHealth({ schedulerName: "scheduler.orders.recent.reconcile" }, NOW);
  assert.equal(complete.data.schedulers[0].observedConsecutiveFailures, 2);
  const truncatedRows = [...rows, ...Array.from({ length: 50 }, (_, index) => schedulerRow({ startedAt: new Date(NOW.getTime() - (index + 4) * 1000) }))];
  const truncated = await serviceWith([], truncatedRows).service.schedulerHealth({}, NOW);
  assert.equal("truncated" in truncated && truncated.truncated, true);
  assert.equal("observedConsecutiveFailures" in truncated.data.schedulers[0], false);
});

it("caps output to 50 and marks samples truncated when the 51st row exists", async () => {
  const queueRows = Array.from({ length: 51 }, (_, index) => queueRow({
    queueName: `marketplace.queue${index}.reconcile`, status: "failed", errorType: "Error",
  }));
  const schedulerRows = Array.from({ length: 51 }, (_, index) => schedulerRow({
    schedulerName: `scheduler.task${index}`, status: "completed",
  }));
  const { service } = serviceWith(queueRows, schedulerRows);
  const queue = await service.queueHealth({}, NOW);
  const scheduler = await service.schedulerHealth({}, NOW);
  assert.equal("truncated" in queue && queue.truncated, true);
  assert.equal(queue.data.executionGroups.length, 50);
  assert.equal(queue.data.sampledExecutions, 50);
  assert.equal("truncated" in scheduler && scheduler.truncated, true);
  assert.equal(scheduler.data.schedulers.length, 50);
  assert.equal(scheduler.data.sampledExecutions, 50);
});
