import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialStatementStatus, Marketplace, Prisma, PrivacyRequestStatus, PrivacyRequestType } from "@prisma/client";
import { PromotionsRepository } from "@orbmetrics/core/promotions/promotions.repository";
import { FinancialStatementSnapshotRepository } from "@orbmetrics/core/financial/financial-statement-snapshot.repository";
import { AdsGoalRepository } from "@orbmetrics/core/ads-goals/ads-goal.repository";
import { PrivacyAuditRepository } from "@orbmetrics/core/privacy-audit/privacy-audit.repository";
import { SchedulerExecutionRepository } from "@orbmetrics/core/scheduler-executions/scheduler-execution.repository";

const now = new Date("2026-08-21T12:00:00.000Z");
function model(rows: any[] = [{ id: "row" }]) { const calls: any[] = []; return { calls, value: {
  create: async (args: any) => { calls.push(["create", args]); return args.data; }, upsert: async (args: any) => { calls.push(["upsert", args]); return args.create; },
  update: async (args: any) => { calls.push(["update", args]); return args.data; }, updateMany: async (args: any) => { calls.push(["updateMany", args]); return { count: rows.length }; },
  deleteMany: async (args: any) => { calls.push(["deleteMany", args]); return { count: rows.length }; }, createMany: async (args: any) => calls.push(["createMany", args]),
  findFirst: async (args: any) => { calls.push(["findFirst", args]); return rows[0] ?? null; }, findUnique: async (args: any) => { calls.push(["findUnique", args]); return rows[0] ?? null; },
  findUniqueOrThrow: async () => rows[0], findMany: async (args: any) => { calls.push(["findMany", args]); return rows; }, groupBy: async () => rows,
} }; }

describe("PromotionsRepository", () => {
  it("cobre upserts, substituição, consultas e exclusões", async () => {
    const promotions = model(); const items = model(); const tx = { promotion: promotions.value, promotionItem: items.value };
    const repository = new PromotionsRepository({ ...tx, $transaction: async (fn: any) => fn(tx) } as never);
    await repository.upsertPromotion({ mlId: "p", marketplaceAccountId: "a", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, type: "DEAL", status: "started", name: "P" } as never);
    await repository.upsertPromotion({ mlId: "p", marketplaceAccountId: "a", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, type: "DEAL", status: "started", name: "P", startDate: now, finishDate: now, deadlineDate: now, subType: "x", benefitType: "percent", benefitMeliPercent: 5, benefitSellerPercent: 10 } as never);
    await repository.upsertPromotionItems("p", []); await repository.upsertPromotionItems("p", [{ promotionId: "p", marketplaceAccountId: "a", mlItemId: "MLB" } as never]);
    assert.equal((await repository.findByAccount("a")).length, 1); assert.deepEqual(await repository.findByAccounts([]), []); assert.equal((await repository.findByAccounts(["a"])).length, 1);
    await repository.deleteMissingByAccount("a", []); await repository.deleteMissingByAccount("a", ["p"]);
    await repository.findByMlIdWithItems("p", "a");
    assert.deepEqual(await repository.findSellerCampaignParticipationsForItems("a", [" "]), []);
    await repository.findSellerCampaignParticipationsForItems("a", [" MLB ", "MLB" ]);
    await repository.findSellerCampaignParticipationsForItems("a", ["MLB"], "exclude");
    await repository.deleteByMlId("p", "a");
    assert.equal(items.calls.some((call) => call[0] === "createMany"), true);
  });
});

describe("FinancialStatementSnapshotRepository", () => {
  const data = { userId: "u", marketplaceAccountId: "a", monthKey: now, statementJson: {}, status: FinancialStatementStatus.COMPLETE } as any;
  it("consulta, persiste por conta e marca escopos stale", async () => {
    const snapshots = model([{ id: "s" }, { id: "s2" }]);
    const repository = new FinancialStatementSnapshotRepository({ financialStatementSnapshot: snapshots.value } as never);
    await repository.findByScope(data); assert.deepEqual(await repository.findMetadataForMonths({ userId: "u", monthKeys: [] }), []);
    await repository.findMetadataForMonths({ userId: "u", marketplaceAccountId: null, monthKeys: [now] });
    await repository.upsertByScope(data);
    assert.equal(await repository.markStaleForMonth({ userId: "u", monthKey: now }), 2);
    assert.equal(await repository.markStaleForMonths([]), 0);
    assert.equal(await repository.markStaleForMonths([{ userId: "u", monthKey: now }, { userId: "u", monthKey: now }, { userId: "u", marketplaceAccountId: "a", monthKey: now }]), 2);
    assert.equal(await repository.markAllStaleForUser("u"), 2);
  });
  it("cria agregado, resolve conflito e preserva falhas sem winner", async () => {
    let createError: unknown; let winner: any = { id: "winner" };
    const snapshots = model([{ id: "winner" }]); snapshots.value.create = async ({ data }: any) => { if (createError) throw createError; return data; }; snapshots.value.findFirst = async () => winner;
    const repository = new FinancialStatementSnapshotRepository({ financialStatementSnapshot: snapshots.value } as never);
    assert.equal((await repository.upsertByScope({ ...data, marketplaceAccountId: null })).userId, "u");
    createError = new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { target: "financial_statement_snapshot_all_accounts_key" } });
    assert.equal((await repository.upsertByScope({ ...data, marketplaceAccountId: null }) as any).userId, "u");
    winner = null; await assert.rejects(repository.upsertByScope({ ...data, marketplaceAccountId: null }), (error) => error === createError);
    createError = new Error("db"); await assert.rejects(repository.upsertByScope({ ...data, marketplaceAccountId: null }), /db/);
  });
  it("classifica formatos conhecidos de conflito agregado", () => {
    const repository = new FinancialStatementSnapshotRepository({} as never) as any;
    const known = (meta: any) => new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta });
    assert.equal(repository.isAggregateScopeConflict(new Error("x")), false);
    assert.equal(repository.isAggregateScopeConflict(new Prisma.PrismaClientKnownRequestError("x", { code: "P2003", clientVersion: "test" })), false);
    assert.equal(repository.isAggregateScopeConflict(known({ target: ["user_id", "month_key", "granularity", "source_version"] })), true);
    assert.equal(repository.isAggregateScopeConflict(known({ driverAdapterError: { cause: { originalMessage: 'unique constraint "financial_statement_snapshot_all_accounts_key"' } } })), true);
    assert.equal(repository.isAggregateScopeConflict(known({ driverAdapterError: { cause: { constraint: { fields: ["other"] } } } })), false);
  });
});

