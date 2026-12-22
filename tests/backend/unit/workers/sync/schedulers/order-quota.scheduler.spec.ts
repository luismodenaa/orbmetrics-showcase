import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OrderQuotaScheduler } from "@orbmetrics/workers/sync/schedulers/order-quota.scheduler";

function setup(maintenance: () => Promise<unknown>) {
  const executions: Array<{ meta: unknown; outcome: any; hadWork: boolean; persistCheckpoint: boolean }> = [];
  const runner = {
    runConditionally: async (meta: unknown, work: () => Promise<any>, hadWork: (outcome: any) => boolean, persistCheckpoint: boolean) => {
      const outcome = await work();
      executions.push({ meta, outcome, hadWork: hadWork(outcome), persistCheckpoint });
      return outcome;
    },
  };
  const service = { runMaintenance: async () => maintenance() };
  return { scheduler: new OrderQuotaScheduler(service as never, runner as never), executions };
}

describe("OrderQuotaScheduler", () => {
  it("aguarda o encerramento dos workers antigos antes de iniciar o backfill", async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "orb-order-quota-"));
    const ready = join(directory, "ready");
    const original = process.env.ORDER_QUOTA_WORKER_CUTOVER_FILE;
    t.after(() => {
      if (original === undefined) delete process.env.ORDER_QUOTA_WORKER_CUTOVER_FILE;
      else process.env.ORDER_QUOTA_WORKER_CUTOVER_FILE = original;
      rmSync(directory, { recursive: true });
    });
    process.env.ORDER_QUOTA_WORKER_CUTOVER_FILE = ready;
    const { scheduler, executions } = setup(async () => ({ backfillOwners: 1, reconciledOwners: 0 }));
    await scheduler.maintain();
    assert.equal(executions.length, 0);
    writeFileSync(ready, "");
    await scheduler.maintain();
    assert.equal(executions.length, 1);
  });
  it("executa um passo limitado da manutenção e registra trabalho feito", async () => {
    const result = { periodKey: "2026-11", backfillOwners: 2, backfillCompleted: false, reconciledOwners: 1 };
    const { scheduler, executions } = setup(async () => result);
    await scheduler.maintain();
    assert.equal(executions.length, 1);
    assert.deepEqual(executions[0].meta, { schedulerName: "scheduler.order-quota.maintenance" });
    assert.equal(executions[0].outcome.status, "completed");
    assert.equal(executions[0].outcome.jobsEnqueued, 0);
    assert.equal(executions[0].outcome.message, "changes=3");
    assert.deepEqual(executions[0].outcome.metadata, result);
    assert.equal(executions[0].hadWork, true);
  });

  it("ciclo ocioso não conta como trabalho e persiste checkpoint a cada cinco observações", async () => {
    const { scheduler, executions } = setup(async () => ({ periodKey: "2026-11", backfillOwners: 0, backfillCompleted: true, reconciledOwners: 0 }));
    for (let tick = 0; tick < 5; tick += 1) await scheduler.maintain();
    assert.deepEqual(executions.map((execution) => execution.hadWork), [false, false, false, false, false]);
    assert.deepEqual(executions.map((execution) => execution.persistCheckpoint), [false, false, false, false, true]);
  });

  it("falha da manutenção é contida e não derruba o scheduler", async () => {
    const { scheduler, executions } = setup(async () => {
      throw new Error("banco indisponível");
    });
    await scheduler.maintain();
    assert.equal(executions.length, 0);
    const failure = setup(async () => {
      throw "texto";
    });
    await failure.scheduler.maintain();
    assert.equal(failure.executions.length, 0);
  });
});
