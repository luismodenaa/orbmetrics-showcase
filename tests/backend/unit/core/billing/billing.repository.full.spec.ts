import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CaktoOrphanPaymentStatus, Prisma, SubscriptionStatus } from "@prisma/client";
import { BillingRepository } from "@orbmetrics/core/billing/billing.repository";

const now = new Date("2026-08-21T12:00:00.000Z");
const staleBefore = new Date("2026-08-21T11:55:00.000Z");

describe("BillingRepository | assinaturas e webhooks", () => {
  it("persiste, edita e revoga cortesia com claim idempotente", async () => {
    const calls: any[] = [];
    let revokeCount = 1;
    const manualModel = {
      upsert: async (args: any) => { calls.push(["upsert", args]); return args.create; },
      update: async (args: any) => { calls.push(["update", args]); return args.data; },
      updateMany: async (args: any) => { calls.push(["updateMany", args]); return { count: revokeCount }; },
      findUniqueOrThrow: async ({ where }: any) => ({ id: "manual", ...where }),
    };
    const prisma = {
      userSubscription: {
        findUnique: async (args: any) => { calls.push(["target", args]); return { id: "subscription" }; },
      },
      billingManualAccess: manualModel,
      $transaction: async (operation: any) => operation({ billingManualAccess: manualModel }),
    };
    const repository = new BillingRepository(prisma as never);

    await repository.findManualAccessTarget("user-1");
    await repository.createManualAccess({
      userId: "user-1", plan: "PRO" as never, grantedAt: now,
      endsAt: null, reason: "Parceria", grantedByAdminId: "admin-1",
    });
    await repository.updateManualAccess({
      userId: "user-1", plan: "SCALE" as never, endsAt: now, reason: "Atualizada",
    });
    assert.equal((await repository.revokeManualAccess({
      userId: "user-1", revokedAt: now, revokedByAdminId: "admin-1", revokeReason: "Fim",
    }))?.id, "manual");
    revokeCount = 0;
    assert.equal(await repository.revokeManualAccess({
      userId: "user-1", revokedAt: now, revokedByAdminId: "admin-1", revokeReason: "Fim",
    }), null);

    assert.equal(calls[0][1].include.user.select.memberOf.select.isActive, true);
    assert.equal(calls[1][1].update.revokedAt, null);
    assert.equal(calls[3][1].where.OR[1].endsAt.gt, now);
  });

  it("delega configuração, assinatura, afiliado, trial e checkout", async () => {
    const calls: any[] = [];
    const model = (name: string) => ({
      findUnique: async (args: any) => { calls.push([name, "findUnique", args]); return { id: name }; },
      findFirst: async (args: any) => { calls.push([name, "findFirst", args]); return { id: name }; },
      upsert: async (args: any) => { calls.push([name, "upsert", args]); return args.create; },
      update: async (args: any) => { calls.push([name, "update", args]); return args.data; },
      findMany: async (args: any) => { calls.push([name, "findMany", args]); return [{ id: name }]; },
    });
    const repository = new BillingRepository({
      billingConfiguration: model("configuration"), userSubscription: model("subscription"),
      affiliateCode: model("affiliate"),
    } as never);
    assert.equal((await repository.getBillingConfiguration())?.id, "configuration");
    assert.equal((await repository.findSubscriptionByUserId("u"))?.id, "subscription");
    assert.equal((await repository.findAffiliateByCode("CODE"))?.id, "affiliate");
    await repository.ensureTrial({ userId: "u", plan: "SCALE" as never, billingInterval: "MONTHLY" as never, trialStartedAt: now, trialEndsAt: now });
    await repository.ensureTrial({ userId: "u", plan: "SCALE" as never, billingInterval: "MONTHLY" as never, trialStartedAt: now, trialEndsAt: now, affiliateCodeId: "aff" });
    await repository.findForCheckout("u");
    await repository.prepareCheckout({ userId: "u", plan: "SCALE" as never, billingInterval: "MONTHLY" as never, checkoutReference: "ref" });
    assert.equal(calls.some((call) => call[2].update?.affiliateCodeId === "aff"), true);
  });

  it("expira trials e assinaturas com e sem escopo de usuário", async () => {
    const wheres: any[] = [];
    const tx = { userSubscription: { updateMany: async ({ where }: any) => { wheres.push(where); return { count: wheres.length }; } } };
    const repository = new BillingRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    assert.deepEqual(await repository.expireSubscriptions({ now, userId: "u" }), { expiredSubscriptions: 1, pastDueSubscriptions: 2 });
    assert.deepEqual(await repository.expireSubscriptions({ now }), { expiredSubscriptions: 3, pastDueSubscriptions: 4 });
    assert.equal(wheres[0].userId, "u");
    assert.equal(wheres[2].userId, undefined);
  });

  it("busca candidatos de webhook somente pelos identificadores recebidos", async () => {
    const repository = new BillingRepository({ userSubscription: {
      findUnique: async ({ where }: any) => where,
      findMany: async () => [{ id: "email" }],
    } } as never);
    assert.deepEqual(await repository.findWebhookSubscriptionCandidates({}), {
      byCheckoutReference: null, byCaktoSubscriptionId: null, byCustomerEmail: [],
    });
    const result = await repository.findWebhookSubscriptionCandidates({ checkoutReference: "ref", caktoSubscriptionId: "sub", customerEmail: "User@x.com" });
    assert.deepEqual(result.byCheckoutReference, { checkoutReference: "ref" });
    assert.deepEqual(result.byCaktoSubscriptionId, { caktoSubscriptionId: "sub" });
    assert.equal(result.byCustomerEmail.length, 1);
  });

  it("deduplica evento por P2002 e relança erros desconhecidos", async () => {
    let error: unknown;
    const repository = new BillingRepository({ caktoWebhookEvent: { create: async () => { if (error) throw error; } } } as never);
    assert.equal(await repository.beginWebhookEvent({ externalEventKey: "e", eventType: "type", payload: {} }), true);
    error = new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
    assert.equal(await repository.beginWebhookEvent({ externalEventKey: "e", eventType: "type", payload: {} }), false);
    error = new Error("database");
    await assert.rejects(repository.beginWebhookEvent({ externalEventKey: "e", eventType: "type", payload: {} }), /database/);
  });

  it("reivindica apenas webhooks que ainda podem ser atualizados", async () => {
    let update = 0;
    const model = {
      findMany: async ({ take }: any) => { assert.equal(take, 50); return [{ id: "e1" }, { id: "e2" }]; },
      updateMany: async () => ({ count: update++ }),
      findUniqueOrThrow: async ({ where }: any) => ({ id: where.id, claimed: true }),
    };
    const repository = new BillingRepository({ caktoWebhookEvent: model } as never);
    assert.deepEqual(await repository.claimPendingWebhookEvents({ now, staleBefore, limit: 99 }), [{ id: "e2", claimed: true }]);
  });

  it("aplica, finaliza e reagenda lifecycle do webhook", async () => {
    const writes: any[] = [];
    const repository = new BillingRepository({
      userSubscription: { update: async (args: any) => writes.push(args) },
      caktoWebhookEvent: { updateMany: async (args: any) => writes.push(args) },
    } as never);
    await repository.applyWebhookMutation("s", { status: SubscriptionStatus.ACTIVE } as never);
    await repository.finishWebhookEvent("e");
    await repository.rescheduleWebhookEvent({ id: "e", nextAttemptAt: now, error: "x", manualReview: false });
    await repository.rescheduleWebhookEvent({ id: "e", nextAttemptAt: now, error: "x", manualReview: true });
    assert.deepEqual(writes.slice(1).map((entry) => entry.data.processingStatus), ["processed", "failed", "manual_review"]);
  });
});

