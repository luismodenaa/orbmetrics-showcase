import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InAppAnnouncementAudience, InAppAnnouncementStatus, Marketplace } from "@prisma/client";
import { OperationalSyncFailureRepository } from "@orbmetrics/core/operational-sync-failures/operational-sync-failure.repository";
import { MarketplaceAuditLogRepository } from "@orbmetrics/core/audit-logs/marketplace-audit-log.repository";
import { PostPurchaseRepository } from "@orbmetrics/core/post-purchase/post-purchase.repository";
import { WorkerJobExecutionRepository } from "@orbmetrics/core/worker-observability/worker-job-execution.repository";
import { SyncEventRepository } from "@orbmetrics/core/sync-events/sync-event.repository";
import { AuditEventRepository } from "@orbmetrics/core/audit-events/audit-event.repository";
import { InAppAnnouncementRepository } from "@orbmetrics/core/in-app-announcements/in-app-announcement.repository";

const now = new Date("2026-08-21T12:00:00.000Z");
const fullFilters = {
  marketplaceAccountId: "account", userId: "user", marketplace: Marketplace.MERCADO_LIVRE,
  queueName: "queue", source: "worker", phase: "sync", status: "failed",
  classification: "provider", resourceType: "order", isSystemic: false,
  eventType: "finished", jobId: "job", from: new Date("2026-08-01"), to: now,
};

function genericModel(rows: any[] = [{ id: "row-1" }]) {
  const calls: any[] = [];
  return { calls, model: {
    create: async (args: any) => { calls.push(["create", args]); return args.data; },
    upsert: async (args: any) => { calls.push(["upsert", args]); return args.create; },
    update: async (args: any) => { calls.push(["update", args]); return args.data; },
    updateMany: async (args: any) => { calls.push(["updateMany", args]); return { count: 1 }; },
    findUnique: async (args: any) => { calls.push(["findUnique", args]); return rows[0] ?? null; },
    findMany: async (args: any) => { calls.push(["findMany", args]); return rows; },
    count: async (args: any) => { calls.push(["count", args]); return rows.length; },
    groupBy: async (args: any) => { calls.push(["groupBy", args]); return rows; },
    deleteMany: async (args: any) => { calls.push(["deleteMany", args]); return { count: rows.length }; },
  } };
}

describe("OperationalSyncFailureRepository", () => {
  const base = { dedupeKey: "d", source: "worker", queueName: "q", resourceType: "order", resourceId: "o", classification: "provider" };

  it("cria com defaults e com todos os campos terminais", async () => {
    const store = genericModel([]);
    const repository = new OperationalSyncFailureRepository({ operationalSyncFailure: store.model } as never);
    await repository.upsert(base as never);
    await repository.upsert({ ...base, ...fullFilters, retryable: true, jobId: "j", lastErrorCode: "E", lastErrorMessage: "x", retryPayload: {}, metadata: {}, resolutionNote: "ok", resolvedByUserId: "admin", status: "resolved" } as never);
    const defaults = store.calls[1][1].data;
    assert.equal(defaults.retryable, false);
    assert.equal(defaults.marketplaceAccountId, null);
    assert.equal(store.calls[3][1].data.resolvedAt instanceof Date, true);
  });

  it("atualiza preservando existentes e sobrescrevendo campos recebidos", async () => {
    const existing = { marketplaceAccountId: "old", userId: "old", marketplace: Marketplace.SHOPEE, phase: "old", retryable: false, isSystemic: false, jobId: "old", lastErrorCode: "old", lastErrorMessage: "old", retryPayload: {}, metadata: {}, resolutionNote: "old", resolvedByUserId: "old" };
    const store = genericModel([existing]);
    const repository = new OperationalSyncFailureRepository({ operationalSyncFailure: store.model } as never);
    await repository.upsert(base as never);
    await repository.upsert({ ...base, ...fullFilters, retryable: true, isSystemic: true, retryPayload: { a: 1 }, metadata: { b: 2 }, resolutionNote: "new", resolvedByUserId: "admin", status: "ignored" } as never);
    assert.equal(store.calls[1][1].data.marketplaceAccountId, "old");
    assert.equal(store.calls[3][1].data.marketplaceAccountId, "account");
    assert.equal(store.calls[3][1].data.resolvedAt instanceof Date, true);
  });

  it("monta filtros vazios/completos e operações administrativas", async () => {
    const store = genericModel([{ id: "f" }]);
    const repository = new OperationalSyncFailureRepository({ operationalSyncFailure: store.model } as never);
    await repository.findByIds(["f"]); await repository.findForAdmin({}, 2, 10); await repository.countForAdmin({}); await repository.summarizeForAdmin({});
    await repository.findForAdmin(fullFilters as never); await repository.countForAdmin(fullFilters as never); await repository.summarizeForAdmin(fullFilters as never);
    await repository.updateManyStatus(["f"], "pending_manual");
    await repository.updateManyStatus(["f"], "discarded", { resolvedByUserId: "admin", resolutionNote: "done" });
    assert.deepEqual(await repository.markResolvedByResources({ marketplaceAccountId: "a", queueName: "q", resourceType: "order", resourceIds: [], resolutionNote: "ok" }), { count: 0 });
    await repository.markResolvedByResources({ marketplaceAccountId: "a", queueName: "q", phase: null, classification: "provider", resourceType: "order", resourceIds: ["o"], resolutionNote: "ok" });
    assert.equal(store.calls.some((call) => call[1].where?.createdAt?.gte instanceof Date), true);
  });
});

