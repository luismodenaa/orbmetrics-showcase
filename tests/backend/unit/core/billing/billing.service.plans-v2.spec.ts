import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BillingInterval, BillingPlan, SubscriptionStatus } from "@prisma/client";
import { BillingService } from "@orbmetrics/core/billing/billing.service";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";

const NOW = new Date("2026-11-11T15:00:00.000Z");
const PAID_MODE = new Date("2026-10-01T00:00:00.000Z");
const V2_ACTIVATION = new Date("2026-11-01T00:00:00.000Z");

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "subscription-1",
    userId: "user-1",
    plan: BillingPlan.START,
    billingInterval: BillingInterval.MONTHLY,
    status: SubscriptionStatus.TRIALING,
    trialStartedAt: new Date("2026-09-01T00:00:00.000Z"),
    trialEndsAt: new Date("2026-09-16T00:00:00.000Z"),
    accessEndsAt: null,
    affiliateCodeId: null,
    pricingTermsVersion: null,
    freePlanEligible: null,
    manualAccess: null,
    checkoutReference: null,
    caktoSubscriptionId: null,
    caktoLastOrderId: null,
    canceledAt: null,
    lastPaymentAt: null,
    ...overrides,
  } as any;
}

type Repo = Record<string, (...args: any[]) => unknown>;

function createService(
  repository: Repo,
  gateway: Record<string, unknown> = { isConfigured: () => false },
  orderQuota: Record<string, unknown> = {
    getUsage: async () => ({ used: 0, ready: false }),
    hasCompletedCurrentBackfill: async () => true,
  },
) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const repo = new Proxy(repository, {
    get(source, property: string) {
      if (property === "then") return undefined;
      return (...args: unknown[]) => {
        calls.push({ method: property, args });
        if (!(property in source)) throw new Error(`Método não configurado: ${property}`);
        return Promise.resolve(source[property](...args));
      };
    },
  });
  const service = new BillingService(
    repo as never,
    gateway as never,
    { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
    { reconcileBillingAccess: async () => ({}) } as never,
    orderQuota as never,
  );
  return { service, calls };
}

const paidMode = () => ({ paidModeActivatedAt: PAID_MODE, plansV2ActivatedAt: null });
const freeActive = () => ({ paidModeActivatedAt: PAID_MODE, plansV2ActivatedAt: V2_ACTIVATION });

