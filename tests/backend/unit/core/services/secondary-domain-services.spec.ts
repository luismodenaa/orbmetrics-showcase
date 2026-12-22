import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import axios from "axios";
import {
  FinancialEntryType,
  Marketplace,
  NotificationType,
} from "@prisma/client";
import { AdminBroadcastService } from "@orbmetrics/core/notifications/admin-broadcast.service";
import { TokenHealthService } from "@orbmetrics/core/marketplace-accounts/token-health.service";
import {
  assertAuditIntegrityConfiguration,
  auditEventIntegrityPayload,
  signAuditEvent,
  verifyAuditEventIntegrity,
} from "@orbmetrics/core/audit-events/audit-integrity";
import { FinancialRecurrenceGenerationService } from "@orbmetrics/core/financial/financial-recurrence-generation.service";

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("AdminBroadcastService", () => {
  it("renderiza HTML puro ou branded e valida corpo", () => {
    const service = new AdminBroadcastService({} as never, {} as never);
    assert.equal(service.renderBroadcastEmail({ bodyHtml: " <p>Olá</p> ", useBrandedLayout: false }), "<p>Olá</p>");
    assert.match(service.renderBroadcastEmail({ bodyHtml: "<p>Olá</p>" }), /OrbMetrics/);
    assert.throws(() => service.renderBroadcastEmail({ bodyHtml: " " }), (error) => statusOf(error) === 400);
  });

  it("resolve todos os usuários elegíveis e protege o limite", async () => {
    let users = [{ id: "u1", email: "u1@example.com", name: "U1" }];
    const service = new AdminBroadcastService({ user: { findMany: async () => users } } as never, {} as never);
    assert.deepEqual(await service.resolveRecipients({ recipientMode: "all" }), {
      recipients: [{ userId: "u1", email: "u1@example.com", name: "U1" }], skippedRecipients: [],
    });
    users = Array.from({ length: 5001 }, (_, index) => ({ id: `u${index}`, email: `u${index}@example.com`, name: null as any }));
    await assert.rejects(service.resolveRecipients({ recipientMode: "all" }), (error) => statusOf(error) === 400);
  });

  it("deduplica seleção e explica cada destinatário ignorado", async () => {
    const service = new AdminBroadcastService({ user: { findMany: async () => [
      { id: "ok", email: "ok@example.com", name: "Ok", emailVerifiedAt: new Date() },
      { id: "email", email: "", name: null, emailVerifiedAt: new Date() },
      { id: "verify", email: "v@example.com", name: null, emailVerifiedAt: null },
    ] } } as never, {} as never);
    const result = await service.resolveRecipients({ recipientMode: "selected", userIds: ["ok", "ok", "missing", "email", "verify", ""] });
    assert.deepEqual(result.recipients.map((row) => row.userId), ["ok"]);
    assert.deepEqual(result.skippedRecipients, [
      { userId: "missing", reason: "not_found" },
      { userId: "email", reason: "missing_email" },
      { userId: "verify", reason: "email_not_verified" },
    ]);
    await assert.rejects(service.resolveRecipients({ recipientMode: "selected", userIds: [] }), (error) => statusOf(error) === 400);
  });

  it("faz preview com amostra selecionada, geral e fallback", async () => {
    let first: any = { name: "Maria", email: "maria@example.com" };
    const prisma = {
      user: {
        findFirst: async () => first,
        findMany: async () => [{ id: "u1", name: "Maria", email: "maria@example.com", emailVerifiedAt: new Date() }],
      },
    };
    const service = new AdminBroadcastService(prisma as never, {} as never);
    const selected = await service.preview({ bodyHtml: "<p>Olá, {{name}}</p>", useBrandedLayout: false, recipientMode: "selected", userIds: ["u1"] });
    assert.equal(selected.personalizationSampleName, "Maria");
    assert.match(selected.html, /Maria/);
    assert.equal(selected.recipientCount, 1);
    assert.equal((await service.preview({ bodyHtml: "<p>x</p>", recipientMode: "selected", userIds: [] })).recipientCount, 0);
    first = null;
    const fallback = await service.preview({ bodyHtml: "<p>{{name}}</p>", useBrandedLayout: false, recipientMode: "all" });
    assert.equal(fallback.personalizationSampleName, "Maria Silva");
  });

  it("enfileira um job por destinatário com defaults e personalização", async () => {
    const batches: any[] = [];
    const service = new AdminBroadcastService({ user: { findMany: async () => [
      { id: "u1", email: "u1@example.com", name: "Ana", emailVerifiedAt: new Date() },
    ] } } as never, { addBulk: async (jobs: any[]) => batches.push(jobs) } as never);
    const result = await service.enqueueSend({ subject: " Assunto ", bodyHtml: "<p>Olá {{name}}</p>", useBrandedLayout: false, recipientMode: "selected", userIds: ["u1"] }, "admin-1");
    assert.equal(result.queued, 1);
    assert.equal(batches[0][0].data.sender, "noreply");
    assert.equal(batches[0][0].data.replyTo, "noreply");
    assert.match(batches[0][0].data.html, /Ana/);
    assert.equal(batches[0][0].opts.attempts, 4);
    await assert.rejects(service.enqueueSend({ subject: " ", bodyHtml: "x", recipientMode: "selected", userIds: ["u1"] }, "admin"), (error) => statusOf(error) === 400);
    const none = new AdminBroadcastService({ user: { findMany: async () => [] } } as never, {} as never);
    await assert.rejects(none.enqueueSend({ subject: "x", bodyHtml: "x", recipientMode: "selected", userIds: ["missing"] }, "admin"), (error) => statusOf(error) === 400);
  });
});

