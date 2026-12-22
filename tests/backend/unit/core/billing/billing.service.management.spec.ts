import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  BillingInterval,
  BillingPlan,
  CaktoOrphanPaymentStatus,
  Prisma,
  SubscriptionStatus,
  SystemRole,
} from "@prisma/client";
import { BillingService } from "@orbmetrics/core/billing/billing.service";

const now = new Date("2026-08-21T12:00:00.000Z");

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "subscription-1", userId: "user-1", plan: BillingPlan.PRO,
    billingInterval: BillingInterval.MONTHLY, status: SubscriptionStatus.ACTIVE,
    trialStartedAt: new Date("2026-08-01T00:00:00.000Z"),
    trialEndsAt: new Date("2026-08-16T00:00:00.000Z"),
    accessEndsAt: new Date("2026-09-21T00:00:00.000Z"), affiliateCodeId: null,
    affiliateCode: { code: "PARTNER" }, checkoutReference: "checkout-1",
    caktoSubscriptionId: "cakto-sub-1", caktoCustomerEmail: "user@example.com",
    caktoLastOrderId: "order-1", paymentMethod: "credit_card", lastPaymentAt: now,
    canceledAt: null, pendingProviderOperation: null, pendingProviderPayload: null,
    manualAccess: null,
    providerSyncAttemptCount: 0, providerSyncStartedAt: null,
    providerSyncNextAttemptAt: null, providerSyncError: null,
    createdAt: new Date("2026-08-01T00:00:00.000Z"), updatedAt: now,
    user: { name: "User", email: "user@example.com", createdAt: new Date("2026-07-01T00:00:00.000Z") },
    ...overrides,
  } as any;
}