describe("BillingService | contrato de acesso dos planos v2", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
  afterEach(() => mock.timers.reset());

  it("antes da ativação, legado depois do trial continua bloqueado e a coleta é suspensa", async () => {
    const { service } = createService({
      getBillingConfiguration: paidMode,
      findSubscriptionByUserId: () => subscription(),
    });
    const access = await service.getAccess("user-1");
    assert.equal(access.allowed, false);
    assert.equal(access.collectionAllowed, false);
    assert.equal(access.productAccessAllowed, false);
    assert.equal(access.termsVersion, "LEGACY");
    assert.equal(access.entitlementSource, null);
    assert.equal(access.status, SubscriptionStatus.EXPIRED);
    assert.equal(access.orderQuota.limit, null);
    assert.equal(access.orderQuota.metering, "NOT_ACTIVE");
  });

  it("elegível ao Free depois do trial vira Free: direito e coleta mantidos, cota de 50 e produto indisponível enquanto a medição não está pronta", async () => {
    const { service } = createService({
      getBillingConfiguration: freeActive,
      findSubscriptionByUserId: () => subscription({ pricingTermsVersion: "V2", freePlanEligible: true }),
    });
    const access = await service.getAccess("user-1");
    assert.equal(access.allowed, true);
    assert.equal(access.collectionAllowed, true);
    // Medição incompleta não prova consumo: o produto fica indisponível de forma transitória, nunca liberado.
    assert.equal(access.productAccessAllowed, false);
    assert.equal(access.entitlementSource, "FREE");
    assert.equal(access.accessPlan, "FREE");
    assert.equal(access.plan, BillingPlan.START);
    assert.equal(access.termsVersion, "V2");
    assert.equal(access.daysRemaining, 0);
    assert.equal(access.accessFeatures.includes(BILLING_FEATURES.FINANCIAL_DRE), true);
    assert.equal(access.orderQuota.limit, 50);
    assert.equal(access.orderQuota.used, null);
    assert.equal(access.orderQuota.metering, "NOT_READY");
    assert.equal(access.orderQuota.blocked, false);
    assert.equal(access.orderQuota.unavailable, true);
    assert.equal(access.orderQuota.periodKey, "2026-11");
    assert.equal(access.orderQuota.resetsAt.toISOString(), "2026-12-01T03:00:00.000Z");
  });

  it("trial vigente dá Pro nos dois contratos; v2 aplica a cota do Pro e legado não tem cota", async () => {
    for (const [terms, limit] of [[null, null], ["V2", 1500]] as const) {
      const { service } = createService({
        getBillingConfiguration: paidMode,
        findSubscriptionByUserId: () =>
          subscription({ pricingTermsVersion: terms, trialEndsAt: new Date("2026-11-20T00:00:00.000Z") }),
      });
      const access = await service.getAccess("user-1");
      assert.equal(access.entitlementSource, "TRIAL");
      assert.equal(access.accessPlan, "PRO");
      assert.equal(access.orderQuota.limit, limit);
      assert.equal(access.daysRemaining, 9);
    }
  });

  it("pago legado mantém DRE e Curva ABC no Start; pago v2 não", async () => {
    const paid = {
      status: SubscriptionStatus.ACTIVE,
      accessEndsAt: new Date("2026-12-01T00:00:00.000Z"),
    };
    const legacy = await createService({
      getBillingConfiguration: paidMode,
      findSubscriptionByUserId: () => subscription({ ...paid }),
    }).service.getAccess("user-1");
    const v2 = await createService({
      getBillingConfiguration: paidMode,
      findSubscriptionByUserId: () => subscription({ ...paid, pricingTermsVersion: "V2" }),
    }).service.getAccess("user-1");
    for (const access of [legacy, v2]) {
      assert.equal(access.accessPlan, "START");
      assert.equal(access.entitlementSource, "CAKTO");
      assert.equal(access.accessFeatures.includes(BILLING_FEATURES.ADS_BASIC), true);
      assert.equal(access.accessFeatures.includes(BILLING_FEATURES.FREIGHT_MANAGEMENT), false);
    }
    assert.equal(legacy.accessFeatures.includes(BILLING_FEATURES.FINANCIAL_DRE), true);
    assert.equal(legacy.accessFeatures.includes(BILLING_FEATURES.SALES_ABC_CURVE), true);
    assert.equal(v2.accessFeatures.includes(BILLING_FEATURES.FINANCIAL_DRE), false);
    assert.equal(v2.accessFeatures.includes(BILLING_FEATURES.SALES_ABC_CURVE), false);
    assert.equal(legacy.orderQuota.limit, null);
    assert.equal(v2.orderQuota.limit, 200);
  });

  it("cortesia manual prevalece e pago cancelado dentro do período segue valendo", async () => {
    const manual = await createService({
      getBillingConfiguration: paidMode,
      findSubscriptionByUserId: () =>
        subscription({
          pricingTermsVersion: "V2",
          manualAccess: {
            plan: BillingPlan.SCALE,
            grantedAt: NOW,
            endsAt: null,
            revokedAt: null,
          },
        }),
    }).service.getAccess("user-1");
    assert.equal(manual.entitlementSource, "MANUAL");
    assert.equal(manual.accessPlan, "SCALE");
    assert.equal(manual.manualAccess?.permanent, true);
    assert.equal(manual.orderQuota.limit, null);

    const canceled = await createService({
      getBillingConfiguration: paidMode,
      findSubscriptionByUserId: () =>
        subscription({
          status: SubscriptionStatus.CANCELED,
          plan: BillingPlan.PRO,
          accessEndsAt: new Date("2026-11-21T00:00:00.000Z"),
        }),
    }).service.getAccess("user-1");
    assert.equal(canceled.allowed, true);
    assert.equal(canceled.entitlementSource, "CAKTO");
    assert.equal(canceled.daysRemaining, 10);
  });

  it("após ativação, conta antiga sem acesso pago vigente cai no Free sem mudar os termos do contrato", async () => {
    for (const pricingTermsVersion of [null, "V2"]) {
      for (const status of [SubscriptionStatus.EXPIRED, SubscriptionStatus.PAST_DUE, SubscriptionStatus.CANCELED, SubscriptionStatus.REFUNDED]) {
        const { service } = createService({
          getBillingConfiguration: freeActive,
          findSubscriptionByUserId: () => subscription({
            pricingTermsVersion,
            status,
            accessEndsAt: new Date("2026-10-30T00:00:00.000Z"),
          }),
        }, undefined, { getUsage: async () => ({ used: 10, ready: true }) });
        const access = await service.getAccess("user-1");
        assert.equal(access.allowed, true, status);
        assert.equal(access.collectionAllowed, true);
        assert.equal(access.productAccessAllowed, true);
        assert.equal(access.entitlementSource, "FREE");
        assert.equal(access.orderQuota.limit, 50);
        assert.equal(access.termsVersion, pricingTermsVersion ?? "LEGACY");
      }
    }
  });

  it("uma API em modo pago detecta o Free após a ativação persistida sem reiniciar", async () => {
    let configuration = paidMode();
    const { service } = createService({
      getBillingConfiguration: () => configuration,
      findSubscriptionByUserId: () => subscription(),
    });
    assert.equal((await service.getAccess("user-1")).allowed, false);
    configuration = freeActive();
    mock.timers.setTime(NOW.getTime() + 15_001);
    const updated = await service.getAccess("user-1");
    assert.equal(updated.entitlementSource, "FREE");
    assert.equal(updated.orderQuota.limit, 50);
  });

  it("cota real: até o limite é permitido, o seguinte bloqueia o produto e a coleta continua (Free 50/51)", async () => {
    const reads: string[] = [];
    for (const [used, blocked] of [[50, false], [51, true]] as const) {
      const { service } = createService(
        {
          getBillingConfiguration: freeActive,
          findSubscriptionByUserId: () => subscription(),
        },
        { isConfigured: () => false },
        {
          getUsage: async (ownerId: string, at: Date) => {
            reads.push(`${ownerId}:${at.toISOString()}`);
            return { used, ready: true };
          },
        },
      );
      const access = await service.getAccess("user-1");
      assert.equal(access.orderQuota.metering, "ACTIVE");
      assert.equal(access.orderQuota.used, used);
      assert.equal(access.orderQuota.blocked, blocked);
      assert.equal(access.productAccessAllowed, !blocked);
      assert.equal(access.allowed, true);
      assert.equal(access.collectionAllowed, true);
      assert.equal(access.entitlementSource, "FREE");
    }
    assert.deepEqual(reads, [`user-1:${NOW.toISOString()}`, `user-1:${NOW.toISOString()}`]);
  });

  it("Start 200/201 e Pro 1.500/1.501 bloqueiam só os contratos v2; legado e Scale nunca consultam a medição", async () => {
    const paid = { status: SubscriptionStatus.ACTIVE, accessEndsAt: new Date("2026-12-01T00:00:00.000Z") };
    for (const [plan, limit] of [[BillingPlan.START, 200], [BillingPlan.PRO, 1500]] as const) {
      for (const [used, blocked] of [[limit, false], [limit + 1, true]] as const) {
        const { service } = createService(
          { getBillingConfiguration: paidMode, findSubscriptionByUserId: () => subscription({ ...paid, plan, pricingTermsVersion: "V2" }) },
          { isConfigured: () => false },
          { getUsage: async () => ({ used, ready: true }) },
        );
        const access = await service.getAccess("user-1");
        assert.equal(access.orderQuota.limit, limit);
        assert.equal(access.orderQuota.blocked, blocked, `${plan} ${used}`);
      }
    }
    let reads = 0;
    const counting = { getUsage: async () => { reads += 1; return { used: 999_999, ready: true }; } };
    for (const overrides of [
      { ...paid, plan: BillingPlan.START },
      { ...paid, plan: BillingPlan.SCALE, pricingTermsVersion: "V2" },
    ]) {
      const { service } = createService(
        { getBillingConfiguration: paidMode, findSubscriptionByUserId: () => subscription(overrides) },
        { isConfigured: () => false },
        counting,
      );
      const access = await service.getAccess("user-1");
      assert.equal(access.orderQuota.blocked, false);
      assert.equal(access.productAccessAllowed, true);
    }
    assert.equal(reads, 0);
  });

  it("erro ao ler a medição propaga e nunca libera o acesso (falha fechada)", async () => {
    const { service } = createService(
      {
        getBillingConfiguration: freeActive,
        findSubscriptionByUserId: () => subscription({ pricingTermsVersion: "V2", freePlanEligible: true }),
      },
      { isConfigured: () => false },
      { getUsage: async () => { throw new Error("banco indisponível"); } },
    );
    await assert.rejects(service.getAccess("user-1"), /banco indisponível/);
  });

  it("modo BETA continua liberando Pro para todos, sem Free e sem cota", async () => {
    for (const terms of [null, "V2"]) {
      const { service } = createService({
        getBillingConfiguration: () => ({ paidModeActivatedAt: null, plansV2ActivatedAt: V2_ACTIVATION }),
        findSubscriptionByUserId: () => subscription({ pricingTermsVersion: terms }),
      });
      const access = await service.getAccess("user-1");
      assert.equal(access.billingMode, "BETA");
      assert.equal(access.allowed, true);
      assert.equal(access.collectionAllowed, true);
      assert.equal(access.accessPlan, "PRO");
      assert.equal(access.entitlementSource, null);
      assert.equal(access.orderQuota.limit, null);
    }
  });
});