function axiosError(status: number, data: unknown = {}) {
  return new axios.AxiosError("provider error", undefined, undefined, undefined, {
    status, data, statusText: "error", headers: {}, config: { headers: {} } as any,
  });
}

function tokenAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE,
    isActive: true, tokenStatus: "healthy", accessToken: "access", refreshToken: "refresh",
    tokenExpiresAt: new Date("2026-08-22T00:00:00.000Z"), ...overrides,
  } as any;
}

function tokenHarness(options: {
  accounts?: any[];
  healthError?: unknown;
  refresh?: (account: any) => unknown;
  claim?: (account: any) => boolean;
} = {}) {
  const updates: Array<{ id: string; data: any }> = [];
  const notifications: any[] = [];
  const accounts = options.accounts ?? [tokenAccount()];
  const integration = {
    getValidToken: async () => "token",
    getSellerInfo: async () => { if (options.healthError) throw options.healthError; return {}; },
    refreshAccessToken: async (_token: string, id: string) => options.refresh ? options.refresh(accounts.find((row) => row.id === id)) : ({ accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 3600 }),
  };
  const service = new TokenHealthService(
    {
      findById: async (id: string) => accounts.find((row) => row.id === id) ?? null,
      update: async (id: string, data: any) => updates.push({ id, data }),
      findActiveExpiringBefore: async () => accounts,
      tryClaimTokenRefresh: async (id: string) => options.claim ? options.claim(accounts.find((row) => row.id === id)) : true,
    } as never,
    { resolve: () => integration } as never,
    { createOnce: async (...args: unknown[]) => notifications.push(args) } as never,
  );
  return { service, updates, notifications };
}