function manualAccess(overrides: Record<string, unknown> = {}) {
  return {
    id: "manual-1",
    userId: "user-1",
    plan: BillingPlan.PRO,
    grantedAt: now,
    endsAt: new Date("2030-01-01T00:00:00.000Z"),
    reason: "Parceria institucional",
    grantedByAdminId: "admin-1",
    revokedAt: null,
    revokedByAdminId: null,
    revokeReason: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as any;
}

function createHarness(options: {
  repository?: Record<string, (...args: any[]) => unknown>;
  gateway?: Record<string, (...args: any[]) => unknown>;
  marketplace?: Record<string, (...args: any[]) => unknown>;
  lock?: Record<string, (...args: any[]) => unknown>;
  quota?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const proxy = (target: string, methods: Record<string, (...args: any[]) => unknown>) => new Proxy(methods, {
    get(source, property: string) {
      if (property === "then") return undefined;
      return (...args: unknown[]) => {
        calls.push({ target, method: property, args });
        if (!(property in source)) throw new Error(`Método não configurado: ${target}.${property}`);
        return Promise.resolve(source[property](...args));
      };
    },
  });
  const repository = proxy("repository", {
    getBillingConfiguration: () => ({ paidModeActivatedAt: new Date("2026-07-01T00:00:00.000Z") }),
    expireSubscriptions: () => ({ expiredSubscriptions: 0, pastDueSubscriptions: 0 }),
    findForCheckout: () => subscription(),
    scheduleProviderOperation: () => true,
    claimProviderOperation: () => subscription({ pendingProviderOperation: "change_payment_method", pendingProviderPayload: { providerSubscriptionId: "cakto-sub-1", paymentMethod: "pix" }, providerSyncAttemptCount: 1 }),
    completeProviderOperation: () => true,
    getAdminBilling: () => ({ subscriptions: [], orphanPayments: [], total: 0, statusCounts: [], orphanStatusCounts: [], entitledCount: 0, paidCount: 0 }),
    listAffiliateCodes: () => [],
    createAffiliateCode: (input: unknown) => input,
    updateAffiliateCode: (_id: string, input: unknown) => input,
    deleteAffiliateCode: () => undefined,
    ...options.repository,
  });
  const gateway = proxy("gateway", {
    isConfigured: () => true,
    retrieveSubscription: () => ({ paymentMethod: "credit_card" }),
    listBillingCycles: () => [{ id: "cycle-1" }],
    changePaymentMethod: () => undefined,
    ...options.gateway,
  });
  const service = new BillingService(
    repository as never,
    gateway as never,
    proxy("lock", {
      runExclusive: async (
        _key: string,
        operation: () => Promise<unknown>,
      ) => operation(),
      ...options.lock,
    }) as never,
    proxy("marketplace", {
      reconcileBillingAccess: () => ({ suspendedAccounts: 0, reactivatedAccounts: 0, reconnectRequiredAccounts: 0 }),
      ...options.marketplace,
    }) as never,
    proxy("quota", {
      getUsage: () => ({ used: 0, ready: false }),
      ...options.quota,
    }) as never,
  );
  return { service, calls };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError("failure", { code, clientVersion: "test" });
}

describe("BillingService | gestão e administração", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now }));
  afterEach(() => mock.timers.reset());

  it("cobre trial sem afiliado e rejeita afiliado inexistente", async () => {
    const plain = createHarness();
    const trial = await plain.service.prepareTrial({
      plan: BillingPlan.START,
      billingInterval: BillingInterval.MONTHLY,
    });
    assert.equal(trial.affiliateCodeId, undefined);
    assert.equal(
      plain.calls.some((call) => call.method === "findAffiliateByCode"),
      false,
    );

    const invalid = createHarness({
      repository: { findAffiliateByCode: () => null },
    });
    await assert.rejects(
      invalid.service.prepareTrial({
        plan: BillingPlan.START,
        billingInterval: BillingInterval.MONTHLY,
        affiliateCode: " missing ",
      }),
      (error) => statusOf(error) === 400,
    );
  });

  it("nega acesso ausente e normaliza assinatura ativa sem vigência", async () => {
    const missing = createHarness({
      repository: { findSubscriptionByUserId: () => null },
    });
    await assert.rejects(
      missing.service.getAccess("missing"),
      (error) => statusOf(error) === 404,
    );

    const internal = createHarness().service as any;
    const access = await internal.accessForSubscription(
      subscription({ accessEndsAt: null }),
      new Date("2026-07-01T00:00:00.000Z"),
    );
    assert.equal(access.allowed, false);
    assert.equal(access.status, SubscriptionStatus.PAST_DUE);
    assert.equal(access.daysRemaining, 0);
  });

  it("distingue entitlement beta, trial e ausência de acesso", async () => {
    const internal = createHarness().service as any;
    const beta = await internal.accessForSubscription(
      subscription({ plan: BillingPlan.SCALE }),
      null,
    );
    assert.equal(beta.entitlementSource, null);
    assert.equal(beta.plan, BillingPlan.SCALE);
    assert.equal(beta.accessPlan, BillingPlan.PRO);

    const trial = await internal.accessForSubscription(
      subscription({
        plan: BillingPlan.START,
        status: SubscriptionStatus.TRIALING,
        trialEndsAt: new Date("2030-01-01T00:00:00.000Z"),
        accessEndsAt: null,
      }),
      new Date("2026-07-01T00:00:00.000Z"),
    );
    assert.equal(trial.entitlementSource, "TRIAL");
    assert.equal(trial.allowed, true);
    assert.equal(trial.plan, BillingPlan.START);
    assert.equal(trial.accessPlan, BillingPlan.PRO);

    const expired = await internal.accessForSubscription(
      subscription({
        status: SubscriptionStatus.EXPIRED,
        accessEndsAt: null,
      }),
      new Date("2026-07-01T00:00:00.000Z"),
    );
    assert.equal(expired.entitlementSource, null);
    assert.equal(expired.allowed, false);
    assert.equal(expired.accessPlan, BillingPlan.PRO);

    const canceledStillActive = await internal.accessForSubscription(
      subscription({
        plan: BillingPlan.START,
        status: SubscriptionStatus.CANCELED,
        accessEndsAt: new Date("2030-08-01T00:00:00.000Z"),
      }),
      new Date("2026-07-01T00:00:00.000Z"),
    );
    assert.equal(canceledStillActive.allowed, true);
    assert.equal(canceledStillActive.entitlementSource, "CAKTO");
    assert.equal(canceledStillActive.accessPlan, BillingPlan.START);
  });

  it("monta overview e opções de checkout configuradas", async () => {
    const previousMonthly = process.env.CAKTO_CHECKOUT_PRO_URL;
    process.env.CAKTO_CHECKOUT_PRO_URL = "https://pay.example/pro";
    const { service } = createHarness();
    try {
      const result = await service.getOverview("user-1");
      assert.equal(result.allowed, true);
      assert.equal(result.affiliateCode, "PARTNER");
      assert.equal(result.checkoutConfigured, true);
      assert.equal(result.checkoutConfiguredOptions.some((option) => option.plan === BillingPlan.PRO && option.billingInterval === BillingInterval.MONTHLY), true);
    } finally {
      if (previousMonthly === undefined) delete process.env.CAKTO_CHECKOUT_PRO_URL;
      else process.env.CAKTO_CHECKOUT_PRO_URL = previousMonthly;
    }
  });

  it("expõe ao usuário apenas o resumo seguro da cortesia", async () => {
    const { service } = createHarness({
      repository: {
        findForCheckout: () => subscription({
          manualAccess: manualAccess({ plan: BillingPlan.SCALE, endsAt: null }),
        }),
      },
    });
    const result = await service.getOverview("user-1");
    assert.equal(result.entitlementSource, "MANUAL");
    assert.equal(result.plan, BillingPlan.PRO);
    assert.equal(result.accessPlan, BillingPlan.SCALE);
    assert.equal(result.manualAccess?.permanent, true);
    assert.equal("reason" in (result.manualAccess as object), false);
  });

  it("concede cortesia temporária ou permanente sem chamar a Cakto", async () => {
    const created: any[] = [];
    const target = subscription({
      status: SubscriptionStatus.CANCELED,
      caktoSubscriptionId: null,
      user: { role: SystemRole.USER, memberOf: null },
    });
    const fixed = createHarness({
      repository: {
        findManualAccessTarget: () => target,
        createManualAccess: (input: any) => {
          created.push(input);
          return manualAccess(input);
        },
      },
    });
    const fixedResult = await fixed.service.grantManualAccess({
      userId: "user-1",
      adminUserId: "admin-1",
      plan: BillingPlan.SCALE,
      mode: "FIXED",
      endsAt: new Date("2030-06-01T00:00:00.000Z"),
      reason: "  Parceiro estratégico  ",
    });
    assert.equal(fixedResult.plan, BillingPlan.SCALE);
    assert.equal(fixedResult.permanent, false);
    assert.equal(created[0].reason, "Parceiro estratégico");
    assert.equal(fixed.calls.some((call) => call.target === "gateway"), false);
    assert.equal(
      fixed.calls.some(
        (call) => call.target === "marketplace" && call.method === "reconcileBillingAccess",
      ),
      true,
    );

    const permanent = createHarness({
      repository: {
        findManualAccessTarget: () => target,
        createManualAccess: (input: any) => manualAccess(input),
      },
    });
    const permanentResult = await permanent.service.grantManualAccess({
      userId: "user-1",
      adminUserId: "admin-1",
      plan: BillingPlan.START,
      mode: "PERMANENT",
      reason: "Uso interno autorizado",
    });
    assert.equal(permanentResult.permanent, true);
    assert.equal(permanentResult.endsAt, null);
  });

  it("edita, revoga de forma idempotente e permite nova concessão após expiração", async () => {
    let current = manualAccess();
    let revokeCount = 0;
    const { service, calls } = createHarness({
      repository: {
        findManualAccessTarget: () => subscription({
          status: SubscriptionStatus.CANCELED,
          caktoSubscriptionId: null,
          manualAccess: current,
          user: { role: SystemRole.USER, memberOf: null },
        }),
        updateManualAccess: (input: any) => {
          current = manualAccess({ ...input, grantedAt: current.grantedAt });
          return current;
        },
        revokeManualAccess: (input: any) => {
          revokeCount += 1;
          if (revokeCount > 1) return null;
          current = manualAccess({ ...current, ...input });
          return current;
        },
        createManualAccess: (input: any) => manualAccess(input),
      },
    });

    const updated = await service.updateManualAccess({
      userId: "user-1",
      adminUserId: "admin-1",
      plan: BillingPlan.SCALE,
      mode: "PERMANENT",
      reason: "Acordo atualizado",
    });
    assert.equal(updated.plan, BillingPlan.SCALE);
    assert.equal(updated.permanent, true);
    assert.deepEqual(
      await service.revokeManualAccess({
        userId: "user-1",
        adminUserId: "admin-1",
        reason: "Fim do acordo",
      }),
      { revoked: true },
    );
    assert.deepEqual(
      await service.revokeManualAccess({
        userId: "user-1",
        adminUserId: "admin-1",
        reason: "Fim do acordo",
      }),
      { revoked: false },
    );
    assert.equal(
      calls.filter(
        (call) => call.target === "marketplace" && call.method === "reconcileBillingAccess",
      ).length,
      1,
    );

    current = manualAccess({ endsAt: new Date("2020-01-01T00:00:00.000Z") });
    const granted = await service.grantManualAccess({
      userId: "user-1",
      adminUserId: "admin-1",
      plan: BillingPlan.PRO,
      mode: "PERMANENT",
      reason: "Nova autorização",
    });
    assert.equal(granted.active, true);
  });

  it("rejeita edição expirada e troca de plano durante cortesia", async () => {
    const expired = createHarness({
      repository: {
        findManualAccessTarget: () => subscription({
          status: SubscriptionStatus.CANCELED,
          caktoSubscriptionId: null,
          manualAccess: manualAccess({ endsAt: new Date("2020-01-01T00:00:00.000Z") }),
          user: { role: SystemRole.USER, memberOf: null },
        }),
      },
    });
    await assert.rejects(
      expired.service.updateManualAccess({
        userId: "user-1",
        adminUserId: "admin-1",
        plan: BillingPlan.PRO,
        mode: "PERMANENT",
        reason: "Acordo atualizado",
      }),
      (error) => statusOf(error) === 409,
    );

    const courtesy = createHarness({
      repository: {
        findForCheckout: () => subscription({ manualAccess: manualAccess() }),
      },
    });
    await assert.rejects(
      courtesy.service.changePlan({ userId: "user-1", plan: BillingPlan.SCALE }),
      (error) => statusOf(error) === 409,
    );
    assert.equal(courtesy.calls.some((call) => call.target === "gateway"), false);
  });

  it("serializa concessões concorrentes pelo lock de billing do usuário", async () => {
    let current: any = null;
    let tail = Promise.resolve();
    const { service } = createHarness({
      lock: {
        runExclusive: (_key: string, operation: () => Promise<unknown>) => {
          const result = tail.then(operation);
          tail = result.then(() => undefined, () => undefined);
          return result;
        },
      },
      repository: {
        findManualAccessTarget: () => subscription({
          status: SubscriptionStatus.CANCELED,
          caktoSubscriptionId: null,
          manualAccess: current,
          user: { role: SystemRole.USER, memberOf: null },
        }),
        createManualAccess: (input: any) => {
          current = manualAccess({ ...input, endsAt: null });
          return current;
        },
      },
    });
    const input = {
      userId: "user-1", adminUserId: "admin-1", plan: BillingPlan.PRO,
      mode: "PERMANENT" as const, reason: "Acesso autorizado",
    };
    const results = await Promise.allSettled([
      service.grantManualAccess(input),
      service.grantManualAccess(input),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  });

  it("bloqueia cortesia para recorrência Cakto, admin, membro e alvo inexistente", async () => {
    for (const status of [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) {
      const blocked = createHarness({
        repository: {
          findManualAccessTarget: () => subscription({
            status,
            manualAccess: null,
            user: { role: SystemRole.USER, memberOf: null },
          }),
        },
      });
      await assert.rejects(
        blocked.service.grantManualAccess({
          userId: "user-1", adminUserId: "admin-1", plan: BillingPlan.PRO,
          mode: "PERMANENT", reason: "Acesso autorizado",
        }),
        (error) => statusOf(error) === 409,
      );
      assert.equal(blocked.calls.some((call) => call.method === "createManualAccess"), false);
    }

    const invalidTargets = [
      null,
      subscription({ status: SubscriptionStatus.CANCELED, caktoSubscriptionId: null, user: { role: SystemRole.ADMIN, memberOf: null } }),
      subscription({ status: SubscriptionStatus.CANCELED, caktoSubscriptionId: null, user: { role: SystemRole.USER, memberOf: { id: "team", isActive: true, deletedAt: null } } }),
    ];
    for (const target of invalidTargets) {
      const blocked = createHarness({ repository: { findManualAccessTarget: () => target } });
      await assert.rejects(
        blocked.service.grantManualAccess({
          userId: "user-1", adminUserId: "admin-1", plan: BillingPlan.PRO,
          mode: "PERMANENT", reason: "Acesso autorizado",
        }),
        (error) => [404, 409].includes(statusOf(error) ?? 0),
      );
    }
  });

  it("valida payload, expiração exata e bloqueia checkout durante cortesia", async () => {
    const internal = createHarness().service as any;
    const exact = manualAccess({ endsAt: now });
    assert.equal(internal.isManualAccessActive(exact, now), false);
    assert.equal(
      (await internal.accessForSubscription(subscription({ manualAccess: exact }), now)).entitlementSource,
      "CAKTO",
    );

    const target = subscription({
      status: SubscriptionStatus.CANCELED,
      caktoSubscriptionId: null,
      user: { role: SystemRole.USER, memberOf: null },
    });
    const invalid = createHarness({ repository: { findManualAccessTarget: () => target } });
    for (const input of [
      { mode: "FIXED" as const, endsAt: new Date("2020-01-01T00:00:00.000Z"), reason: "ok motivo" },
      { mode: "FIXED" as const, endsAt: null, reason: "ok motivo" },
      { mode: "PERMANENT" as const, endsAt: new Date("2030-01-01T00:00:00.000Z"), reason: "ok motivo" },
      { mode: "PERMANENT" as const, endsAt: null, reason: "x" },
      { mode: "PERMANENT" as const, endsAt: null, reason: null as never },
    ]) {
      await assert.rejects(
        invalid.service.grantManualAccess({
          userId: "user-1", adminUserId: "admin-1", plan: BillingPlan.PRO, ...input,
        }),
        (error) => statusOf(error) === 400,
      );
    }

    const checkout = createHarness({
      repository: {
        findForCheckout: () => subscription({ manualAccess: manualAccess() }),
      },
    });
    await assert.rejects(
      checkout.service.createCheckout({
        userId: "user-1",
        plan: BillingPlan.PRO,
        billingInterval: BillingInterval.MONTHLY,
      }),
      (error) => statusOf(error) === 409,
    );
    assert.equal(checkout.calls.some((call) => call.method === "prepareCheckout"), false);
    assert.equal(checkout.calls.some((call) => call.target === "gateway"), false);
  });

  it("recusa overview sem assinatura", async () => {
    const { service } = createHarness({ repository: { findForCheckout: () => null } });
    await assert.rejects(service.getOverview("missing"), (error) => statusOf(error) === 404);
    await assert.rejects(service.getManagementOverview("missing"), (error) => statusOf(error) === 404);
  });

  it("consulta detalhes financeiros e tolera falha parcial do provider", async () => {
    const success = createHarness();
    const result = await success.service.getManagementOverview("user-1");
    assert.equal(result.providerSyncError, false);
    assert.equal(result.billingCycles.length, 1);
    assert.equal(result.providerSubscription?.paymentMethod, "credit_card");

    const partial = createHarness({ gateway: { retrieveSubscription: async () => { throw new Error("provider down"); } } });
    const degraded = await partial.service.getManagementOverview("user-1");
    assert.equal(degraded.providerSyncError, true);
    assert.equal(degraded.providerSubscription, null);

    const skipped = createHarness();
    const withoutFinancial = await skipped.service.getManagementOverview("user-1", { includeFinancialDetails: false });
    assert.equal(withoutFinancial.billingCycles.length, 0);
    assert.equal(skipped.calls.some((call) => call.method === "retrieveSubscription"), false);
  });

  it("bloqueia a troca direta de pagamento sem consultar assinatura ou Cakto", async () => {
    const { service, calls } = createHarness();
    await assert.rejects(
      service.changePaymentMethod({ userId: "user-1", paymentMethod: "pix" }),
      (error: unknown) =>
        statusOf(error) === 409 &&
        String((error as Error).message).includes("cancele"),
    );
    assert.equal(calls.some((call) => call.method === "findForCheckout"), false);
    assert.equal(calls.some((call) => call.method === "runExclusive"), false);
    assert.equal(calls.some((call) => call.method === "scheduleProviderOperation"), false);
    assert.equal(calls.some((call) => call.method === "changePaymentMethod"), false);
  });

  it("conclui troca de pagamento que já estava persistida antes do bloqueio", async () => {
    const { service, calls } = createHarness();
    const internal = service as unknown as {
      executeClaimedProviderOperation: (value: unknown) => Promise<void>;
    };

    await internal.executeClaimedProviderOperation(
      subscription({
        pendingProviderOperation: "change_payment_method",
        pendingProviderPayload: {
          providerSubscriptionId: "cakto-sub-1",
          paymentMethod: "pix",
        },
        providerSyncAttemptCount: 1,
      }),
    );

    assert.equal(calls.some((call) => call.method === "changePaymentMethod"), true);
    assert.equal(calls.some((call) => call.method === "completeProviderOperation"), true);
  });

  it("trata todas as decisões locais de alteração de plano", async () => {
    const missing = createHarness({
      repository: { findForCheckout: () => null },
    });
    await assert.rejects(
      missing.service.changePlan({ userId: "missing", plan: BillingPlan.SCALE }),
      (error) => statusOf(error) === 404,
    );

    const unchanged = createHarness();
    assert.deepEqual(
      await unchanged.service.changePlan({ userId: "user-1", plan: BillingPlan.PRO }),
      { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY },
    );
    assert.equal(
      unchanged.calls.some((call) => call.method === "applyWebhookMutation"),
      false,
    );

    const trial = createHarness({
      repository: {
        findForCheckout: () => subscription({ status: SubscriptionStatus.TRIALING }),
        applyWebhookMutation: () => undefined,
      },
    });
    assert.deepEqual(
      await trial.service.changePlan({
        userId: "user-1",
        plan: BillingPlan.SCALE,
        billingInterval: BillingInterval.ANNUAL,
      }),
      { plan: BillingPlan.SCALE, billingInterval: BillingInterval.ANNUAL },
    );

    const inactive = createHarness({
      repository: {
        findForCheckout: () => subscription({ status: SubscriptionStatus.CANCELED }),
      },
    });
    await assert.rejects(
      inactive.service.changePlan({ userId: "user-1", plan: BillingPlan.SCALE }),
      (error) => statusOf(error) === 409,
    );

    const offerKey = `CAKTO_OFFER_${BillingPlan.SCALE}_ID`;
    const previousOffer = process.env[offerKey];
    delete process.env[offerKey];
    try {
      const unconfigured = createHarness();
      await assert.rejects(
        unconfigured.service.changePlan({ userId: "user-1", plan: BillingPlan.SCALE }),
        (error) => statusOf(error) === 409,
      );
    } finally {
      if (previousOffer === undefined) delete process.env[offerKey];
      else process.env[offerKey] = previousOffer;
    }
  });

  it("valida cancelamento e preserva vigência ausente no payload", async () => {
    const missing = createHarness({
      repository: { findForCheckout: () => null },
    });
    await assert.rejects(
      missing.service.cancelSubscription("missing"),
      (error) => statusOf(error) === 404,
    );

    const inactive = createHarness({
      repository: {
        findForCheckout: () => subscription({ status: SubscriptionStatus.CANCELED }),
      },
    });
    await assert.rejects(
      inactive.service.cancelSubscription("user-1"),
      (error) => statusOf(error) === 409,
    );

    const canceledAt = new Date("2026-08-21T12:00:00.000Z");
    const active = createHarness({
      repository: {
        findForCheckout: () => subscription({ accessEndsAt: null }),
        expireSubscriptions: () => ({
          expiredSubscriptions: 0,
          pastDueSubscriptions: 0,
        }),
        claimProviderOperation: () =>
          subscription({
            accessEndsAt: null,
            pendingProviderOperation: "cancel_subscription",
            pendingProviderPayload: {
              providerSubscriptionId: "cakto-sub-1",
              accessEndsAt: canceledAt.toISOString(),
              canceledAt: canceledAt.toISOString(),
            },
          }),
      },
      gateway: { cancelSubscription: () => undefined },
    });
    const result = await active.service.cancelSubscription("user-1");
    assert.equal(result.status, SubscriptionStatus.CANCELED);
    assert.equal(result.accessEndsAt instanceof Date, true);

    const pastDue = createHarness({
      repository: {
        findForCheckout: () =>
          subscription({
            status: SubscriptionStatus.PAST_DUE,
            accessEndsAt: new Date("2026-08-20T12:00:00.000Z"),
          }),
        expireSubscriptions: () => ({
          expiredSubscriptions: 0,
          pastDueSubscriptions: 0,
        }),
        claimProviderOperation: () =>
          subscription({
            status: SubscriptionStatus.PAST_DUE,
            accessEndsAt: new Date("2026-08-20T12:00:00.000Z"),
            pendingProviderOperation: "cancel_subscription",
            pendingProviderPayload: {
              providerSubscriptionId: "cakto-sub-1",
              accessEndsAt: "2026-08-20T12:00:00.000Z",
              canceledAt: "2026-08-21T12:00:00.000Z",
            },
          }),
      },
      gateway: { cancelSubscription: () => undefined },
    });
    const pastDueResult = await pastDue.service.cancelSubscription("user-1");
    assert.equal(pastDueResult.status, SubscriptionStatus.CANCELED);
    assert.equal(
      pastDueResult.accessEndsAt.toISOString(),
      "2026-08-20T12:00:00.000Z",
    );
  });

  it("bloqueia checkout em todas as precondições locais", async () => {
    const missing = createHarness({
      repository: { findForCheckout: () => null },
    });
    await assert.rejects(
      missing.service.createCheckout({ userId: "missing" }),
      (error) => statusOf(error) === 404,
    );

    for (const current of [
      subscription({ status: SubscriptionStatus.ACTIVE }),
      subscription({ status: SubscriptionStatus.PAST_DUE }),
    ]) {
      const duplicate = createHarness({
        repository: { findForCheckout: () => current },
      });
      await assert.rejects(
        duplicate.service.createCheckout({ userId: "user-1" }),
        (error) => statusOf(error) === 409,
      );
    }

    const beta = createHarness({
      repository: {
        findForCheckout: () =>
          subscription({
            status: SubscriptionStatus.EXPIRED,
            caktoSubscriptionId: null,
          }),
        getBillingConfiguration: () => null,
      },
    });
    await assert.rejects(
      beta.service.createCheckout({ userId: "user-1" }),
      (error) => statusOf(error) === 409,
    );

    const checkoutKey = `CAKTO_CHECKOUT_${BillingPlan.PRO}_URL`;
    const previousCheckout = process.env[checkoutKey];
    delete process.env[checkoutKey];
    try {
      const unconfigured = createHarness({
        repository: {
          findForCheckout: () =>
            subscription({
              status: SubscriptionStatus.EXPIRED,
              caktoSubscriptionId: null,
            }),
        },
      });
      await assert.rejects(
        unconfigured.service.createCheckout({ userId: "user-1" }),
        (error) => statusOf(error) === 409,
      );
    } finally {
      if (previousCheckout === undefined) delete process.env[checkoutKey];
      else process.env[checkoutKey] = previousCheckout;
    }
  });

  it("rejeita payloads inválidos de operações recuperáveis", async () => {
    const offerKey = `CAKTO_OFFER_${BillingPlan.SCALE}_ID`;
    const previousOffer = process.env[offerKey];
    process.env[offerKey] = "offer-scale";
    try {
      const scheduledElsewhere = createHarness({
        repository: { scheduleProviderOperation: () => false },
      });
      await assert.rejects(
        scheduledElsewhere.service.changePlan({
          userId: "user-1",
          plan: BillingPlan.SCALE,
        }),
        (error) => statusOf(error) === 409,
      );

      const claimLost = createHarness({
        repository: { claimProviderOperation: () => null },
      });
      await assert.rejects(
        claimLost.service.changePlan({
          userId: "user-1",
          plan: BillingPlan.SCALE,
        }),
        (error) => statusOf(error) === 409,
      );
    } finally {
      if (previousOffer === undefined) delete process.env[offerKey];
      else process.env[offerKey] = previousOffer;
    }

    const internal = createHarness().service as any;
    const invalidOperations = [
      subscription({ pendingProviderOperation: null, pendingProviderPayload: null }),
      subscription({
        pendingProviderOperation: "change_payment_method",
        pendingProviderPayload: { paymentMethod: "pix" },
      }),
      subscription({
        pendingProviderOperation: "change_plan",
        pendingProviderPayload: { providerSubscriptionId: "sub" },
      }),
      subscription({
        pendingProviderOperation: "change_payment_method",
        pendingProviderPayload: {
          providerSubscriptionId: "sub",
          paymentMethod: "boleto",
        },
      }),
      subscription({
        pendingProviderOperation: "cancel_subscription",
        pendingProviderPayload: { providerSubscriptionId: "sub" },
      }),
      subscription({
        pendingProviderOperation: "unknown",
        pendingProviderPayload: { providerSubscriptionId: "sub" },
      }),
    ];
    for (const operation of invalidOperations) {
      await assert.rejects(internal.executeClaimedProviderOperation(operation));
    }

    assert.equal(
      await internal.recoverProviderOperation(
        subscription({ pendingProviderOperation: null }),
        new Error("falha"),
      ),
      "manualReview",
    );
    assert.equal(
      await internal.recoverProviderOperation(
        subscription({ providerSyncAttemptCount: 99 }),
        new Error("falha"),
      ),
      "manualReview",
    );
  });

  it("monta dashboard administrativo com acesso, status e órfãos", async () => {
    const active = subscription();
    const canceled = subscription({ id: "subscription-2", status: SubscriptionStatus.CANCELED, accessEndsAt: new Date("2020-01-01T00:00:00.000Z"), affiliateCode: null });
    const trial = subscription({
      id: "subscription-3",
      status: SubscriptionStatus.TRIALING,
      trialEndsAt: new Date("2030-01-01T00:00:00.000Z"),
      accessEndsAt: null,
      caktoSubscriptionId: null,
    });
    const courtesy = subscription({
      id: "subscription-4",
      status: SubscriptionStatus.EXPIRED,
      accessEndsAt: null,
      manualAccess: manualAccess({ plan: BillingPlan.SCALE, endsAt: null }),
    });
    const orphan = {
      id: "orphan-1", orderId: "order-orphan", eventType: "purchase_approved",
      status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION, customerName: "Buyer", customerEmail: "buyer@example.com",
      amount: 100, paymentMethod: "pix", caktoSubscriptionId: null, checkoutReference: null,
      providerOrderStatus: "paid", paidAt: now, refundEligibleAt: now, refundAttemptCount: 0,
      recurrenceCanceledAt: null, refundRequestedAt: null, refundedAt: null, resolvedAt: null,
      lastError: null, createdAt: now, updatedAt: now,
    };
    const { service } = createHarness({ repository: { getAdminBilling: () => ({
      subscriptions: [active, canceled, trial, courtesy], orphanPayments: [orphan], total: 4,
      statusCounts: [
        { status: SubscriptionStatus.ACTIVE, count: 1 },
        { status: SubscriptionStatus.CANCELED, count: 1 },
        { status: SubscriptionStatus.TRIALING, count: 1 },
        { status: SubscriptionStatus.EXPIRED, count: 1 },
      ],
      orphanStatusCounts: [{ status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION, count: 1 }],
      entitledCount: 2, paidCount: 2,
    }) } });
    const result = await service.getAdminBilling({ page: 1, pageSize: 20, accessSource: "MANUAL" });
    assert.equal(result.summary.totalSubscriptions, 4);
    assert.equal(result.summary.subscriptionStatuses.ACTIVE, 1);
    assert.equal(result.subscriptions[0]?.hasAccessNow, true);
    assert.equal(result.subscriptions[1]?.hasAccessNow, false);
    assert.equal(result.subscriptions[1]?.affiliateCode, null);
    assert.equal(result.subscriptions[2]?.hasAccessNow, true);
    assert.equal(result.subscriptions[2]?.entitlementSource, "TRIAL");
    assert.equal(result.subscriptions[3]?.hasAccessNow, true);
    assert.equal(result.subscriptions[3]?.plan, BillingPlan.SCALE);
    assert.equal(result.subscriptions[3]?.entitlementSource, "MANUAL");
    assert.equal(result.subscriptions[3]?.manualAccess?.reason, "Parceria institucional");
    assert.equal(result.orphanPayments[0]?.orderId, "order-orphan");
  });

  it("exibe Free, cobrança v2, legado e medição de cota com a mesma regra do produto", async () => {
    const rows = [
      subscription({ userId: "free", status: SubscriptionStatus.EXPIRED }),
      subscription({ userId: "v2", pricingTermsVersion: "V2", plan: BillingPlan.START }),
      subscription({ userId: "legacy", plan: BillingPlan.START }),
    ];
    const { service, calls } = createHarness({
      repository: {
        getBillingConfiguration: () => ({ paidModeActivatedAt: now, plansV2ActivatedAt: now }),
        getAdminBilling: () => ({
          subscriptions: rows, orphanPayments: [], total: 3, statusCounts: [],
          orphanStatusCounts: [], entitledCount: 3, paidCount: 2,
        }),
      },
      quota: {
        getUsageByOwner: () => new Map([
          ["free", { ready: true, used: 1_000_000 }],
          ["v2", { ready: false, used: 1 }],
        ]),
      },
    });
    const overview = await service.getAdminBilling({ page: 1, pageSize: 25 });
    const [free, v2, legacy] = overview.subscriptions;
    assert.equal(overview.billingMode, "PAID");
    assert.equal(free.accessPlan, "FREE");
    assert.equal(free.entitlementEndsAt, null);
    assert.equal(free.hasAccessNow, true);
    assert.equal(free.productAccessAllowed, false);
    assert.equal(free.orderQuota.blocked, true);
    assert.equal(v2.entitlementSource, "CAKTO");
    assert.equal(v2.entitlementEndsAt, rows[1].accessEndsAt);
    assert.equal(v2.orderQuota.unavailable, true);
    assert.equal(v2.orderQuota.used, null);
    assert.equal(legacy.termsVersion, "LEGACY");
    assert.equal(legacy.orderQuota.limit, null);
    assert.equal(legacy.productAccessAllowed, true);
    assert.deepEqual(calls.filter(({ target }) => target === "quota").map(({ args }) => args), [[["free", "v2"], now]]);
  });

  it("projeta o histórico Cakto sem vazar payload, erros brutos ou referências inválidas", async () => {
    const errors = [
      null, "Payload persistido inválido para evento",
      "E-mail do webhook Cakto corresponde a mais de uma assinatura",
      "Evento terminal Cakto refund sem timestamp do provedor",
      "A Cakto limitou temporariamente as requisições.",
      "A Cakto recusou as credenciais ou os escopos da integração.",
      "A Cakto não respondeu. Tente novamente em instantes.",
      "Falha com cliente@exemplo.com e um segredo",
    ];
    const statuses = ["processed", "failed", "manual_review", "received", "processing", "processing", "processing", "received"];
    const old = new Date("2026-08-21T11:54:59.000Z");
    const events = errors.map((processingError, index) => ({
      id: `event-${index}`, eventType: "purchase_approved", orderId: "order-1",
      subscriptionId: "cliente@exemplo.com", processingStatus: statuses[index],
      processingAttemptCount: 2, nextProcessingAttemptAt: index === 3 ? old : now,
      processingStartedAt: index === 4 ? null : index === 5 ? old : now,
      createdAt: old, updatedAt: now, processedAt: null, processingError, payload: { secret: "private" },
    }));
    const { service, calls } = createHarness({ repository: {
      listAdminCaktoWebhooks: () => [...events, ...events, ...events, ...events],
    } });
    const result = await service.listAdminCaktoWebhooks({ page: 2, status: "incidents" });
    assert.equal(result.hasNextPage, true);
    assert.equal(result.events.length, 25);
    assert.deepEqual(result.events.slice(0, 8).map((item) => item.stalled),
      [false, false, false, true, true, true, false, false]);
    assert.equal(result.events[0].nextAttemptAt, null);
    assert.equal(result.events[1].nextAttemptAt, now);
    assert.deepEqual(result.events.slice(0, 8).map((item) => item.diagnosis), [
      null, "Evento persistido inválido", "Conflito no vínculo com uma assinatura",
      "Identificador ou data do provedor ausente", "Limite de requisições da Cakto",
      "Falha na autenticação com a Cakto", "Cakto indisponível",
      "Falha de processamento. Consulte os logs do worker pelo horário e pela referência.",
    ]);
    assert.doesNotMatch(JSON.stringify(result), /cliente@|processingError|payload|private/);
    assert.equal(result.events[0].subscriptionId, null);
    assert.deepEqual(calls[0].args[0], {
      page: 2, status: "incidents", pageSize: 25,
      from: new Date("2026-07-22T12:00:00.000Z"),
      staleBefore: new Date("2026-08-21T11:55:00.000Z"),
    });
  });

  it("normaliza CRUD de afiliados e traduz conflitos", async () => {
    const { service, calls } = createHarness();
    assert.deepEqual(await service.listAffiliateCodes(), []);
    assert.deepEqual(await service.createAffiliateCode({ code: " partner ", affiliateEmail: " USER@EXAMPLE.COM " }), {
      code: "PARTNER", affiliateEmail: "user@example.com", caktoAffiliateCode: "PARTNER", active: true,
    });
    assert.deepEqual(await service.updateAffiliateCode("affiliate-1", { code: " new ", affiliateEmail: " NEW@EXAMPLE.COM ", caktoAffiliateCode: " C-1 ", active: false }), {
      code: "NEW", affiliateEmail: "new@example.com", caktoAffiliateCode: "C-1", active: false,
    });
    assert.equal(calls.some((call) => call.method === "updateAffiliateCode"), true);
    await assert.rejects(service.createAffiliateCode({ code: " ", affiliateEmail: "x@y.com" }), (error) => statusOf(error) === 400);
    await assert.rejects(service.updateAffiliateCode("id", { code: " " }), (error) => statusOf(error) === 400);

    const duplicate = createHarness({ repository: { createAffiliateCode: () => { throw prismaError("P2002"); }, updateAffiliateCode: () => { throw prismaError("P2002"); } } });
    await assert.rejects(duplicate.service.createAffiliateCode({ code: "A", affiliateEmail: "x@y.com" }), (error) => statusOf(error) === 409);
    await assert.rejects(duplicate.service.updateAffiliateCode("id", { active: true }), (error) => statusOf(error) === 409);
    const missing = createHarness({ repository: { updateAffiliateCode: () => { throw prismaError("P2025"); } } });
    await assert.rejects(missing.service.updateAffiliateCode("id", { active: true }), (error) => statusOf(error) === 404);
  });

  it("normaliza configurações, seleção de oferta, telefone e segredo", () => {
    const internal = createHarness().service as any;
    const keys = [
      "CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS",
      "CAKTO_ORPHAN_REFUND_GRACE_MINUTES",
      "BILLING_ACTIVATE_PAID_MODE",
      `CAKTO_CHECKOUT_${BillingPlan.PRO}_URL`,
      `CAKTO_CHECKOUT_${BillingPlan.PRO}_ANNUAL_URL`,
      `CAKTO_OFFER_${BillingPlan.PRO}_URL`,
      `CAKTO_OFFER_${BillingPlan.PRO}_ANNUAL_ID`,
      "CAKTO_WEBHOOK_SECRET",
    ];
    const previous = new Map(keys.map((key) => [key, process.env[key]]));
    try {
      assert.equal(internal.billingPlanValue(BillingPlan.PRO), BillingPlan.PRO);
      assert.equal(internal.billingPlanValue("invalid"), null);
      assert.equal(internal.billingPlanValue(null), null);
      assert.equal(internal.billingIntervalValue(BillingInterval.MONTHLY), BillingInterval.MONTHLY);
      assert.equal(internal.billingIntervalValue("invalid"), null);

      delete process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS;
      assert.equal(internal.autoRefundOrphansEnabled(), false);
      process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = " false ";
      assert.equal(internal.autoRefundOrphansEnabled(), false);
      process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = "TRUE";
      assert.equal(internal.autoRefundOrphansEnabled(), true);
      process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = "yes";
      assert.throws(() => internal.autoRefundOrphansEnabled(), /true ou false/);

      delete process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES;
      assert.equal(typeof internal.orphanRefundGraceMinutes(), "number");
      process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES = "60";
      assert.equal(internal.orphanRefundGraceMinutes(), 60);
      for (const invalid of ["0", "1441", "1.5", "x"]) {
        process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES = invalid;
        assert.throws(() => internal.orphanRefundGraceMinutes(), /inteiro/);
      }

      delete process.env.BILLING_ACTIVATE_PAID_MODE;
      assert.equal(internal.paidModeActivationRequested(), false);
      process.env.BILLING_ACTIVATE_PAID_MODE = "false";
      assert.equal(internal.paidModeActivationRequested(), false);
      process.env.BILLING_ACTIVATE_PAID_MODE = "true";
      assert.equal(internal.paidModeActivationRequested(), true);
      process.env.BILLING_ACTIVATE_PAID_MODE = "invalid";
      assert.throws(() => internal.paidModeActivationRequested(), /true ou false/);

      process.env[`CAKTO_CHECKOUT_${BillingPlan.PRO}_URL`] = " https://monthly.test ";
      process.env[`CAKTO_CHECKOUT_${BillingPlan.PRO}_ANNUAL_URL`] = " https://annual.test ";
      assert.equal(internal.checkoutUrlForSelection(BillingPlan.PRO, BillingInterval.MONTHLY), "https://monthly.test");
      assert.equal(internal.checkoutUrlForSelection(BillingPlan.PRO, BillingInterval.ANNUAL), "https://annual.test");
      delete process.env[`CAKTO_CHECKOUT_${BillingPlan.PRO}_URL`];
      assert.equal(internal.checkoutUrlForSelection(BillingPlan.PRO, BillingInterval.MONTHLY), null);

      process.env[`CAKTO_OFFER_${BillingPlan.PRO}_URL`] = "monthly";
      process.env[`CAKTO_OFFER_${BillingPlan.PRO}_ANNUAL_ID`] = "annual";
      assert.equal(internal.offerIdForSelection(BillingPlan.PRO, BillingInterval.MONTHLY), null);
      assert.equal(internal.offerIdForSelection(BillingPlan.PRO, BillingInterval.ANNUAL), "annual");
      assert.equal(internal.selectionForOffer(null), undefined);
      assert.deepEqual(internal.selectionForOffer("annual"), { plan: BillingPlan.PRO, billingInterval: BillingInterval.ANNUAL });
      assert.equal(internal.selectionForOffer("missing"), undefined);

      assert.deepEqual([internal.caktoPhone(null), internal.caktoPhone("(11) 99999-9999"), internal.caktoPhone("+55 11 99999-9999"), internal.caktoPhone("123")], [null, "5511999999999", "5511999999999", null]);
      delete process.env.CAKTO_WEBHOOK_SECRET;
      assert.throws(() => internal.validateWebhookSecret("x"), (error: unknown) => statusOf(error) === 401);
      process.env.CAKTO_WEBHOOK_SECRET = "secret";
      assert.throws(() => internal.validateWebhookSecret("bad"), (error: unknown) => statusOf(error) === 401);
      assert.throws(() => internal.validateWebhookSecret("long-secret"), (error: unknown) => statusOf(error) === 401);
      assert.equal(internal.validateWebhookSecret("secret"), undefined);

      assert.equal(internal.safeErrorMessage("plain"), "Falha desconhecida");
      assert.equal(internal.safeErrorMessage(new Error("x".repeat(1200))).length, 1000);
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("resolve identidade e timestamps autoritativos dos webhooks", () => {
    const internal = createHarness().service as any;
    const first = subscription({ id: "first" });
    const second = subscription({ id: "second" });
    const empty = { byCaktoSubscriptionId: null, byCheckoutReference: null, byCustomerEmail: [] };
    assert.equal(internal.resolveWebhookSubscription(empty, {}), null);
    assert.equal(internal.resolveWebhookSubscription({ ...empty, byCaktoSubscriptionId: first }, { caktoSubscriptionId: "s" }), first);
    assert.equal(internal.resolveWebhookSubscription({ ...empty, byCustomerEmail: [first] }, { customerEmail: "x@y.com" }), first);
    assert.equal(internal.resolveWebhookSubscription({ ...empty, byCustomerEmail: [first] }, { checkoutReference: "missing" }), null);
    assert.throws(() => internal.resolveWebhookSubscription({ ...empty, byCaktoSubscriptionId: first, byCheckoutReference: second }, {}), /Identificadores fortes/);
    assert.throws(() => internal.resolveWebhookSubscription({ ...empty, byCustomerEmail: [first, second] }, { customerEmail: "x@y.com" }), /mais de uma/);

    const refundAt = internal.terminalEventTimestamp("refund", { refunded_at: "2026-08-01T00:00:00Z" });
    const chargebackAt = internal.terminalEventTimestamp("chargeback", { chargebackAt: "2026-08-02T00:00:00Z" });
    const canceledAt = internal.terminalEventTimestamp("subscription_canceled", { updated_at: "2026-08-03T00:00:00Z" });
    assert.equal(refundAt.toISOString(), "2026-08-01T00:00:00.000Z");
    assert.equal(chargebackAt.toISOString(), "2026-08-02T00:00:00.000Z");
    assert.equal(canceledAt.toISOString(), "2026-08-03T00:00:00.000Z");
    assert.equal(internal.terminalEventTimestamp("other", {}), null);
    assert.equal(internal.terminalEventOccurredAt("refund", { updatedAt: "2026-08-04T00:00:00Z" }) instanceof Date, true);
    assert.throws(() => internal.terminalEventOccurredAt("refund", {}), /sem timestamp/);

    assert.equal(internal.subscriptionId("purchase_approved", { subscription: " sub " }), "sub");
    assert.equal(internal.subscriptionId("purchase_approved", { subscription: { id: 10 } }), "10");
    assert.equal(internal.subscriptionId("subscription_renewed", { id: "event-id" }), "event-id");
    assert.equal(internal.subscriptionId("purchase_approved", {}), null);
    assert.equal(internal.externalEventKey("refund", { id: "o1", subscription: "s1" }), "refund:o1:s1");
    assert.match(internal.externalEventKey("event", {}), /^event:[a-f0-9]{64}$/);
  });

  it("calcula mutações causais para pagamentos e estados terminais", () => {
    const internal = createHarness().service as any;
    const current = {
      accessEndsAt: new Date("2026-09-01T00:00:00Z"),
      billingInterval: BillingInterval.MONTHLY,
      caktoLastOrderId: "order-current",
      canceledAt: null,
      lastPaymentAt: new Date("2026-08-10T00:00:00Z"),
      trialEndsAt: new Date("2026-08-30T00:00:00Z"),
      status: SubscriptionStatus.ACTIVE,
    };
    assert.throws(() => internal.webhookMutation("purchase_approved", {}, current), /paidAt/);
    const paid = internal.webhookMutation("purchase_approved", {
      id: "new-order", paidAt: "2026-08-20T00:00:00Z", next_payment_date: "2026-10-01T00:00:00Z",
      customer: { email: "u@example.com" }, subscription: "sub", payment_method: "pix",
    }, current);
    assert.equal(paid.status, SubscriptionStatus.ACTIVE);
    assert.equal(paid.accessEndsAt.toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal(paid.lastPaymentAt.toISOString(), "2026-08-20T00:00:00.000Z");
    assert.equal(paid.caktoLastOrderId, "new-order");

    const preservedAccess = internal.webhookMutation("subscription_renewed", {
      id: "renew", paid_at: "2026-08-15T00:00:00Z", due_date: "2026-08-16T00:00:00Z",
    }, { ...current, accessEndsAt: new Date("2026-12-01T00:00:00Z"), lastPaymentAt: new Date("2026-08-19T00:00:00Z") });
    assert.equal(preservedAccess.accessEndsAt.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(preservedAccess.lastPaymentAt.toISOString(), "2026-08-19T00:00:00.000Z");

    const terminal = { ...current, status: SubscriptionStatus.CANCELED, canceledAt: new Date("2026-08-18T00:00:00Z") };
    assert.equal(internal.webhookMutation("subscription_renewed", { paidAt: "2026-08-20T00:00:00Z" }, terminal).status, SubscriptionStatus.CANCELED);
    assert.equal(internal.webhookMutation("purchase_approved", { paidAt: "2026-08-17T00:00:00Z" }, terminal).status, SubscriptionStatus.CANCELED);
    assert.equal(internal.webhookMutation("purchase_approved", { paidAt: "2026-08-20T00:00:00Z" }, terminal).status, SubscriptionStatus.ACTIVE);

    const futureEntitlementAt = new Date(Date.now() + 24 * 60 * 60 * 1_000);
    const expiredEntitlementAt = new Date(Date.now() - 24 * 60 * 60 * 1_000);
    assert.equal(internal.webhookMutation("purchase_refused", {}, { ...current, status: SubscriptionStatus.TRIALING, trialEndsAt: futureEntitlementAt }).status, SubscriptionStatus.TRIALING);
    assert.equal(internal.webhookMutation("purchase_refused", {}, { ...current, status: SubscriptionStatus.ACTIVE, trialEndsAt: expiredEntitlementAt, accessEndsAt: futureEntitlementAt }).status, SubscriptionStatus.ACTIVE);
    assert.equal(internal.webhookMutation("purchase_refused", {}, { ...current, status: SubscriptionStatus.ACTIVE, trialEndsAt: expiredEntitlementAt, accessEndsAt: expiredEntitlementAt }).status, SubscriptionStatus.PAST_DUE);
    assert.equal(internal.webhookMutation("subscription_renewal_refused", {}, { ...current, accessEndsAt: futureEntitlementAt }).status, SubscriptionStatus.ACTIVE);
    assert.equal(internal.webhookMutation("subscription_renewal_refused", {}, { ...current, accessEndsAt: null }).status, SubscriptionStatus.PAST_DUE);

    const oldCancel = internal.webhookMutation("subscription_canceled", { canceledAt: "2026-08-01T00:00:00Z" }, current);
    assert.equal(oldCancel.status, SubscriptionStatus.ACTIVE);
    const cancel = internal.webhookMutation("subscription_canceled", { canceledAt: "2026-08-21T00:00:00Z" }, { ...current, accessEndsAt: null });
    assert.equal(cancel.status, SubscriptionStatus.CANCELED);
    assert.equal(cancel.accessEndsAt.toISOString(), "2026-08-21T00:00:00.000Z");

    const oldRefund = internal.webhookMutation("refund", { id: "old-order", refundedAt: "2026-08-21T00:00:00Z" }, current);
    assert.equal(oldRefund.status, SubscriptionStatus.ACTIVE);
    const priorRefund = internal.webhookMutation("refund", { id: "order-current", refundedAt: "2026-08-01T00:00:00Z" }, current);
    assert.equal(priorRefund.status, SubscriptionStatus.ACTIVE);
    const refund = internal.webhookMutation("refund", { id: "order-current", refundedAt: "2026-08-21T00:00:00Z" }, current);
    assert.equal(refund.status, SubscriptionStatus.REFUNDED);

    assert.equal(internal.fallbackAccessEnd(new Date("2026-01-01T00:00:00Z"), BillingInterval.MONTHLY).toISOString(), "2026-01-31T00:00:00.000Z");
    assert.equal(internal.fallbackAccessEnd(new Date("2026-01-01T00:00:00Z"), BillingInterval.ANNUAL).toISOString(), "2027-01-01T00:00:00.000Z");
    assert.equal(internal.fallbackAccessEnd(new Date("2024-02-29T12:00:00Z"), BillingInterval.ANNUAL).toISOString(), "2025-02-28T12:00:00.000Z");
  });

  it("garante o ciclo completo mesmo com diferenças de segundos da Cakto ou próxima cobrança obsoleta", () => {
    const internal = createHarness().service as unknown as {
      webhookMutation: (
        eventType: string,
        data: Record<string, unknown>,
        current: Record<string, unknown>,
      ) => { accessEndsAt: Date };
    };
    const current = {
      accessEndsAt: new Date("2026-10-08T12:51:45.123Z"),
      billingInterval: BillingInterval.MONTHLY,
      caktoLastOrderId: "old-order",
      canceledAt: null,
      lastPaymentAt: new Date("2026-09-08T12:51:45.123Z"),
      trialEndsAt: new Date("2026-09-07T00:00:00Z"),
      status: SubscriptionStatus.PAST_DUE,
    };
    const paidAt = "2026-10-08T09:58:37.718Z";
    const renewal = (
      nextPaymentDate: string,
      billingInterval: BillingInterval = BillingInterval.MONTHLY,
    ) =>
      internal.webhookMutation("subscription_renewed", {
        id: "new-order",
        paidAt,
        subscription: { id: "provider-sub", next_payment_date: nextPaymentDate },
      }, { ...current, billingInterval });

    assert.equal(
      renewal("2026-11-07T09:58:37.718Z").accessEndsAt.toISOString(),
      "2026-11-07T09:58:37.718Z",
    );
    assert.equal(
      renewal("2026-11-07T09:58:33.718Z").accessEndsAt.toISOString(),
      "2026-11-07T09:58:37.718Z",
    );
    assert.equal(
      renewal("2026-10-08T12:51:38.745Z", BillingInterval.ANNUAL).accessEndsAt.toISOString(),
      "2027-10-08T09:58:37.718Z",
    );
  });

  it("hidrata causalidade pelo pedido ou assinatura sem usar relógio local", async () => {
    const original = { value: true };
    const { service } = createHarness({
      gateway: {
        retrieveOrder: () => ({
          paidAt: "2026-08-20T00:00:00Z",
          refundedAt: "2026-08-21T00:00:00Z",
          chargedbackAt: "2026-08-22T00:00:00Z",
          canceledAt: "2026-08-23T00:00:00Z",
          updatedAt: "2026-08-24T00:00:00Z",
          subscriptionId: "provider-sub",
        }),
        retrieveSubscription: () => ({
          canceledAt: "2026-08-25T00:00:00Z",
          updatedAt: "2026-08-26T00:00:00Z",
        }),
      },
    });
    const internal = service as any;

    assert.equal(await internal.hydrateProviderCausalData("ignored", original), original);
    const alreadyCausal = { paidAt: "2026-08-01T00:00:00Z" };
    assert.equal(await internal.hydrateProviderCausalData("purchase_approved", alreadyCausal), alreadyCausal);
    await assert.rejects(internal.hydrateProviderCausalData("purchase_approved", {}), /orderId causal/);

    const paid = await internal.hydrateProviderCausalData("purchase_approved", { id: "order-1" });
    assert.equal(paid.paidAt, "2026-08-20T00:00:00Z");
    assert.equal(paid.subscription, "provider-sub");
    const refunded = await internal.hydrateProviderCausalData("refund", { id: "order-1" });
    assert.equal(refunded.refundedAt, "2026-08-21T00:00:00Z");
    await assert.rejects(internal.hydrateProviderCausalData("subscription_canceled", {}), /subscriptionId/);
    const canceled = await internal.hydrateProviderCausalData("subscription_canceled", { subscription: "sub-1" });
    assert.equal(canceled.canceledAt, "2026-08-25T00:00:00Z");

    const missing = createHarness({
      gateway: {
        retrieveOrder: () => ({}),
        retrieveSubscription: () => ({}),
      },
    }).service as any;
    await assert.rejects(missing.hydrateProviderCausalData("subscription_renewed", { id: "order-2" }), /paidAt/);
    await assert.rejects(missing.hydrateProviderCausalData("subscription_canceled", { subscription: "sub-2" }), /timestamp/);
  });

  it("trata webhooks sem vínculo e preserva detalhes recuperáveis", async () => {
    const terminalCalls: any[] = [];
    const orphanCalls: any[] = [];
    const { service } = createHarness({
      repository: {
        markOrphanFromTerminalWebhook: (input: unknown) => terminalCalls.push(input),
        upsertOrphanPayment: (input: any) => {
          orphanCalls.push(input);
          return { orderId: input.orderId, refundEligibleAt: now };
        },
      },
    });
    const internal = service as any;
    const common = {
      externalEventKey: "event-1",
      orderId: "order-1",
      subscriptionId: "sub-1",
      checkoutReference: "checkout-1",
      customer: { name: "Buyer", email: "buyer@example.com" },
    };

    await internal.processUnmatchedWebhook({
      ...common,
      eventType: "chargeback",
      data: { chargedbackAt: "2026-08-20T00:00:00Z" },
    });
    assert.equal(terminalCalls[0].status, CaktoOrphanPaymentStatus.CHARGEBACK);
    await internal.processUnmatchedWebhook({ ...common, eventType: "unrelated", data: {} });
    await assert.rejects(internal.processUnmatchedWebhook({
      ...common,
      eventType: "purchase_approved",
      orderId: null,
      data: {},
    }), /orderId/);

    await internal.processUnmatchedWebhook({
      ...common,
      eventType: "purchase_approved",
      data: {
        offer: { id: "offer-1", price: "99.90" },
        payment_method: { name: "pix" },
        paid_at: "2026-08-20T00:00:00Z",
      },
    });
    assert.equal(orphanCalls[0].offerId, "offer-1");
    assert.equal(orphanCalls[0].amount, "99.90");
    assert.equal(orphanCalls[0].paymentMethod, "pix");
  });

  it("cacheia o estado do modo pago e permite atualização forçada", async () => {
    let reads = 0;
    const activatedAt = new Date("2026-07-01T00:00:00Z");
    const { service } = createHarness({
      repository: {
        getBillingConfiguration: () => {
          reads += 1;
          return { paidModeActivatedAt: reads === 1 ? activatedAt : null };
        },
      },
    });
    const internal = service as any;
    assert.equal(await internal.refreshPaidModeState(true), activatedAt);
    assert.equal(await internal.refreshPaidModeState(), activatedAt);
    internal.paidModeActivatedAt = null;
    assert.equal(await internal.refreshPaidModeState(), null);
    assert.equal(reads, 1);
    assert.equal(await internal.loadPaidModeState(), null);
    assert.equal(reads, 2);
  });
});