describe("BillingRepository | operações do provedor", () => {
  it("agenda, conclui e reagenda operação comparando o claim atômico", async () => {
    const writes: any[] = [];
    let count = 1;
    const repository = new BillingRepository({ userSubscription: {
      updateMany: async (args: any) => { writes.push(args); return { count }; },
    } } as never);
    assert.equal(await repository.scheduleProviderOperation({ subscriptionId: "s", operation: "cancel", payload: {}, requestedAt: now }), true);
    count = 0;
    assert.equal(await repository.scheduleProviderOperation({ subscriptionId: "s", operation: "cancel", payload: {}, requestedAt: now }), false);
    count = 1;
    assert.equal(await repository.completeProviderOperation({ subscriptionId: "s", operation: "cancel", mutation: { status: SubscriptionStatus.CANCELED } }), true);
    count = 0;
    assert.equal(await repository.completeProviderOperation({ subscriptionId: "s", operation: "cancel", mutation: { status: SubscriptionStatus.CANCELED } }), false);
    await repository.rescheduleProviderOperation({ subscriptionId: "s", operation: "cancel", nextAttemptAt: null, error: "x" });
    assert.equal(writes.length, 5);
  });

  it("reivindica operação individual somente quando há candidata válida", async () => {
    let candidate: any = null;
    let count = 1;
    const model = {
      findFirst: async () => candidate,
      updateMany: async () => ({ count }),
      findUniqueOrThrow: async () => ({ id: "s", pendingProviderOperation: "cancel", claimed: true }),
    };
    const repository = new BillingRepository({ userSubscription: model } as never);
    assert.equal(await repository.claimProviderOperation({ subscriptionId: "s", now, staleBefore }), null);
    candidate = { id: "s", pendingProviderOperation: "cancel" };
    count = 0;
    assert.equal(await repository.claimProviderOperation({ subscriptionId: "s", now, staleBefore }), null);
    count = 1;
    assert.equal((await repository.claimProviderOperation({ subscriptionId: "s", now, staleBefore }) as any)?.claimed, true);
  });

  it("reivindica lote ignorando candidata sem operação ou claim perdido", async () => {
    let update = 0;
    const model = {
      findMany: async ({ take }: any) => { assert.equal(take, 1); return [
        { id: "empty", pendingProviderOperation: null },
        { id: "lost", pendingProviderOperation: "cancel" },
        { id: "ok", pendingProviderOperation: "change" },
      ]; },
      updateMany: async () => ({ count: update++ }),
      findUniqueOrThrow: async ({ where }: any) => ({ id: where.id }),
    };
    const repository = new BillingRepository({ userSubscription: model } as never);
    assert.deepEqual(await repository.claimDueProviderOperations({ now, staleBefore, limit: -1 }), [{ id: "ok" }]);
  });
});

