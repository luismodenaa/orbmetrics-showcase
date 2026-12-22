import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  Marketplace,
  PrivacyRequestStatus,
  PrivacyRequestType,
} from "@prisma/client";
import { PrivacyAuditService } from "@orbmetrics/core/privacy-audit/privacy-audit.service";
import { SchedulerExecutionService } from "@orbmetrics/core/scheduler-executions/scheduler-execution.service";
import { SyncEventService } from "@orbmetrics/core/sync-events/sync-event.service";

type Method = (...args: any[]) => unknown;

function repositoryProxy(
  methods: Record<string, Method>,
  calls: Array<{ method: string; args: unknown[] }> = [],
) {
  return new Proxy(methods, {
    get(source, property: string) {
      return (...args: unknown[]) => {
        calls.push({ method: property, args });
        if (!(property in source)) {
          throw new Error(`Método de teste não configurado: ${property}`);
        }
        return Promise.resolve(source[property](...args));
      };
    },
  });
}

function privacyRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: "privacy-1",
    type: PrivacyRequestType.DATA_EXPORT,
    status: PrivacyRequestStatus.PROCESSING,
    receiptCode: "LGPD-20260821-ABC",
    userIdHash: "hash-user",
    emailHash: "hash-email",
    requestIpHash: null,
    userAgentHash: null,
    confirmationHash: null,
    metadata: null,
    requestedAt: new Date("2026-08-21T10:00:00.000Z"),
    completedAt: null,
    failedAt: null,
    failureReason: null,
    retentionUntil: new Date("2031-08-20T10:00:00.000Z"),
    createdAt: new Date("2026-08-21T10:00:00.000Z"),
    updatedAt: new Date("2026-08-21T10:00:00.000Z"),
    ...overrides,
  };
}

describe("PrivacyAuditService", () => {
  it("registra exportação e exclusão com hashes, recibo e retenção", async () => {
    const previousSecret = process.env.PRIVACY_AUDIT_SECRET;
    process.env.PRIVACY_AUDIT_SECRET = "privacy-test-secret";
    const created: any[] = [];
    const service = new PrivacyAuditService({
      create: async (input: any) => {
        created.push(input);
        return privacyRequest({
          type: input.type,
          receiptCode: input.receiptCode,
          requestedAt: input.requestedAt,
          retentionUntil: input.retentionUntil,
        });
      },
    } as never);
    try {
      const exportReceipt = await service.recordDataExportRequest({
        userId: "user-1",
        email: " USER@EXAMPLE.COM ",
        requestIp: " 127.0.0.1 ",
        userAgent: " ",
      });
      const deletionReceipt = await service.recordAccountDeletionRequest({
        userId: "user-1",
        email: "user@example.com",
        confirmation: "EXCLUIR",
      });
      assert.match(exportReceipt.receiptCode, /^LGPD-\d{8}-[A-F0-9]{16}$/);
      assert.equal(created[0].type, PrivacyRequestType.DATA_EXPORT);
      assert.equal(created[0].emailHash, created[1].emailHash);
      assert.equal(created[0].requestIpHash?.length, 64);
      assert.equal(created[0].userAgentHash, null);
      assert.equal(created[1].confirmationHash?.length, 64);
      assert.equal(created[1].type, PrivacyRequestType.ACCOUNT_DELETION);
      assert.equal(
        created[0].retentionUntil.getTime() - created[0].requestedAt.getTime(),
        1825 * 24 * 60 * 60 * 1000,
      );
      assert.equal(deletionReceipt.id, "privacy-1");
    } finally {
      if (previousSecret === undefined) delete process.env.PRIVACY_AUDIT_SECRET;
      else process.env.PRIVACY_AUDIT_SECRET = previousSecret;
    }
  });

  it("exige segredo dedicado ou JWT para gerar hashes", async () => {
    const previousPrivacy = process.env.PRIVACY_AUDIT_SECRET;
    const previousJwt = process.env.JWT_SECRET;
    delete process.env.PRIVACY_AUDIT_SECRET;
    delete process.env.JWT_SECRET;
    const service = new PrivacyAuditService({} as never);
    try {
      await assert.rejects(
        service.recordDataExportRequest({ userId: "u", email: "e@example.com" }),
        /deve estar configurado/,
      );
    } finally {
      if (previousPrivacy !== undefined) process.env.PRIVACY_AUDIT_SECRET = previousPrivacy;
      if (previousJwt !== undefined) process.env.JWT_SECRET = previousJwt;
    }
  });

  it("conclui com retry único e valida o estado atual", async () => {
    let attempts = 0;
    const service = new PrivacyAuditService({
      markCompleted: async (_id: string, input: any) => {
        if (++attempts === 1) throw new Error("transient");
        return privacyRequest({ status: PrivacyRequestStatus.COMPLETED, completedAt: input.completedAt });
      },
      findStatus: async (id: string) =>
        id === "missing" ? null : { id, status: id === "done" ? PrivacyRequestStatus.COMPLETED : PrivacyRequestStatus.PROCESSING },
    } as never);
    const completedAt = new Date("2026-08-21T12:00:00.000Z");
    const completion = await service.markCompleted("privacy-1", { ok: true }, completedAt);
    assert.equal(attempts, 2);
    assert.equal(completion.completedAt, completedAt);
    await service.assertCanComplete("privacy-1");
    await assert.rejects(service.assertCanComplete("missing"), /não encontrada/);
    await assert.rejects(service.assertCanComplete("done"), /não pode ser concluída/);
  });

  it("registra falha truncada e nunca mascara erro do fluxo principal", async () => {
    const reasons: string[] = [];
    const valid = new PrivacyAuditService({
      markFailed: async (_id: string, input: any) => reasons.push(input.failureReason),
    } as never);
    await valid.markFailedSafe(null, new Error("ignored"));
    await valid.markFailedSafe("privacy-1", new Error("x".repeat(1200)));
    await valid.markFailedSafe("privacy-2", "plain failure");
    assert.equal(reasons[0]?.length, 1003);
    assert.equal(reasons[0]?.endsWith("..."), true);
    assert.equal(reasons[1], "plain failure");

    const broken = new PrivacyAuditService({ markFailed: async () => { throw new Error("audit down"); } } as never);
    await broken.markFailedSafe("privacy-1", new Error("business failure"));
  });

  it("purga solicitações e consentimentos em lotes com sinalização de limite", async () => {
    let requestPage = 0;
    let consentPage = 0;
    const service = new PrivacyAuditService({
      findExpiredIds: async () => ++requestPage <= 2 ? ["a", "b"] : [],
      deleteByIds: async (ids: string[]) => ids.length,
      findExpiredCookieConsentEventIds: async () => ++consentPage === 1 ? ["c"] : [],
      deleteCookieConsentEventsByIds: async (ids: string[]) => ids.length,
      deleteExpiredCookieConsentPreferences: async () => 3,
    } as never);
    assert.deepEqual(await service.purgeExpiredRequests(2, 2), {
      privacyRequestsDeleted: 4,
      privacyRequestPurgeLimitReached: true,
    });
    assert.deepEqual(await service.purgeExpiredCookieConsentData(2, 3), {
      cookieConsentPreferencesDeleted: 3,
      cookieConsentEventsDeleted: 1,
      cookieConsentPurgeLimitReached: false,
    });
  });
});

