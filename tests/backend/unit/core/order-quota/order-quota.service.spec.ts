import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OrderQuotaService } from "@orbmetrics/core/order-quota/order-quota.service";
import type { IOrderQuotaRepository } from "@orbmetrics/core/order-quota/interfaces/i-order-quota.repository";

const NOW = new Date("2026-11-11T15:00:00.000Z");

function fake(provided: Partial<Record<keyof IOrderQuotaRepository, (...args: any[]) => unknown>> = {}) {
  const overrides = { backfillFirstConnections: () => 0, ...provided };
  const calls: Array<[string, unknown[]]> = [];
  const repository = new Proxy({} as Record<string, unknown>, {
    get(_target, name: string) {
      return async (...args: unknown[]) => {
        calls.push([name, args]);
        const handler = (overrides as Record<string, (...a: unknown[]) => unknown>)[name];
        if (!handler) throw new Error(`não configurado: ${name}`);
        return handler(...args);
      };
    },
  });
  return { service: new OrderQuotaService(repository as unknown as IOrderQuotaRepository), calls };
}

describe("OrderQuotaService", () => {
  it("lê a página de cotas com a competência civil de São Paulo", async () => {
    const usage = new Map([["owner-1", { used: 3, ready: true }]]);
    const { service, calls } = fake({ findUsageByOwner: () => usage });
    const owners = ["owner-1"];
    assert.equal(await service.getUsageByOwner(owners, new Date("2026-12-01T02:59:59Z")), usage);
    assert.deepEqual(calls, [["findUsageByOwner", [owners, "2026-11"]]]);
  });
  it("só confirma backfill concluído na competência civil corrente", async () => {
    const { service, calls } = fake({
      findBackfill: (period: string) => period === "2026-11" ? { status: "COMPLETED" } : null,
    });
    assert.equal(await service.hasCompletedCurrentBackfill(new Date("2026-12-01T02:59:59Z")), true);
    assert.equal(await service.hasCompletedCurrentBackfill(new Date("2026-12-01T03:00:00Z")), false);
    assert.deepEqual(calls.map(([, args]) => args[0]), ["2026-11", "2026-12"]);
  });
  it("lê a medição do owner na competência corrente de São Paulo", async () => {
    const { service, calls } = fake({ findUsage: () => ({ used: 3, ready: true }) });
    assert.deepEqual(await service.getUsage("owner-1", NOW), { used: 3, ready: true });
    assert.deepEqual(calls[0], ["findUsage", ["owner-1", "2026-11"]]);
    await service.getUsage("owner-1", new Date("2026-12-01T02:59:00.000Z"));
    assert.deepEqual(calls[1], ["findUsage", ["owner-1", "2026-11"]]);
  });

  it("backfill: lote cheio avança o checkpoint sem concluir", async () => {
    const { service, calls } = fake({
      startBackfill: () => ({ periodKey: "2026-11", status: "RUNNING", cursorOwnerId: "o0", ownersProcessed: 0 }),
      listOwnersAfter: () => ["o1", "o2"],
      rebuildOwnerPeriod: () => undefined,
      advanceBackfill: () => undefined,
    });
    const result = await service.runMaintenance(NOW, 2);
    assert.deepEqual(result, { periodKey: "2026-11", backfillOwners: 2, backfillCompleted: false, reconciledOwners: 0 });
    assert.deepEqual(calls.map(([name]) => name), ["backfillFirstConnections", "startBackfill", "listOwnersAfter", "rebuildOwnerPeriod", "rebuildOwnerPeriod", "advanceBackfill"]);
    assert.deepEqual(calls[2][1], ["o0", 2]);
    assert.deepEqual(calls[5][1], ["2026-11", "o2", 2]);
  });

  it("backfill: lote parcial conclui e a competência passa a estar pronta", async () => {
    const { service, calls } = fake({
      startBackfill: () => ({ periodKey: "2026-11", status: "RUNNING", cursorOwnerId: null, ownersProcessed: 5 }),
      listOwnersAfter: () => ["o9"],
      rebuildOwnerPeriod: () => undefined,
      completeBackfill: () => undefined,
    });
    const result = await service.runMaintenance(NOW, 2);
    assert.equal(result.backfillCompleted, true);
    assert.equal(result.backfillOwners, 1);
    assert.deepEqual(calls[calls.length - 1], ["completeBackfill", ["2026-11", 1]]);
  });

  it("backfill: sem owners restantes conclui com zero processados", async () => {
    const { service, calls } = fake({
      startBackfill: () => ({ periodKey: "2026-11", status: "RUNNING", cursorOwnerId: "z", ownersProcessed: 9 }),
      listOwnersAfter: () => [],
      completeBackfill: () => undefined,
    });
    const result = await service.runMaintenance(NOW);
    assert.equal(result.backfillCompleted, true);
    assert.equal(result.backfillOwners, 0);
    assert.deepEqual(calls[calls.length - 1], ["completeBackfill", ["2026-11", 0]]);
  });

  it("falha no meio de um owner propaga e não avança o checkpoint (retomável)", async () => {
    const { service, calls } = fake({
      startBackfill: () => ({ periodKey: "2026-11", status: "RUNNING", cursorOwnerId: null, ownersProcessed: 0 }),
      listOwnersAfter: () => ["o1", "o2"],
      rebuildOwnerPeriod: (owner: string) => {
        if (owner === "o2") throw new Error("falha");
      },
    });
    await assert.rejects(service.runMaintenance(NOW, 2), /falha/);
    assert.equal(calls.some(([name]) => name === "advanceBackfill" || name === "completeBackfill"), false);
  });

  it("depois de pronto, reconcilia somente um lote de contadores desviados", async () => {
    const { service, calls } = fake({
      startBackfill: () => ({ periodKey: "2026-11", status: "COMPLETED", cursorOwnerId: null, ownersProcessed: 3 }),
      findDriftedOwners: () => ["o1", "o2"],
      recountOwnerPeriod: () => undefined,
    });
    const result = await service.runMaintenance(NOW, 5);
    assert.deepEqual(result, { periodKey: "2026-11", backfillOwners: 0, backfillCompleted: true, reconciledOwners: 2 });
    assert.deepEqual(calls.map(([name]) => name), ["backfillFirstConnections", "startBackfill", "findDriftedOwners", "recountOwnerPeriod", "recountOwnerPeriod"]);
    assert.deepEqual(calls[2][1], ["2026-11", 5]);
  });

  it("primeira conexão dos já conectados: lote limitado antes do backfill e contado como reconciliado", async () => {
    const { service, calls } = fake({
      backfillFirstConnections: () => 3,
      startBackfill: () => ({ periodKey: "2026-11", status: "COMPLETED", cursorOwnerId: null, ownersProcessed: 3 }),
      findDriftedOwners: () => [],
    });
    const result = await service.runMaintenance(NOW, 25);
    assert.equal(result.reconciledOwners, 3);
    assert.deepEqual(calls[0], ["backfillFirstConnections", [25]]);
  });

  it("falha ao preencher a primeira conexão propaga antes de qualquer checkpoint", async () => {
    const { service, calls } = fake({ backfillFirstConnections: () => { throw new Error("falha"); } });
    await assert.rejects(service.runMaintenance(NOW), /falha/);
    assert.deepEqual(calls.map(([name]) => name), ["backfillFirstConnections"]);
  });
});