describe("BillingService | ativação e classificação dos termos v2", () => {
  const original = process.env.BILLING_ACTIVATE_PLANS_V2;
  const originalPaid = process.env.BILLING_ACTIVATE_PAID_MODE;
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
  afterEach(() => {
    mock.timers.reset();
    if (original === undefined) delete process.env.BILLING_ACTIVATE_PLANS_V2;
    else process.env.BILLING_ACTIVATE_PLANS_V2 = original;
    if (originalPaid === undefined) delete process.env.BILLING_ACTIVATE_PAID_MODE;
    else process.env.BILLING_ACTIVATE_PAID_MODE = originalPaid;
  });

  it("sem a variável, nada é ativado nem gravado", async () => {
    delete process.env.BILLING_ACTIVATE_PLANS_V2;
    const { service, calls } = createService({});
    await service.activatePlansV2IfRequested();
    assert.deepEqual(calls, []);
    process.env.BILLING_ACTIVATE_PLANS_V2 = "false";
    await service.activatePlansV2IfRequested();
    assert.deepEqual(calls, []);
  });

  it("com a variável true grava a ativação uma vez; repetir é idempotente e rejeita valor inválido", async () => {
    process.env.BILLING_ACTIVATE_PLANS_V2 = "true";
    let activations = 0;
    const { service, calls } = createService({
      getBillingConfiguration: () => ({ ...paidMode(), plansV2ActivatedAt: activations ? V2_ACTIVATION : null }),
      activatePlansV2: () => {
        activations += 1;
        return { configuration: { plansV2ActivatedAt: V2_ACTIVATION }, activatedNow: activations === 1 };
      },
    });
    await service.activatePlansV2IfRequested();
    await service.activatePlansV2IfRequested();
    const writes = calls.filter((call) => call.method === "activatePlansV2");
    assert.equal(writes.length, 1);
    assert.deepEqual((writes[0].args[0] as { activatedAt: Date }).activatedAt, NOW);

    process.env.BILLING_ACTIVATE_PLANS_V2 = "talvez";
    await assert.rejects(service.activatePlansV2IfRequested(), /BILLING_ACTIVATE_PLANS_V2 deve ser true ou false/);
  });

  it("a inicialização aciona a ativação dos termos v2 junto com a do modo pago", async () => {
    delete process.env.BILLING_ACTIVATE_PAID_MODE;
    process.env.BILLING_ACTIVATE_PLANS_V2 = "true";
    const { service, calls } = createService({
      getBillingConfiguration: paidMode,
      activatePlansV2: () => ({ configuration: {}, activatedNow: true }),
    });
    await service.onModuleInit();
    assert.equal(calls.some((call) => call.method === "activatePlansV2"), true);
  });

  it("mantém a oferta fechada até modo pago, backfill concluído e ativação persistida", async () => {
    process.env.BILLING_ACTIVATE_PLANS_V2 = "true";
    let configuration = { paidModeActivatedAt: null as Date | null, plansV2ActivatedAt: null as Date | null };
    const { service, calls } = createService({ getBillingConfiguration: () => configuration }, {}, {
      hasCompletedCurrentBackfill: async () => false,
    });
    await service.activatePlansV2IfRequested();
    assert.deepEqual(await service.getPublicOffer(), { plansV2Available: false });
    configuration = { ...configuration, paidModeActivatedAt: PAID_MODE };
    await service.activatePlansV2IfRequested();
    assert.deepEqual(await service.getPublicOffer(), { plansV2Available: false });
    assert.equal(calls.some((call) => call.method === "activatePlansV2"), false);
    configuration = { ...configuration, plansV2ActivatedAt: V2_ACTIVATION };
    assert.deepEqual(await service.getPublicOffer(), { plansV2Available: true });
  });

  it("cadastro novo lê a ativação do banco: antes é legado (nulo), depois é v2, sem cache da instância", async () => {
    let configuration: { plansV2ActivatedAt: Date | null } | null = null;
    const { service, calls } = createService({
      getBillingConfiguration: () => configuration,
      findAffiliateByCode: () => null,
    });
    const before = await service.prepareTrial({ plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY });
    assert.equal(before.pricingTermsVersion, null);
    assert.equal(before.freePlanEligible, null);
    assert.equal(before.trialEndsAt.toISOString(), "2026-11-26T15:00:00.000Z");
    configuration = { plansV2ActivatedAt: V2_ACTIVATION };
    const after = await service.prepareTrial({ plan: BillingPlan.START, billingInterval: BillingInterval.ANNUAL });
    assert.equal(after.pricingTermsVersion, "V2");
    assert.equal(after.freePlanEligible, true);
    assert.equal(after.status, SubscriptionStatus.EXPIRED);
    assert.deepEqual(after.trialEndsAt, after.trialStartedAt);
    assert.equal(after.plan, BillingPlan.START);
    assert.equal(calls.filter((call) => call.method === "getBillingConfiguration").length, 2);
  });
});