describe("MarketplaceAuditLogRepository", () => {
  it("cria e atualiza logs com defaults e campos completos", async () => {
    const webhook = genericModel([{ id: "w1" }, { id: "w2" }]); const api = genericModel([{ id: "a1" }]);
    const repository = new MarketplaceAuditLogRepository({ marketplaceWebhookLog: webhook.model, marketplaceApiExchangeLog: api.model } as never);
    await repository.createWebhookLog({ processingStatus: "received", expiresAt: now });
    await repository.createWebhookLog({ marketplace: Marketplace.SHOPEE, marketplaceAccountId: "a", userId: "u", providerDeliveryId: "p", topic: "t", resource: "r", externalUserId: "e", requestIp: "ip", requestHeaders: {}, requestBody: {}, processingStatus: "queued", queueJobId: "j", processingError: "x", expiresAt: now });
    await repository.updateWebhookLog("w", {});
    await repository.updateWebhookLog("w", { marketplaceAccountId: null, userId: null, topic: null, resource: null, externalUserId: null, processingStatus: "done", queueJobId: null, processingError: null });
    await repository.createApiExchangeLog({ marketplace: Marketplace.MERCADO_LIVRE, requestName: "get", method: "GET", url: "https://api", expiresAt: now });
    await repository.createApiExchangeLog({ marketplaceAccountId: "a", marketplace: Marketplace.SHOPEE, requestName: "get", method: "POST", url: "u", requestHeaders: {}, requestQuery: {}, requestBody: {}, responseStatus: 200, responseHeaders: {}, responseBody: {}, durationMs: 1, errorCode: "E", errorMessage: "x", expiresAt: now });
    assert.equal(webhook.calls[0][1].data.marketplace, null);
    assert.equal(webhook.calls[3][1].data.processingStatus, "done");
  });

  it("lista e remove expirados nos dois canais", async () => {
    const webhook = genericModel([{ id: "w1" }, { id: "w2" }]); const api = genericModel([{ id: "a1" }]);
    const repository = new MarketplaceAuditLogRepository({ marketplaceWebhookLog: webhook.model, marketplaceApiExchangeLog: api.model } as never);
    assert.deepEqual(await repository.findExpiredWebhookLogIds(now, 2), ["w1", "w2"]);
    assert.equal(await repository.deleteWebhookLogsByIds(["w1"]), 2);
    assert.deepEqual(await repository.findExpiredApiExchangeLogIds(now, 1), ["a1"]);
    assert.equal(await repository.deleteApiExchangeLogsByIds(["a1"]), 1);
  });
});