describe("TokenHealthService", () => {
  it("marca token saudável e não consulta conta ausente ou inativa", async () => {
    const healthy = tokenHarness();
    assert.equal(await healthy.service.checkHealth("account-1"), "healthy");
    assert.deepEqual(healthy.updates[0]?.data, { tokenStatus: "healthy" });
    assert.equal(await healthy.service.checkHealth("missing"), "invalid");
    const inactive = tokenHarness({ accounts: [tokenAccount({ isActive: false })] });
    assert.equal(await inactive.service.checkHealth("account-1"), "invalid");
  });

  it("preserva status em rate limit e falha sem evidência de invalidação", async () => {
    for (const error of [axiosError(429), new Error("network")]) {
      const healthy = tokenHarness({ healthError: error });
      assert.equal(await healthy.service.checkHealth("account-1"), "healthy");
      const invalid = tokenHarness({ accounts: [tokenAccount({ tokenStatus: "invalid" })], healthError: error });
      assert.equal(await invalid.service.checkHealth("account-1"), "invalid");
    }
  });

  it("invalida 401 e invalid_grant notificando uma vez", async () => {
    for (const error of [axiosError(401), axiosError(400, { error: "invalid_grant" })]) {
      const harness = tokenHarness({ healthError: error });
      assert.equal(await harness.service.checkHealth("account-1"), "invalid");
      assert.deepEqual(harness.updates[0]?.data, { tokenStatus: "invalid" });
      assert.equal(harness.notifications.length, 1);
      assert.equal(harness.notifications[0][1], NotificationType.MARKETPLACE_DISCONNECTED);
    }
    const repeated = tokenHarness({ accounts: [tokenAccount({ tokenStatus: "invalid" })], healthError: axiosError(401) });
    await repeated.service.checkHealth("account-1");
    assert.equal(repeated.notifications.length, 0);
  });

  it("renova proativamente, ignora claim perdido e contabiliza falhas", async () => {
    const accounts = [tokenAccount({ id: "ok" }), tokenAccount({ id: "skip" }), tokenAccount({ id: "invalid" }), tokenAccount({ id: "fail" })];
    const harness = tokenHarness({
      accounts,
      claim: (account) => account.id !== "skip",
      refresh: (account) => {
        if (account.id === "invalid") throw axiosError(400, { error: "invalid_grant" });
        if (account.id === "fail") throw new Error("network");
        return { accessToken: "new", refreshToken: "refresh-new", expiresIn: 10 };
      },
    });
    assert.deepEqual(await harness.service.proactiveRefreshExpiringSoon(2), { eligible: 4, refreshed: 1, invalidated: 1, failed: 1 });
    assert.equal(harness.updates.find((row) => row.id === "ok")?.data.tokenStatus, "healthy");
    assert.equal(harness.updates.find((row) => row.id === "invalid")?.data.isActive, false);
    assert.equal(harness.notifications.length, 1);
    const empty = tokenHarness({ accounts: [] });
    assert.deepEqual(await empty.service.proactiveRefreshExpiringSoon(), { eligible: 0, refreshed: 0, invalidated: 0, failed: 0 });
  });
});

function auditEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "audit-1", operationId: "op-1", sequence: 1, actorType: "USER",
    actorUserId: "user-1", actorRole: "owner", action: "update", targetType: "item",
    targetId: "item-1", outcome: "success", reason: null, requestId: "request-1",
    traceId: null, source: "api", requestedChange: { b: 2, a: 1 }, beforeState: null,
    afterState: [1, new Date("2026-08-21T00:00:00.000Z")], metadata: undefined,
    occurredAt: new Date("2026-08-21T00:00:00.000Z"), expiresAt: new Date("2031-08-20T00:00:00.000Z"),
    integrityHash: "", integrityKeyId: null, createdAt: new Date(), ...overrides,
  } as any;
}

describe("audit integrity", () => {
  it("exige HMAC forte somente em produção", () => {
    assert.doesNotThrow(() => assertAuditIntegrityConfiguration({ NODE_ENV: "test" }));
    assert.throws(() => assertAuditIntegrityConfiguration({ NODE_ENV: "production" }), /obrigatório/);
    assert.throws(() => assertAuditIntegrityConfiguration({ NODE_ENV: "production", AUDIT_LOG_HMAC_KEY: "short" }), /32 bytes/);
    assert.doesNotThrow(() => assertAuditIntegrityConfiguration({ NODE_ENV: "production", AUDIT_LOG_HMAC_KEY: "x".repeat(32) }));
  });

  it("assina deterministicamente e verifica chave atual ou anterior", () => {
    const env = { AUDIT_LOG_HMAC_KEY: "current-secret-with-at-least-32-bytes", AUDIT_LOG_HMAC_KEY_ID: "current" };
    const payload = auditEventIntegrityPayload(auditEvent());
    const signature = signAuditEvent(payload, env);
    assert.equal(signature.integrityKeyId, "current");
    assert.match(signature.integrityHash, /^hmac-sha256:[a-f0-9]{64}$/);
    assert.equal(verifyAuditEventIntegrity(auditEvent(signature), env), "valid");
    const rotated = { AUDIT_LOG_HMAC_KEY: "new-secret-with-at-least-32-bytes!!", AUDIT_LOG_HMAC_KEY_ID: "new", AUDIT_LOG_HMAC_PREVIOUS_KEYS: `current=${env.AUDIT_LOG_HMAC_KEY},bad-entry,=empty,current=ignored` };
    assert.equal(verifyAuditEventIntegrity(auditEvent(signature), rotated), "valid");
  });

  it("distingue não verificado de hash inválido", () => {
    assert.deepEqual(signAuditEvent({ a: undefined }, {}), { integrityHash: "unverified:no-hmac-key", integrityKeyId: null });
    assert.equal(verifyAuditEventIntegrity(auditEvent(), {}), "unverified");
    assert.equal(verifyAuditEventIntegrity(auditEvent({ integrityKeyId: "unknown", integrityHash: `hmac-sha256:${"a".repeat(64)}` }), {}), "unverified");
    assert.equal(verifyAuditEventIntegrity(auditEvent({ integrityKeyId: "key", integrityHash: "hmac-sha256:not-hex" }), { AUDIT_LOG_HMAC_KEY: "secret-with-at-least-thirty-two-bytes", AUDIT_LOG_HMAC_KEY_ID: "key" }), "invalid");
    assert.equal(verifyAuditEventIntegrity(auditEvent({ integrityKeyId: "key", integrityHash: `hmac-sha256:${"0".repeat(64)}` }), { AUDIT_LOG_HMAC_KEY: "secret-with-at-least-thirty-two-bytes", AUDIT_LOG_HMAC_KEY_ID: "key" }), "invalid");
  });
});