describe("BillingService | criação tardia da assinatura após a ativação", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
  afterEach(() => mock.timers.reset());

  async function startTrialFor(userCreatedAt: Date | null, activatedAt: Date | null) {
    let ensured: Record<string, unknown> | undefined;
    const { service } = createService({
      getBillingConfiguration: () => ({ plansV2ActivatedAt: activatedAt }),
      findAffiliateByCode: () => null,
      findUserCreatedAt: () => userCreatedAt,
      ensureTrial: (input: Record<string, unknown>) => {
        ensured = input;
      },
    });
    await service.startTrial({ userId: "user-1", plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY });
    assert.ok(ensured);
    return ensured;
  }

  it("usuário antigo com assinatura criada após a ativação começa sem trial", async () => {
    const input = await startTrialFor(new Date("2026-09-01T00:00:00.000Z"), V2_ACTIVATION);
    assert.equal(input.freePlanEligible, null);
    assert.equal(input.pricingTermsVersion, "V2");
    assert.equal(input.status, SubscriptionStatus.EXPIRED);
    assert.deepEqual(input.trialEndsAt, input.trialStartedAt);
  });

  it("registra a coorte dos usuários criados após a ativação, quando a data é conhecida", async () => {
    assert.equal((await startTrialFor(new Date("2026-11-05T00:00:00.000Z"), V2_ACTIVATION)).freePlanEligible, true);
    assert.equal((await startTrialFor(new Date("2026-11-05T00:00:00.000Z"), null)).freePlanEligible, null);
    assert.equal((await startTrialFor(null, V2_ACTIVATION)).freePlanEligible, null);
  });
});