describe("BillingRepository | pagamentos órfãos e administração", () => {
  it("faz upsert preservando apenas detalhes opcionais presentes", async () => {
    const writes: any[] = [];
    const repository = new BillingRepository({ caktoOrphanPayment: { upsert: async (args: any) => { writes.push(args); return args.update; } } } as never);
    await repository.upsertOrphanPayment({ orderId: "o", webhookEventKey: "e", eventType: "paid" } as never);
    await repository.upsertOrphanPayment({
      orderId: "o", webhookEventKey: "e", eventType: "paid", caktoSubscriptionId: "s",
      checkoutReference: "r", customerName: "N", customerEmail: "e@x", offerId: "offer",
      amount: "10", paymentMethod: "pix", paidAt: now,
    } as never);
    assert.equal(writes[0].update.customerEmail, undefined);
    assert.equal(writes[1].update.customerEmail, "e@x");
  });

  it("aplica webhook terminal por pedido ou assinatura e trata ausências", async () => {
    let orphan: any = null;
    const writes: any[] = [];
    const repository = new BillingRepository({ caktoOrphanPayment: {
      findFirst: async () => orphan,
      updateMany: async (args: any) => { writes.push(args); return { count: 1 }; },
    } } as never);
    assert.equal(await repository.markOrphanFromTerminalWebhook({ status: CaktoOrphanPaymentStatus.REFUNDED, occurredAt: now }), 0);
    assert.equal(await repository.markOrphanFromTerminalWebhook({ orderId: "o", status: CaktoOrphanPaymentStatus.REFUNDED, occurredAt: now }), 0);
    orphan = { id: "orphan" };
    assert.equal(await repository.markOrphanFromTerminalWebhook({ caktoSubscriptionId: "s", status: CaktoOrphanPaymentStatus.CHARGEBACK, occurredAt: now }), 1);
    assert.equal(writes[0].data.providerOrderStatus, "chargeback");
    await repository.markOrphanFromTerminalWebhook({ orderId: "o", status: CaktoOrphanPaymentStatus.REFUNDED, occurredAt: now });
    assert.equal(writes[1].data.providerOrderStatus, "refunded");
  });

  it("reivindica órfãos novos e stale, descartando corrida perdida", async () => {
    let update = 0;
    const rows = [
      { id: "new", status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION, refundAttemptCount: 0 },
      { id: "stale", status: CaktoOrphanPaymentStatus.PROCESSING, refundAttemptCount: 2 },
    ];
    const repository = new BillingRepository({ caktoOrphanPayment: {
      findMany: async ({ take }: any) => { assert.equal(take, 25); return rows; },
      updateMany: async () => ({ count: update++ }),
    } } as never);
    const claimed = await repository.claimDueOrphanPayments({ now, staleBefore, limit: 99 });
    assert.equal(claimed.length, 1);
    assert.equal(claimed[0]?.id, "stale");
    assert.equal(claimed[0]?.refundAttemptCount, 3);
  });

  it("consulta payload e delega atualizações do órfão", async () => {
    const writes: any[] = [];
    let event: any = { payload: { id: 1 } };
    const model = {
      findUnique: async () => event,
      update: async (args: any) => writes.push(args),
      updateMany: async (args: any) => writes.push(args),
    };
    const repository = new BillingRepository({ caktoWebhookEvent: model, caktoOrphanPayment: model } as never);
    assert.deepEqual(await repository.findWebhookPayload("e"), { id: 1 });
    event = null;
    assert.equal(await repository.findWebhookPayload("e"), null);
    await repository.updateOrphanProviderDetails("o", { offerId: "offer" });
    await repository.markOrphanRecurrenceCanceled("o", now);
    await repository.markOrphanRefundRequested("o", now);
    await repository.markOrphanRefunded("o", now);
    await repository.rescheduleOrphanPayment({ id: "o", nextAttemptAt: now, error: "x", manualReview: false });
    await repository.rescheduleOrphanPayment({ id: "o", nextAttemptAt: now, error: "x", manualReview: true });
    assert.equal(writes.length, 6);
  });

  it("resolve órfão somente após claim atômico", async () => {
    let count = 0;
    let subscriptions = 0;
    const tx = {
      caktoOrphanPayment: { updateMany: async () => ({ count }) },
      userSubscription: { update: async () => { subscriptions += 1; } },
    };
    const repository = new BillingRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    assert.equal(await repository.resolveOrphanPayment({ orphanId: "o", subscriptionId: "s", mutation: { status: SubscriptionStatus.ACTIVE }, resolvedAt: now }), false);
    count = 1;
    assert.equal(await repository.resolveOrphanPayment({ orphanId: "o", subscriptionId: "s", mutation: { status: SubscriptionStatus.ACTIVE }, resolvedAt: now }), true);
    assert.equal(subscriptions, 1);
  });

  it("monta visão administrativa, contagens e CRUD de afiliados", async () => {
    let countRead = 0;
    const whereClauses: unknown[] = [];
    const subscription = {
      findMany: async () => [{ id: "s" }],
      count: async ({ where }: { where: unknown }) => { whereClauses.push(where); return ++countRead; },
      groupBy: async () => [{ status: SubscriptionStatus.ACTIVE, _count: { _all: 3 } }],
    };
    const orphan = {
      findMany: async () => [{ id: "o" }],
      groupBy: async () => [{ status: CaktoOrphanPaymentStatus.REFUNDED, _count: { _all: 2 } }],
    };
    const affiliate = {
      findMany: async () => [{ id: "a" }], create: async ({ data }: any) => data,
      update: async ({ data }: any) => data,
    };
    const repository = new BillingRepository({ userSubscription: subscription, caktoOrphanPayment: orphan, affiliateCode: affiliate } as never);
    const result = await repository.getAdminBilling({
      page: 2, pageSize: 10, search: "user", status: SubscriptionStatus.ACTIVE,
      plan: "SCALE" as never, billingInterval: "MONTHLY" as never, accessSource: "MANUAL",
    }, now, true, false);
    assert.deepEqual(result.statusCounts, [{ status: SubscriptionStatus.ACTIVE, count: 3 }]);
    assert.deepEqual(result.orphanStatusCounts, [{ status: CaktoOrphanPaymentStatus.REFUNDED, count: 2 }]);
    assert.equal(JSON.stringify(whereClauses[1]).includes('"freePlanEligible":null'), true);
    await repository.getAdminBilling({ page: 1, pageSize: 20 }, now, true, false);
    await repository.getAdminBilling({ page: 1, pageSize: 20, accessSource: "FREE" }, now, true, true);
    assert.match(JSON.stringify(whereClauses[6]), /"NOT":/);
    assert.match(JSON.stringify(whereClauses[6]), /"trialEndsAt"/);
    assert.deepEqual(whereClauses[7], {});
    await repository.getAdminBilling({ page: 1, pageSize: 20, accessSource: "FREE" }, now, false, false);
    assert.deepEqual(whereClauses[9], { id: { in: [] } });
    assert.deepEqual(whereClauses[10], {});
    assert.equal((await repository.listAffiliateCodes()).length, 1);
    assert.equal((await repository.createAffiliateCode({ code: "A", affiliateEmail: "a@x", caktoAffiliateCode: "cakto", active: true })).code, "A");
    assert.equal((await repository.updateAffiliateCode("a", { active: false })).active, false);
  });

  it("pagina webhooks e limita a leitura aos metadados de diagnóstico", async () => {
    const requests: any[] = [];
    const repository = new BillingRepository({
      caktoWebhookEvent: { findMany: async (input: unknown) => { requests.push(input); return []; } },
    } as never);
    const input = { page: 2, pageSize: 25, from: now, staleBefore: now, reference: "order-1" };
    await repository.listAdminCaktoWebhooks({ ...input, status: "incidents" });
    assert.equal(requests[0].skip, 25);
    assert.equal(requests[0].take, 26);
    assert.deepEqual(requests[0].where.createdAt, { gte: now });
    assert.equal(requests[0].select.payload, undefined);
    assert.deepEqual(requests[0].where.AND[0].OR[0], { processingStatus: { in: ["failed", "manual_review"] } });
    assert.deepEqual(requests[0].where.AND[1].OR, [
      { id: "order-1" }, { orderId: "order-1" }, { subscriptionId: "order-1" },
    ]);
    await repository.listAdminCaktoWebhooks({ ...input, status: "all", reference: undefined });
    await repository.listAdminCaktoWebhooks({ ...input, status: "processed", reference: undefined });
    assert.deepEqual(requests[1].where.AND, []);
    assert.deepEqual(requests[2].where.AND, [{ processingStatus: "processed" }]);
  });
});