function recurrence(overrides: Record<string, unknown> = {}) {
  return {
    id: "recurrence-1", userId: "user-1", marketplaceAccountId: "account-1",
    categoryId: "category-1", type: FinancialEntryType.EXPENSE, amount: 100,
    description: "Mensalidade", dayOfMonth: 31, nextRunAt: new Date("2026-01-31T00:00:00.000Z"),
    endDate: new Date("2026-03-31T00:00:00.000Z"), active: true,
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  } as any;
}

describe("FinancialRecurrenceGenerationService", () => {
  it("materializa parcelas, atualiza cursor e recomputa escopos únicos", async () => {
    const entries: any[] = [];
    const updates: any[] = [];
    const recomputed: any[] = [];
    const statement = {
      nextMonthlyRun: (date: Date, day: number) => {
        const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0));
        return new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), Math.min(day, next.getUTCDate())));
      },
      monthKeyFromDate: (date: Date) => date.toISOString().slice(0, 7),
      recompute: async (...args: unknown[]) => recomputed.push(args),
    };
    const service = new FinancialRecurrenceGenerationService({
      findDueRecurrences: async () => [recurrence()],
      createGeneratedEntriesIfMissing: async (rows: any[]) => { entries.push(...rows); return rows.length - 1; },
      updateRecurrenceMaterializationStates: async (rows: any[]) => updates.push(...rows),
    } as never, statement as never);
    const result = await service.generateDue("user-1", new Date("2026-03-01T00:00:00.000Z"), "UTC");
    assert.equal(entries.length, 3);
    assert.equal(entries[0].dedupeKey, "recurrence:recurrence-1:2026-01-31");
    assert.equal(updates[0].active, false);
    assert.equal(result.generated, 2);
    assert.equal(result.skipped, 1);
    assert.deepEqual(result.recomputedMonths, ["2026-01", "2026-02", "2026-03"]);
    assert.equal(recomputed.length, 6);
  });

  it("materialização leve marca scopes stale e protege recorrência alheia/inativa/futura", async () => {
    const stale: Set<string>[] = [];
    const statement = {
      nextMonthlyRun: (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)),
      monthKeyFromDate: (date: Date) => date.toISOString().slice(0, 7),
      markStaleForStatementScopes: async (keys: Set<string>) => stale.push(keys),
    };
    const service = new FinancialRecurrenceGenerationService({
      findDueRecurrences: async () => [], createGeneratedEntriesIfMissing: async () => 0,
      updateRecurrenceMaterializationStates: async () => undefined,
    } as never, statement as never);
    await service.ensureMaterializedThrough("user-1", new Date("2026-03-01"), "UTC");
    assert.equal(stale.length, 1);
    await service.ensureRecurrenceMaterializedThrough("user-1", recurrence({ userId: "other" }), new Date("2026-03-01"), "UTC");
    await service.ensureRecurrenceMaterializedThrough("user-1", recurrence({ active: false }), new Date("2026-03-01"), "UTC");
    await service.ensureRecurrenceMaterializedThrough("user-1", recurrence({ nextRunAt: new Date("2027-01-01") }), new Date("2026-03-01"), "UTC");
    assert.equal(stale.length, 1);
  });
});