describe("BillingService | migração do contrato legado na compra", () => {
  const originalProOffer = process.env.CAKTO_OFFER_PRO_ID;
  const originalSecret = process.env.CAKTO_WEBHOOK_SECRET;
  beforeEach(() => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_OFFER_PRO_ID = "offer-pro";
  });
  afterEach(() => {
    mock.timers.reset();
    if (originalProOffer === undefined) delete process.env.CAKTO_OFFER_PRO_ID;
    else process.env.CAKTO_OFFER_PRO_ID = originalProOffer;
    if (originalSecret === undefined) delete process.env.CAKTO_WEBHOOK_SECRET;
    else process.env.CAKTO_WEBHOOK_SECRET = originalSecret;
  });

  async function deliver(eventType: string, current: Record<string, unknown>, activated: Date | null, data: Record<string, unknown> = {}) {
    let mutation: Record<string, unknown> | undefined;
    const event = {
      id: "event-1",
      externalEventKey: `${eventType}:event-1`,
      eventType,
      orderId: "order-1",
      subscriptionId: "cakto-sub-1",
      payload: {
        event: eventType,
        data: {
          id: "order-1",
          sck: "orb_checkout-1",
          subscription: "cakto-sub-1",
          paidAt: NOW.toISOString(),
          ...data,
        },
      },
      processingStatus: "processing",
      processingAttemptCount: 1,
    };
    const { service } = createService({
      getBillingConfiguration: () => ({ paidModeActivatedAt: PAID_MODE, plansV2ActivatedAt: activated }),
      claimPendingWebhookEvents: () => [event],
      findWebhookSubscriptionCandidates: () => ({
        byCheckoutReference: subscription({ checkoutReference: "orb_checkout-1", ...current }),
        byCaktoSubscriptionId: null,
        byCustomerEmail: [],
      }),
      applyWebhookMutation: (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: () => undefined,
      expireSubscriptions: () => ({ expiredSubscriptions: 0, pastDueSubscriptions: 0 }),
    });
    await service.processPendingCaktoWebhooks();
    assert.ok(mutation, "a mutação deveria ter sido aplicada");
    return mutation;
  }

  it("primeira compra de um contrato legado, depois da ativação, passa para os termos v2", async () => {
    const mutation = await deliver("purchase_approved", { pricingTermsVersion: null }, V2_ACTIVATION);
    assert.equal(mutation.pricingTermsVersion, "V2");
    assert.equal(mutation.status, SubscriptionStatus.ACTIVE);
  });

  it("antes da ativação, o mesmo evento mantém o contrato legado", async () => {
    const mutation = await deliver("purchase_approved", { pricingTermsVersion: null }, null);
    assert.equal("pricingTermsVersion" in mutation, false);
  });

  it("pagamento anterior ao corte mantém os termos mesmo quando o worker recebe depois", async () => {
    const mutation = await deliver("purchase_approved", { pricingTermsVersion: null }, V2_ACTIVATION, {
      paidAt: new Date(V2_ACTIVATION.getTime() - 1).toISOString(),
    });
    assert.equal(mutation.status, SubscriptionStatus.ACTIVE);
    assert.equal("pricingTermsVersion" in mutation, false);
  });

  it("renovação igual não migra; renovação com oferta de outro plano migra", async () => {
    const paid = {
      status: SubscriptionStatus.ACTIVE,
      plan: BillingPlan.START,
      accessEndsAt: new Date("2026-11-12T00:00:00.000Z"),
      lastPaymentAt: new Date("2026-10-12T00:00:00.000Z"),
    };
    const same = await deliver("subscription_renewed", paid, V2_ACTIVATION);
    assert.equal("pricingTermsVersion" in same, false);
    const upgraded = await deliver("subscription_renewed", paid, V2_ACTIVATION, { offer: { id: "offer-pro" } });
    assert.equal(upgraded.plan, BillingPlan.PRO);
    assert.equal(upgraded.pricingTermsVersion, "V2");
  });

  it("contrato já v2 não é regravado", async () => {
    const mutation = await deliver("purchase_approved", { pricingTermsVersion: "V2" }, V2_ACTIVATION);
    assert.equal("pricingTermsVersion" in mutation, false);
  });

  it("troca de plano persiste a versão da oferta e a recupera depois de falha na Cakto", async () => {
    for (const activation of [null, V2_ACTIVATION]) {
      let plansV2ActivatedAt = activation;
      let payload: Record<string, unknown> = {};
      let mutation: Record<string, unknown> = {};
      let providerCalls = 0;
      const current = subscription({
        status: SubscriptionStatus.ACTIVE,
        caktoSubscriptionId: "cakto-sub-1",
        providerSyncAttemptCount: 1,
      });
      const claim = () => ({ ...current, pendingProviderOperation: "change_plan", pendingProviderPayload: payload });
      const { service } = createService({
        getBillingConfiguration: () => ({ ...paidMode(), plansV2ActivatedAt }),
        findForCheckout: () => current,
        scheduleProviderOperation: (operation: { payload: Record<string, unknown> }) => {
          payload = operation.payload;
          return true;
        },
        claimProviderOperation: claim,
        claimDueProviderOperations: () => [claim()],
        rescheduleProviderOperation: () => undefined,
        completeProviderOperation: (operation: { mutation: Record<string, unknown> }) => {
          mutation = operation.mutation;
          return true;
        },
      }, {
        changePlan: () => {
          providerCalls += 1;
          if (providerCalls === 1) throw new Error("Cakto indisponível");
        },
      });
      await assert.rejects(service.changePlan({ userId: "user-1", plan: BillingPlan.PRO }), /Cakto indisponível/);
      assert.equal(payload.pricingTermsVersion, activation ? "V2" : undefined);
      plansV2ActivatedAt = V2_ACTIVATION;
      assert.equal((await service.processPendingProviderOperations()).completed, 1);
      assert.equal(mutation.plan, BillingPlan.PRO);
      assert.equal(mutation.pricingTermsVersion, activation ? "V2" : undefined);
      const renewed = await deliver("subscription_renewed", { ...current, ...mutation }, V2_ACTIVATION, {
        offer: { id: "offer-pro" },
      });
      assert.equal(renewed.plan, BillingPlan.PRO);
      assert.equal("pricingTermsVersion" in renewed, false);
    }
  });
});