describe("PostPurchaseRepository", () => {
  it("persiste claim e returns no mesmo escopo com defaults e FK", async () => {
    const claims = genericModel([]); const returns = genericModel([]);
    claims.model.upsert = async (args: any) => { claims.calls.push(["upsert", args]); return {id: "db-claim"}; };
    const tx = { marketplacePostPurchaseClaim: claims.model, marketplaceReturn: returns.model, $executeRaw: async () => 1 };
    const repository = new PostPurchaseRepository({ ...tx, $transaction: async (fn: any) => fn(tx) } as never);
    const claim = { marketplaceAccountId: "a", externalClaimId: "c", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, lastUpdated: now };
    const row = { ...claim, externalReturnId: "r", orderExternalId: "o" };
    await repository.findClaimByExternalId("a", "c");
    assert.equal(await repository.persistClaimWithReturns(claim, [row]), true);
    const c = claims.calls.find(x => x[0] === "upsert")[1];
    const r = returns.calls.find(x => x[0] === "upsert")[1];
    assert.equal(c.update.status, null); assert.equal(c.create.returnsSyncedVersion, now);
    assert.equal(r.create.postPurchaseClaimId, "db-claim"); assert.equal(r.update.status, null);
    const completeClaim = { ...claim, resource: "resource", status: "open", stage: "claim", type: "return", reasonId: "reason", relatedEntities: {}, raw: {}, dateCreated: now };
    const completeReturn = { ...row, externalClaimId: "c", itemId: "i", variationId: "v", contextType: "sale", resourceType: "order", resourceId: "o", subtype: "return", status: "open", statusMoney: "refunded", refundAt: now.toISOString(), totalQuantity: 2, returnQuantity: 1, raw: {}, dateCreated: now, dateClosed: now };
    await repository.persistClaimWithReturns(completeClaim, [completeReturn]);
    const completeC = claims.calls.filter(x => x[0] === "upsert").slice(-1)[0][1];
    const completeR = returns.calls.filter(x => x[0] === "upsert").slice(-1)[0][1];
    for (const key of ["resource", "status", "stage", "type", "reasonId", "relatedEntities", "raw", "dateCreated", "lastUpdated"] as const) {
      assert.deepEqual(completeC.update[key], completeClaim[key]);
    }
    for (const [key, value] of Object.entries(completeReturn)) {
      if (!["marketplaceAccountId", "externalReturnId", "orderExternalId"].includes(key)) {
        assert.deepEqual(completeR.update[key], value);
      }
    }
    assert.equal(completeR.update.postPurchaseClaimId, "db-claim");
    for (const changes of [{ marketplaceAccountId: "other" }, { userId: "other" }, { marketplace: Marketplace.SHOPEE }, { externalClaimId: "other" }]) {
      await assert.rejects(repository.persistClaimWithReturns(claim, [{ ...row, ...changes }]), /escopo/);
    }
    assert.equal(await repository.persistClaimWithReturns({ ...claim, lastUpdated: null }, []), true);
    assert.equal(claims.calls.filter(x => x[0] === "upsert").slice(-1)[0][1].update.returnsSyncedVersion, null);
  });
  it("preserva versões conhecidas, mantém resposta sem versão pendente e propaga erro original", async () => {
    const claims = genericModel([{ lastUpdated: now }]);
    const returns = genericModel([{ lastUpdated: now }]);
    claims.model.upsert = async () => ({ id: "db-claim" });
    const tx = { marketplacePostPurchaseClaim: claims.model, marketplaceReturn: returns.model, $executeRaw: async () => 1 };
    const repository = new PostPurchaseRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    const claim = { marketplaceAccountId: "a", externalClaimId: "c", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, lastUpdated: now };
    const row = { ...claim, externalReturnId: "r", orderExternalId: "o" };
    const older = new Date(now.getTime() - 1000);
    assert.equal(await repository.persistClaimWithReturns({ ...claim, lastUpdated: older }, [row]), false);
    assert.equal(await repository.persistClaimWithReturns({ ...claim, lastUpdated: null }, [row]), false);
    assert.equal(await repository.persistClaimWithReturns(claim, [{ ...row, lastUpdated: older }]), true);
    assert.equal(returns.calls.some(x => x[0] === "upsert"), false);
    await repository.persistClaimWithReturns(claim, [{ ...row, lastUpdated: null }]);
    assert.deepEqual(claims.calls.find(x => x[0] === "update")[1], { where: { id: "db-claim" }, data: { returnsSyncedVersion: null } });
    const original = new Error("return write failed");
    returns.model.upsert = async () => { throw original; };
    await assert.rejects(repository.persistClaimWithReturns(claim, [row]), error => error === original);
  });
  it("consulta os retornos ativos e deduplica pedidos", async () => {
    const returns = genericModel([{orderExternalId: "o1"}, {orderExternalId: "o1"}, {orderExternalId: "o2"}]);
    const repository = new PostPurchaseRepository({ marketplaceReturn: returns.model } as never);
    assert.deepEqual([...(await repository.findReturnedOrderExternalIdsForAccount("a"))], ["o1", "o2"]);
    assert.equal((await repository.findActiveReturnsForAccount("a")).length, 3);
  });
});

