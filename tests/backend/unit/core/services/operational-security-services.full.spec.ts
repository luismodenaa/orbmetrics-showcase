import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuditEventService } from "@orbmetrics/core/audit-events/audit-event.service";
import { AuditEventDispatcherService } from "@orbmetrics/core/audit-events/audit-event-dispatcher.service";
import { TrustedDeviceService } from "@orbmetrics/core/auth-security/trusted-device.service";
import { WorkerHeartbeatService } from "@orbmetrics/core/worker-observability/worker-heartbeat.service";
import { OperationalSyncFailureService } from "@orbmetrics/core/operational-sync-failures/operational-sync-failure.service";

const now = new Date("2026-08-21T12:00:00.000Z");

describe("AuditEventService", () => {
  it("normaliza evento mínimo/completo e delega consultas", async () => {
    const created: any[] = [];
    const repository = {
      create: async (input: any) => { created.push(input); return input; },
      findForAdmin: async () => [], countForAdmin: async () => 2, summarizeOutcomes: async () => [{ outcome: "success" }],
    };
    const service = new AuditEventService(repository as never);
    await service.record({ actor: { type: "system" }, action: "run", targetType: "job", outcome: "success", source: "worker" } as never);
    await service.record({ id: "id", operationId: "op", sequence: -1, actor: { type: "admin", userId: "u", role: "admin" }, action: "update", targetType: "user", targetId: "t", outcome: "failure", reason: "r", requestId: "req", traceId: "trace", source: "api", requestedChange: { token: "secret" }, beforeState: {}, afterState: {}, metadata: {}, occurredAt: now } as never);
    assert.equal(created[0].sequence, 1); assert.equal(created[1].actorUserId, "u"); assert.equal(typeof created[0].integrityHash, "string");
    assert.deepEqual(await service.findForAdmin({}), []); assert.equal(await service.countForAdmin({}), 2); assert.equal((await service.summarizeOutcomes({}))[0].outcome, "success");
  });
  it("purga até lote curto, vazio ou limite", async () => {
    let reads = 0; const repository = { findExpiredIds: async () => ++reads === 1 ? ["a", "b"] : [], deleteExpiredByIds: async (ids: string[]) => ids.length };
    assert.deepEqual(await new AuditEventService(repository as never).purgeExpired(2, 3), { auditEventsDeleted: 2, auditPurgeLimitReached: false });
    reads = 0; const full = { findExpiredIds: async () => ["a"], deleteExpiredByIds: async () => 1 };
    assert.deepEqual(await new AuditEventService(full as never).purgeExpired(1, 2), { auditEventsDeleted: 2, auditPurgeLimitReached: true });
  });
});

describe("AuditEventDispatcherService", () => {
  it("enfileira identidade recebida/default e absorve rejeição/timeout", async () => {
    const calls: any[] = []; let mode = "ok";
    const queue = { add: async (...args: any[]) => { calls.push(args); if (mode === "reject") throw new Error("redis"); if (mode === "pending") return new Promise(() => undefined); return {}; } };
    const service = new AuditEventDispatcherService(queue as never);
    await service.dispatchSafe({ id: "id", operationId: "op", sequence: 2, occurredAt: now, actor: { type: "admin" }, action: "a", targetType: "t", outcome: "success", source: "api" } as never);
    await service.dispatchSafe({ actor: { type: "admin" }, action: "a", targetType: "t", outcome: "success", source: "api" } as never);
    mode = "reject"; await service.dispatchSafe({ actor: { type: "admin" }, action: "a", targetType: "t", outcome: "failure", source: "api" } as never);
    const saved = process.env.AUDIT_DISPATCH_TIMEOUT_MS; process.env.AUDIT_DISPATCH_TIMEOUT_MS = "2"; mode = "pending";
    await service.dispatchSafe({ actor: { type: "admin" }, action: "a", targetType: "t", outcome: "failure", source: "api" } as never);
    if (saved === undefined) delete process.env.AUDIT_DISPATCH_TIMEOUT_MS; else process.env.AUDIT_DISPATCH_TIMEOUT_MS = saved;
    assert.equal(calls[0][2].jobId, "id"); assert.equal(typeof calls[1][1].id, "string");
  });
});