function syncInput(overrides: Record<string, unknown> = {}) {
  return {
    source: "worker",
    eventType: "sync_completed",
    status: "success",
    marketplaceAccountId: "account-1",
    userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE,
    queueName: "sync",
    jobId: "job-1",
    attempt: 1,
    phase: "orders",
    message: "concluído",
    metadata: { endpoint: "orders", durationMs: 12 },
    ...overrides,
  };
}

describe("SyncEventService", () => {
  it("delega escrita e consultas administrativas com defaults", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const repository = repositoryProxy({
      create: (input: unknown) => ({ id: "event-1", input }),
      findRecentByMarketplaceAccountId: () => [],
      findForAdmin: () => [],
      countForAdmin: () => 2,
      summarizeForAdmin: () => [{ status: "success" }],
    }, calls);
    const service = new SyncEventService(repository as never);
    assert.equal((await service.create(syncInput()) as any).id, "event-1");
    await service.findRecentByMarketplaceAccountId("account-1");
    await service.findForAdmin({});
    assert.equal(await service.countForAdmin({ status: "success" }), 2);
    assert.equal((await service.summarizeForAdmin({})).length, 1);
    assert.deepEqual(calls.find((call) => call.method === "findRecentByMarketplaceAccountId")?.args, ["account-1", 50]);
    assert.deepEqual(calls.find((call) => call.method === "findForAdmin")?.args, [{}, 1, 50]);
  });

  it("persiste eventos, cobre severidades e tolera falha de observabilidade", async () => {
    const persisted: unknown[] = [];
    const service = new SyncEventService({
      create: async (input: unknown) => persisted.push(input),
    } as never);
    await service.recordSafe(syncInput());
    await service.recordSafe(syncInput({ eventType: "rate_limit_hit", status: "requeued", metadata: { mlEndpoint: "items", duration_ms: 4, failureReason: "rate_limit" } }));
    await service.recordSafe(syncInput({ eventType: "job_failed", status: "error", message: null, metadata: [] }));
    assert.equal(persisted.length, 3);

    const broken = new SyncEventService({ create: async () => { throw "db unavailable"; } } as never);
    await broken.recordSafe(syncInput({ status: "warning", metadata: { durationMs: Number.NaN } }));
  });

  it("purga e backfillam lotes até vazio ou limite", async () => {
    let purgePage = 0;
    let backfillPage = 0;
    const service = new SyncEventService({
      findExpiredIds: async () => ++purgePage === 1 ? ["a", "b"] : ["c"],
      deleteExpiredByIds: async (ids: string[]) => ids.length,
      backfillExpiresAtBatch: async () => ++backfillPage <= 2 ? 2 : 1,
    } as never);
    assert.deepEqual(await service.purgeExpired(2, 4), { syncEventsDeleted: 3, syncPurgeLimitReached: false });
    assert.deepEqual(await service.backfillExpiration(2, 4), { syncEventsBackfilled: 5, syncBackfillLimitReached: false });

    const limited = new SyncEventService({
      findExpiredIds: async () => ["a"],
      deleteExpiredByIds: async () => 1,
      backfillExpiresAtBatch: async () => 1,
    } as never);
    assert.deepEqual(await limited.purgeExpired(1, 2), { syncEventsDeleted: 2, syncPurgeLimitReached: true });
    assert.deepEqual(await limited.backfillExpiration(1, 2), { syncEventsBackfilled: 2, syncBackfillLimitReached: true });
  });
});

