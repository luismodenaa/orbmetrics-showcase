import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WorkerJobExecutionService } from "@orbmetrics/core/worker-observability/worker-job-execution.service";

function createService(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const repository = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ method, args });
      const value = overrides[method];
      if (value instanceof Error) throw value;
      if (typeof value === "function") return (value as (...values: unknown[]) => unknown)(...args);
      if (value !== undefined) return value;
      if (method.startsWith("find")) return [];
      if (method.startsWith("delete")) return 0;
      return undefined;
    },
  });
  return { calls, service: new WorkerJobExecutionService(repository as never) };
}

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    name: "marketplace.sync",
    queueName: "sync",
    processedOn: Date.now() - 1_000,
    attemptsStarted: 2,
    attemptsMade: 1,
    data: {
      marketplaceAccountId: "account-1",
      marketplace: "MERCADO_LIVRE",
      phase: " core ",
      traceId: "trace-secret-safe",
      schedulerName: "scheduler",
      requestId: "request-1",
      ignoredSecret: "must-not-persist",
    },
    ...overrides,
  } as never;
}

describe("WorkerJobExecutionService", () => {
  it("registra início com contexto sanitizado e metadata allowlist", async () => {
    const { calls, service } = createService();
    await service.recordStartedSafe(job(), "worker");
    const context = calls.find((call) => call.method === "start")!.args[0] as any;
    assert.equal(context.jobId, "job-1");
    assert.equal(context.attempt, 2);
    assert.equal(context.marketplace, "MERCADO_LIVRE");
    assert.equal(context.phase, " core ");
    assert.equal(context.metadata.schedulerName, "scheduler");
    assert.equal(context.metadata.ignoredSecret, undefined);
    assert.equal(context.startedAt instanceof Date, true);
    assert.equal(context.expiresAt > context.startedAt, true);
  });

  it("tolera falha ao iniciar e normaliza payload inválido", async () => {
    const { calls, service } = createService({ start: new Error("db unavailable") });
    await service.recordStartedSafe(job({
      data: ["invalid"], processedOn: null, attemptsStarted: 0, attemptsMade: 0,
    }), "worker");
    const context = calls[0].args[0] as any;
    assert.equal(context.attempt, 1);
    assert.equal(context.marketplaceAccountId, null);
    assert.equal(context.marketplace, null);
    assert.equal(context.phase, null);
  });

  it("finaliza sucesso, falha e stalled preservando o erro original", async () => {
    const { calls, service } = createService();
    await service.recordFinishedSafe(job(), "worker", "completed");
    const failure = new TypeError("accessToken=secret\nprovider failed");
    await service.recordFinishedSafe(job(), "worker", "failed", failure);
    await service.markStalledSafe(job(), "worker");
    const finishes = calls.filter((call) => call.method === "finish").map((call) => call.args[0] as any);
    assert.deepEqual(finishes.map((entry) => entry.status), ["completed", "failed", "stalled"]);
    assert.equal(finishes[1].errorType, "TypeError");
    assert.equal(finishes[1].errorMessage.includes("secret"), false);
    assert.equal(finishes[2].errorType, "BullMqStalledJob");

    const failedRepo = createService({ finish: new Error("db") });
    await failedRepo.service.recordFinishedSafe(job(), "worker", "failed", new Error("original"));
    await failedRepo.service.markStalledSafe(job(), "worker");
  });

  it("delega consultas administrativas", async () => {
    const { calls, service } = createService({
      findForAdmin: [{ id: "job-1" }], countForAdmin: 1, summarizeStatuses: { completed: 1 },
    });
    assert.deepEqual(await service.findForAdmin({ queueName: "sync" }, 2, 25), [{ id: "job-1" }]);
    assert.equal(await service.countForAdmin({}), 1);
    assert.deepEqual(await service.summarizeStatuses({}), { completed: 1 });
    assert.deepEqual(calls.map((call) => call.method), ["findForAdmin", "countForAdmin", "summarizeStatuses"]);
  });

  it("recupera execuções stale em páginas e conta somente claims aceitos", async () => {
    let page = 0;
    let claim = 0;
    const { service } = createService({
      findStaleRunning: () => ++page === 1 ? [
        { id: "run-1", startedAt: new Date(Date.now() - 10_000) },
        { id: "run-2", startedAt: new Date(Date.now() + 10_000) },
      ] : [],
      markStalled: () => ++claim === 1,
    });
    assert.deepEqual(await service.recoverStaleRunning(1_000, 2), {
      staleJobExecutionsRecovered: 1,
    });

    const short = createService({
      findStaleRunning: [{ id: "run-3", startedAt: new Date() }],
      markStalled: true,
    });
    assert.deepEqual(await short.service.recoverStaleRunning(1_000, 5), {
      staleJobExecutionsRecovered: 1,
    });
  });

  it("purga por lote e informa quando atinge o teto", async () => {
    let page = 0;
    const { service } = createService({
      findExpiredIds: () => ++page <= 2 ? ["a", "b"] : [],
      deleteExpiredByIds: 2,
    });
    assert.deepEqual(await service.purgeExpired(2, 2), {
      jobExecutionsDeleted: 4,
      jobPurgeLimitReached: true,
    });
    assert.deepEqual(await createService().service.purgeExpired(), {
      jobExecutionsDeleted: 0,
      jobPurgeLimitReached: false,
    });
  });

  it("prioriza eventos terminais quando o buffer está saturado", async () => {
    const { service } = createService();
    const subject = service as any;
    subject.maxConcurrentWrites = 1;
    subject.maxPendingWrites = 1;
    subject.activeWrites = 1;
    let normalResolved = false;
    subject.pendingWrites.push({
      priority: "normal",
      operation: async () => undefined,
      resolve: () => { normalResolved = true; },
    });
    let terminalRan = false;
    const terminal = subject.enqueueWrite("failed", "terminal", async () => { terminalRan = true; });
    assert.equal(normalResolved, true);
    subject.activeWrites = 0;
    await subject.executeWrite(async () => undefined);
    await terminal;
    assert.equal(terminalRan, true);

    subject.activeWrites = 1;
    subject.pendingWrites.push({ priority: "terminal", operation: async () => undefined, resolve: () => undefined });
    await subject.enqueueWrite("stalled", "terminal", async () => assert.fail("must be dropped"));
    await subject.enqueueWrite("started", "normal", async () => assert.fail("must be dropped"));
    subject.pendingWrites.length = 0;
    subject.activeWrites = 0;
    for (let index = subject.droppedWrites; index < 100; index += 1) subject.reportDroppedWrite("started");
    assert.equal(subject.droppedWrites, 100);
  });

  it("usa mode e strategy como fallback de fase e rejeita marketplace desconhecido", async () => {
    const { calls, service } = createService();
    await service.recordStartedSafe(job({ data: { marketplace: "UNKNOWN", mode: "mode-1" } }), "worker");
    await service.recordStartedSafe(job({ data: { strategy: "strategy-1" } }), "worker");
    const contexts = calls.filter((call) => call.method === "start").map((call) => call.args[0] as any);
    assert.deepEqual(contexts.map((entry) => entry.phase), ["mode-1", "strategy-1"]);
    assert.equal(contexts[0].marketplace, null);
  });
});