describe("BillingService | migração de termos ao reconciliar pagamento órfão", () => {
  const originalAutoRefund = process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS;
  beforeEach(() => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = "true";
  });
  afterEach(() => {
    mock.timers.reset();
    if (originalAutoRefund === undefined) delete process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS;
    else process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = originalAutoRefund;
  });

  async function reconcile(activated: Date | null) {
    let resolvedMutation: Record<string, unknown> | undefined;
    const orphan = {
      id: "orphan-1",
      orderId: "order-orphan-1",
      webhookEventKey: "purchase_approved:order-orphan-1",
      eventType: "purchase_approved",
      caktoSubscriptionId: "cakto-sub-1",
      checkoutReference: null,
      customerName: null,
      customerEmail: null,
      offerId: null,
      amount: "49.90",
      paymentMethod: "pix",
      paidAt: NOW,
      status: "PROCESSING",
      providerOrderStatus: null,
      refundEligibleAt: NOW,
      refundAttemptCount: 1,
      lastRefundAttemptAt: NOW,
      recurrenceCanceledAt: null,
      refundRequestedAt: null,
      refundedAt: null,
      resolvedAt: null,
      lastError: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const { service } = createService(
      {
        getBillingConfiguration: () => ({ paidModeActivatedAt: PAID_MODE, plansV2ActivatedAt: activated }),
        claimDueOrphanPayments: () => [orphan],
        findWebhookSubscriptionCandidates: () => ({
          byCheckoutReference: null,
          byCaktoSubscriptionId: subscription({ caktoSubscriptionId: "cakto-sub-1" }),
          byCustomerEmail: [],
        }),
        findWebhookPayload: () => ({
          event: "purchase_approved",
          data: { id: "order-orphan-1", subscription: "cakto-sub-1", paidAt: NOW.toISOString() },
        }),
        resolveOrphanPayment: (input: { mutation: Record<string, unknown> }) => {
          resolvedMutation = input.mutation;
          return true;
        },
        expireSubscriptions: () => ({ expiredSubscriptions: 0, pastDueSubscriptions: 0 }),
        updateOrphanProviderDetails: () => undefined,
      },
      {
        isConfigured: () => true,
        retrieveOrder: () => ({
          id: orphan.orderId,
          status: "paid",
          amount: orphan.amount,
          paymentMethod: orphan.paymentMethod,
          paidAt: NOW.toISOString(),
          refundedAt: null,
          subscriptionId: orphan.caktoSubscriptionId,
          checkoutReference: null,
          customerName: null,
          customerEmail: null,
          offerId: null,
        }),
      },
    );
    await service.processPendingOrphanRefunds();
    assert.ok(resolvedMutation, "o pagamento órfão deveria ter sido reconciliado");
    return resolvedMutation;
  }

  it("o primeiro pagamento reconciliado de um contrato legado, depois da ativação, passa para os termos v2", async () => {
    const mutation = await reconcile(V2_ACTIVATION);
    assert.equal(mutation.pricingTermsVersion, "V2");
    assert.equal(mutation.status, SubscriptionStatus.ACTIVE);
  });

  it("antes da ativação, o pagamento reconciliado mantém o contrato legado", async () => {
    const mutation = await reconcile(null);
    assert.equal("pricingTermsVersion" in mutation, false);
  });
});