describe("SchedulerExecutionService", () => {
  it("delega ciclo básico e absorve falha apenas na finalização segura", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const repository = repositoryProxy({
      start: () => ({ id: "execution-1" }),
      finishWithDuration: (_id: string, _start: Date, input: any) => {
        if (input.status === "broken") throw new Error("db down");
        return { id: "execution-1", status: input.status };
      },
      findRecent: () => [],
      summarizeLast24Hours: () => [],
    }, calls);
    const service = new SchedulerExecutionService(repository as never);
    assert.equal((await service.start({ schedulerName: "reconcile" }) as any).id, "execution-1");
    assert.equal((await service.finishWithDuration("execution-1", new Date(), { status: "success" }) as any).status, "success");
    await service.finishSafe("execution-1", new Date(), { status: "broken" });
    await service.findRecent();
    await service.summarizeLast24Hours();
    assert.deepEqual(calls.find((call) => call.method === "findRecent")?.args, [100, undefined]);
  });

  it("recupera somente execuções stale reivindicadas", async () => {
    let page = 0;
    const marked: string[] = [];
    const service = new SchedulerExecutionService({
      findStaleRunningWithoutHealthyHeartbeat: async () =>
        ++page === 1
          ? [
              { id: "a", startedAt: new Date("2026-08-20T00:00:00.000Z") },
              { id: "b", startedAt: new Date("2026-08-20T00:00:00.000Z") },
            ]
          : [],
      markStalled: async (id: string) => {
        marked.push(id);
        return id === "a";
      },
    } as never);
    assert.deepEqual(await service.recoverStaleRunning(1000, 2000, 2), {
      staleSchedulerExecutionsRecovered: 1,
    });
    assert.deepEqual(marked, ["a", "b"]);
  });

  it("purga e backfillam execuções até conclusão ou teto", async () => {
    let purgePage = 0;
    const service = new SchedulerExecutionService({
      findExpiredIds: async () => ++purgePage === 1 ? ["a", "b"] : [],
      deleteExpiredByIds: async (ids: string[]) => ids.length,
      backfillExpiresAtBatch: async () => 1,
    } as never);
    assert.deepEqual(await service.purgeExpired(2, 3), {
      schedulerExecutionsDeleted: 2,
      schedulerPurgeLimitReached: false,
    });
    assert.deepEqual(await service.backfillExpiration(2, 3), {
      schedulerExecutionsBackfilled: 1,
      schedulerBackfillLimitReached: false,
    });

    const limited = new SchedulerExecutionService({
      findExpiredIds: async () => ["x"],
      deleteExpiredByIds: async () => 1,
      backfillExpiresAtBatch: async () => 1,
    } as never);
    assert.deepEqual(await limited.purgeExpired(1, 2), {
      schedulerExecutionsDeleted: 2,
      schedulerPurgeLimitReached: true,
    });
    assert.deepEqual(await limited.backfillExpiration(1, 2), {
      schedulerExecutionsBackfilled: 2,
      schedulerBackfillLimitReached: true,
    });
  });
});