describe("WorkerJobExecutionRepository", () => {
  const base = { queueName: "q", jobId: "j", jobName: "sync", attempt: 1, metadata: {}, startedAt: now, expiresAt: now };

  it("inicia, recupera corrida tardia e relança falha sem registro", async () => {
    const store = genericModel([]); let fail = false; let existing: any = null;
    store.model.create = async ({ data }: any) => { if (fail) throw new Error("conflict"); return data; };
    store.model.findUnique = async () => existing;
    const repository = new WorkerJobExecutionRepository({ workerJobExecution: store.model } as never);
    assert.equal((await repository.start(base as never)).status, "running");
    fail = true; existing = { id: "existing" };
    assert.equal((await repository.start(base as never)).id, "existing");
    existing = null;
    await assert.rejects(repository.start(base as never), /conflict/);
  });

  it("finaliza, filtra, resume, marca stalled e limpa expirados", async () => {
    const store = genericModel([{ id: "e1" }, { id: "e2" }]);
    const repository = new WorkerJobExecutionRepository({ workerJobExecution: store.model } as never);
    await repository.finish({ ...base, status: "completed", finishedAt: now, durationMs: 10 } as never);
    await repository.finish({ ...base, marketplaceAccountId: "a", marketplace: Marketplace.SHOPEE, source: "worker", phase: "sync", workerInstanceId: "w", serviceVersion: "v", traceId: "t", spanId: "s", status: "failed", finishedAt: now, durationMs: 10, errorType: "E", errorMessage: "x", errorStack: "stack" } as never);
    await repository.findForAdmin({} as never, 1, 20); await repository.findForAdmin({ ...fullFilters, jobName: "sync" } as never, 2, 10);
    await repository.countForAdmin({} as never); await repository.countForAdmin({ ...fullFilters, jobName: "sync" } as never);
    await repository.summarizeStatuses({} as never); await repository.summarizeStatuses({ ...fullFilters, jobName: "sync" } as never);
    await repository.findStaleRunning(now, 5); assert.equal(await repository.markStalled("e", now, 20), true);
    assert.deepEqual(await repository.findExpiredIds(now, 2), ["e1", "e2"]);
    assert.equal(await repository.deleteExpiredByIds(["e1"]), 2);
  });
});

describe("SyncEventRepository e AuditEventRepository", () => {
  it("cobre lifecycle e todos os filtros de SyncEvent", async () => {
    const store = genericModel([{ id: "s1" }, { id: "s2" }]); let rawCalled = false;
    const repository = new SyncEventRepository({ syncEvent: store.model, $executeRaw: async () => { rawCalled = true; return 2; } } as never);
    await repository.create({ source: "worker", eventType: "start", status: "ok" });
    await repository.create({ ...fullFilters, attempt: 1, message: "m", metadata: {} } as never);
    await repository.findRecentByMarketplaceAccountId("a"); await repository.findRecentByMarketplaceAccountId("a", 2);
    await repository.findForAdmin({}); await repository.findForAdmin(fullFilters as never, 2, 10);
    await repository.countForAdmin({}); await repository.countForAdmin(fullFilters as never);
    await repository.summarizeForAdmin({}); await repository.summarizeForAdmin(fullFilters as never);
    assert.deepEqual(await repository.findExpiredIds(now, 2), ["s1", "s2"]);
    assert.equal(await repository.deleteExpiredByIds(["s1"]), 2);
    assert.equal(await repository.backfillExpiresAtBatch(30, 50), 2); assert.equal(rawCalled, true);
  });

  it("cobre persistência, filtros e retenção de AuditEvent", async () => {
    const store = genericModel([{ id: "a1" }, { id: "a2" }]);
    const repository = new AuditEventRepository({ auditEvent: store.model } as never);
    const base = { id: "id", operationId: "op", sequence: 1, actorType: "admin", action: "update", targetType: "user", outcome: "success", source: "api", requestedChange: {}, beforeState: {}, afterState: {}, metadata: {}, integrityHash: "hash", occurredAt: now, expiresAt: now };
    await repository.create(base as never);
    await repository.create({ ...base, actorUserId: "u", actorRole: "admin", targetId: "t", reason: "r", requestId: "req", traceId: "trace", integrityKeyId: "key" } as never);
    const filters = { actorUserId: "u", action: "update", targetType: "user", targetId: "t", outcome: "success", source: "api", from: new Date("2026-08-01"), to: now };
    await repository.findForAdmin({}, 1, 20); await repository.findForAdmin(filters as never, 2, 10);
    await repository.countForAdmin({}); await repository.countForAdmin(filters as never);
    await repository.summarizeOutcomes({}); await repository.summarizeOutcomes(filters as never);
    assert.deepEqual(await repository.findExpiredIds(now, 2), ["a1", "a2"]);
    assert.equal(await repository.deleteExpiredByIds(["a1"]), 2);
  });
});