describe("TrustedDeviceService", () => {
  it("gera hashes e avalia todos os motivos de desconfiança", async () => {
    let device: any = null; const repository = { findByTokenHash: async () => device };
    const service = new TrustedDeviceService(repository as never);
    assert.equal(service.generateToken().length, 96); assert.equal(service.hashToken("token").length, 64); assert.equal(service.hashIp("ip").length, 64);
    assert.deepEqual(await service.evaluateTrust("h", "BR", "u"), { trusted: false });
    device = { id: "d", userId: "other", revokedAt: null, expiresAt: new Date("2099-01-01"), lastCountry: "BR" }; assert.equal((await service.evaluateTrust("h", "BR", "u")).trusted, false);
    device.userId = "u"; device.revokedAt = now; assert.equal((await service.evaluateTrust("h", "BR", "u")).trusted, false);
    device.revokedAt = null; device.expiresAt = new Date("2000-01-01"); assert.equal((await service.evaluateTrust("h", "BR", "u")).trusted, false);
    device.expiresAt = new Date("2099-01-01"); assert.equal((await service.evaluateTrust("h", "US", "u")).trusted, false);
    assert.deepEqual(await service.evaluateTrust("h", undefined, "u"), { trusted: true, deviceId: "d" });
  });
  it("registra, renova e revoga dispositivo com dados opcionais", async () => {
    const calls: any[] = []; const repository = { create: async (input: any) => calls.push(["create", input]), update: async (...args: any[]) => calls.push(["update", ...args]), revokeAllByUserId: async (...args: any[]) => calls.push(["revoke", ...args]) };
    const service = new TrustedDeviceService(repository as never);
    await service.registerDevice("u", "token", "agent", "ip", { country: "BR", region: "SP", city: "São Paulo" });
    await service.registerDevice("u", "token", undefined, "", {}); await service.renewDevice("d", "", {}); await service.renewDevice("d", "ip", { country: "BR" }); await service.revokeAllByUserId("u");
    assert.equal(calls[0][1].userAgentHash.length, 64); assert.equal(calls[1][1].lastIpHash, undefined);
  });
});

describe("WorkerHeartbeatService", () => {
  function row(status: string, age: number) { return { instanceId: status, serviceName: "workers", status, serviceVersion: null, hostname: "host", processId: 1, startedAt: now, lastHeartbeatAt: new Date(Date.now() - age), stoppedAt: null, metadata: {} }; }
  it("persiste/encerra com fail-safe e classifica health", async () => {
    const calls: any[] = []; let fail = false;
    const repository = { upsert: async (input: any) => { if (fail) throw new Error("db"); calls.push(input); }, markStopped: async () => { if (fail) throw "db"; }, findRecent: async () => [row("stopped", 0), row("running", 10_000), row("running", 0)] };
    const service = new WorkerHeartbeatService(repository as never);
    const saved = process.env.APP_VERSION; process.env.APP_VERSION = " v1 "; await service.beatSafe({ instanceId: "i", serviceName: "workers", startedAt: now, metadata: { token: "secret" } });
    if (saved === undefined) delete process.env.APP_VERSION; else process.env.APP_VERSION = saved;
    fail = true; await service.beatSafe({ instanceId: "i", serviceName: "workers", startedAt: now }); await service.markStoppedSafe("i"); fail = false; await service.markStoppedSafe("i");
    assert.deepEqual((await service.listStatus(1000)).map((item) => item.status), ["stopped", "stale", "healthy"]); assert.equal(calls[0].serviceVersion, "v1");
  });
  it("purga lotes curtos ou até o limite", async () => {
    let reads = 0; const short = { findExpiredIds: async () => ++reads === 1 ? ["a"] : [], deleteExpiredByIds: async () => 1 };
    assert.deepEqual(await new WorkerHeartbeatService(short as never).purgeExpired(2, 3), { workerHeartbeatsDeleted: 1, heartbeatPurgeLimitReached: false });
    const full = { findExpiredIds: async () => ["a"], deleteExpiredByIds: async () => 1 };
    assert.deepEqual(await new WorkerHeartbeatService(full as never).purgeExpired(1, 2), { workerHeartbeatsDeleted: 2, heartbeatPurgeLimitReached: true });
  });
});

describe("OperationalSyncFailureService", () => {
  it("delega CRUD e transições com notas default/custom", async () => {
    const calls: any[] = []; const repository = new Proxy({}, { get: (_t, property: string) => (...args: any[]) => { calls.push([property, ...args]); return Promise.resolve(property === "countForAdmin" ? 1 : []); } });
    const service = new OperationalSyncFailureService(repository as never);
    await service.upsert({} as never); await service.findByIds(["a"]); await service.findForAdmin({}); await service.countForAdmin({}); await service.summarizeForAdmin({});
    await service.markRetrying(["a"]); await service.markResolved(["a"]); await service.markResolved(["a"], "u", "custom"); await service.markIgnored(["a"]); await service.markIgnored(["a"], "u", "custom"); await service.markDiscarded(["a"]); await service.markDiscarded(["a"], "u", "custom"); await service.markResolvedByResources({} as never);
    assert.equal(calls.find((call) => call[2] === "resolved")?.[3].resolutionNote, "Falha resolvida");
    assert.equal(calls.some((call) => call[3]?.resolutionNote === "custom"), true);
  });
});