describe("AdsGoalRepository", () => {
  it("consulta, faz upsert parcial/completo e exclui metas", async () => {
    const account = model(); const campaign = model(); const repository = new AdsGoalRepository({ adsAccountGoal: account.value, adsCampaignGoal: campaign.value } as never);
    assert.deepEqual(await repository.findAccountGoalsByAccountIds("u", []), []); assert.equal((await repository.findAccountGoalsByAccountIds("u", ["a"])).length, 1);
    assert.deepEqual(await repository.findCampaignGoalsByAccountIds("u", []), []); assert.equal((await repository.findCampaignGoalsByAccountIds("u", ["a"])).length, 1);
    await repository.upsertAccountGoal("u", "a", {}); await repository.upsertAccountGoal("u", "a", { acosTarget: 10, roasTarget: 5, tacosTarget: 2 });
    await repository.deleteAccountGoal("u", "a");
    await repository.upsertCampaignGoal("u", "a", "c", {}); await repository.upsertCampaignGoal("u", "a", "c", { campaignName: "C", acosTarget: 1, roasTarget: 2 });
    await repository.deleteCampaignGoal("u", "a", "c");
    assert.equal(account.calls[2][1].update.tacosTarget, 2);
  });
});

describe("PrivacyAuditRepository", () => {
  it("cobre lifecycle, valida transição e limpa todas as retenções", async () => {
    const requests = model([{ id: "p", status: PrivacyRequestStatus.COMPLETED }, { id: "p2" }]); const cookies = model([{ id: "c" }]);
    const repository = new PrivacyAuditRepository({ privacyRequest: requests.value, cookieConsentEvent: cookies.value, cookieConsentPreference: cookies.value } as never);
    await repository.create({ type: PrivacyRequestType.DATA_EXPORT, status: PrivacyRequestStatus.PROCESSING, receiptCode: "r", requestedAt: now, retentionUntil: now });
    await repository.create({ type: PrivacyRequestType.ACCOUNT_DELETION, status: PrivacyRequestStatus.PROCESSING, receiptCode: "r", userIdHash: "u", emailHash: "e", requestIpHash: "i", userAgentHash: "a", confirmationHash: "c", metadata: {}, requestedAt: now, retentionUntil: now });
    await repository.findStatus("p"); await repository.markCompleted("p", { completedAt: now }); await repository.markCompleted("p", { completedAt: now, metadata: {} });
    await repository.markFailed("p", { failedAt: now, failureReason: "x" }); await repository.markFailed("p", { failedAt: now, failureReason: "x", metadata: {} });
    assert.deepEqual(await repository.findExpiredIds(now, 2), ["p", "p2"]); assert.equal(await repository.deleteByIds(["p"]), 2);
    assert.deepEqual(await repository.findExpiredCookieConsentEventIds(now, 1), ["c"]); assert.equal(await repository.deleteCookieConsentEventsByIds(["c"]), 1); assert.equal(await repository.deleteExpiredCookieConsentPreferences(now), 1);
    requests.value.findUniqueOrThrow = async () => ({ id: "p", status: PrivacyRequestStatus.FAILED }); requests.value.updateMany = async () => ({ count: 0 });
    await assert.rejects(repository.markCompleted("p", { completedAt: now }), /não pode ser concluída/);
  });
});

describe("SchedulerExecutionRepository", () => {
  it("cobre execução, resumo, stalled, SQL e retenção", async () => {
    const executions = model([{ id: "e", schedulerName: "s", status: "ok", _count: { _all: 2 }, _sum: { jobsEnqueued: 3 } }]); let raw = 2;
    const repository = new SchedulerExecutionRepository({ schedulerExecution: executions.value, $queryRaw: async () => [{ id: "stale" }], $executeRaw: async () => raw } as never);
    await repository.start({ schedulerName: "s" }); await repository.start({ schedulerName: "s", jobId: "j", attempt: 1, workerInstanceId: "w", metadata: {}, startedAt: now });
    await repository.finishWithDuration("e", now, { status: "ok" }); await repository.finishWithDuration("e", now, { status: "ok", jobsEnqueued: 2, message: "done", metadata: {}, finishedAt: new Date(now.getTime() - 1000) });
    await repository.findRecent(); await repository.findRecent(5, "s");
    assert.deepEqual(await repository.summarizeLast24Hours(), [{ schedulerName: "s", status: "ok", count: 2, jobsEnqueued: 3 }]);
    assert.equal((await repository.findStaleRunningWithoutHealthyHeartbeat(now, now, 5))[0]?.id, "stale");
    assert.equal(await repository.markStalled("e", now, new Date(now.getTime() - 1000)), true);
    assert.deepEqual(await repository.findExpiredIds(now, 1), ["e"]); assert.equal(await repository.deleteExpiredByIds(["e"]), 1); assert.equal(await repository.backfillExpiresAtBatch(30, 5), 2);
  });
});