describe("InAppAnnouncementRepository", () => {
  const content = { audience: InAppAnnouncementAudience.ALL, title: "Título", bodyHtml: "<p>Corpo</p>" };
  it("lista visão administrativa agregando métricas e recipients", async () => {
    const row = { id: "n", status: InAppAnnouncementStatus.DRAFT, audience: InAppAnnouncementAudience.ALL, eyebrow: null, title: "T", bodyHtml: "B", imageUrl: null, primaryButtonLabel: null, primaryButtonUrl: null, secondaryButtonLabel: null, secondaryButtonUrl: null, publishedAt: null, startsAt: null, endsAt: null, _count: { recipients: 2 }, recipients: [{ userId: "u1" }], createdAt: now, updatedAt: now };
    let group = 0;
    const repository = new InAppAnnouncementRepository({
      inAppAnnouncement: { findMany: async () => [row] },
      inAppAnnouncementReceipt: { groupBy: async () => ++group === 1 ? [{ announcementId: "n", _count: { _all: 3 } }] : [] },
    } as never);
    const [view] = await repository.listForAdmin();
    assert.deepEqual({ recipients: view?.recipientCount, displayed: view?.displayedCount, dismissed: view?.dismissedCount }, { recipients: 2, displayed: 3, dismissed: 0 });
  });

  it("cria/atualiza audiências, status, janela, eligibility e interações", async () => {
    const writes: any[] = [];
    const tx = { inAppAnnouncementRecipient: { deleteMany: async (args: any) => writes.push(args) }, inAppAnnouncement: {
      create: async (args: any) => { writes.push(args); return args.data; }, update: async (args: any) => { writes.push(args); return args.data; },
    } };
    const model = {
      findUnique: async () => ({ id: "n" }), update: tx.inAppAnnouncement.update,
      findFirst: async (args: any) => { writes.push(args); return { id: "n" }; }, count: async () => 1,
    };
    const receipt = { upsert: async (args: any) => writes.push(args) };
    const repository = new InAppAnnouncementRepository({
      $transaction: async (fn: any) => fn(tx), inAppAnnouncement: model,
      inAppAnnouncementReceipt: receipt, user: { findMany: async () => [{ id: "u1" }] },
    } as never);
    await repository.findById("n"); await repository.create("admin", content as never);
    const selected = { ...content, audience: InAppAnnouncementAudience.SELECTED, userIds: ["u1"], eyebrow: "E", imageUrl: "i", primaryButtonLabel: "P", primaryButtonUrl: "/p", secondaryButtonLabel: "S", secondaryButtonUrl: "/s", startsAt: now, endsAt: now };
    await repository.create("admin", selected as never); await repository.update("n", content as never); await repository.update("n", selected as never);
    await repository.updateStatus("n", InAppAnnouncementStatus.DRAFT); await repository.updateStatus("n", InAppAnnouncementStatus.PUBLISHED, now);
    await repository.findNextForUser("u", now); assert.equal(await repository.isEligibleForUser("n", "u", now), true);
    for (const interaction of ["displayed", "dismissed", "primary_clicked", "secondary_clicked"] as const) await repository.recordInteraction("n", "u", interaction, now);
    assert.deepEqual(await repository.findExistingUserIds(["u1"]), ["u1"]);
    assert.equal(writes.some((write) => write.data?.recipients?.createMany), true);
  });
});
