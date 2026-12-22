import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BillingInterval, BillingPlan, SubscriptionStatus } from "@prisma/client";
import { BillingService } from "@orbmetrics/core/billing/billing.service";
import {
  resolveBillingEntitlement,
  type BillingEntitlementInput,
} from "@orbmetrics/core/billing/billing-entitlement";
import {
  FREE_ORDER_QUOTA_TRIAL_DAYS,
  evaluateOrderQuota,
  freeOrderQuotaTrialEndsAt,
} from "@orbmetrics/core/billing/billing-order-quota";
import { evaluateMcpEntitlement } from "@orbmetrics/core/customer-mcp/helpers/mcp-entitlement";

const DAY = 24 * 60 * 60 * 1000;
const FIRST = new Date("2026-11-10T12:00:00.000Z");
const END = new Date(FIRST.getTime() + 15 * DAY);
const NOW = new Date("2026-11-11T15:00:00.000Z");
const PAST = new Date("2026-10-01T00:00:00.000Z");
const FUTURE = new Date("2026-12-11T15:00:00.000Z");

function subscription(overrides: Partial<BillingEntitlementInput> = {}): BillingEntitlementInput {
  return {
    plan: BillingPlan.START,
    status: SubscriptionStatus.EXPIRED,
    trialEndsAt: PAST,
    accessEndsAt: null,
    pricingTermsVersion: "V2",
    freePlanEligible: true,
    firstMarketplaceConnectedAt: FIRST,
    manualAccess: null,
    ...overrides,
  };
}

describe("degustação de 15 dias do Free | fim da janela", () => {
  it("são 15 períodos de 24 horas contados da primeira conexão; sem conexão não há degustação", () => {
    assert.equal(FREE_ORDER_QUOTA_TRIAL_DAYS, 15);
    assert.equal(freeOrderQuotaTrialEndsAt(FIRST)?.toISOString(), "2026-11-25T12:00:00.000Z");
    assert.equal(freeOrderQuotaTrialEndsAt(null), null);
    assert.equal(freeOrderQuotaTrialEndsAt(undefined), null);
  });
});

describe("degustação de 15 dias do Free | evaluateOrderQuota", () => {
  const ready = (used: number) => ({ used, ready: true });

  it("durante a janela o consumo continua informado, mas não bloqueia (51 e muito acima)", () => {
    for (const used of [50, 51, 400]) {
      const quota = evaluateOrderQuota({ limit: 50, usage: ready(used), now: NOW, trialEndsAt: END });
      assert.equal(quota.used, used);
      assert.equal(quota.remaining, Math.max(0, 50 - used));
      assert.equal(quota.blocked, false);
      assert.equal(quota.unavailable, false);
      assert.equal(quota.trialEndsAt?.toISOString(), END.toISOString());
    }
    for (const elapsedDays of [7, 14]) {
      const atDay = new Date(FIRST.getTime() + elapsedDays * DAY);
      const quota = evaluateOrderQuota({ limit: 50, usage: ready(51), now: atDay, trialEndsAt: END });
      assert.equal(quota.blocked, false, `51 pedidos devem permanecer liberados no dia ${elapsedDays}`);
      assert.equal(quota.trialEndsAt?.toISOString(), END.toISOString());
    }
  });

  it("no instante final e depois dele a regra normal volta, sem zerar os pedidos já contados", () => {
    const atEnd = evaluateOrderQuota({ limit: 50, usage: ready(51), now: END, trialEndsAt: END });
    assert.equal(atEnd.blocked, true);
    assert.equal(atEnd.used, 51);
    assert.equal(atEnd.trialEndsAt, null);
    const justBefore = evaluateOrderQuota({ limit: 50, usage: ready(51), now: new Date(END.getTime() - 1), trialEndsAt: END });
    assert.equal(justBefore.blocked, false);
    const justAfter = evaluateOrderQuota({ limit: 50, usage: ready(51), now: new Date(END.getTime() + 1), trialEndsAt: END });
    assert.equal(justAfter.blocked, true);
    assert.equal(justAfter.trialEndsAt, null);
    const within = evaluateOrderQuota({ limit: 50, usage: ready(50), now: END, trialEndsAt: END });
    assert.equal(within.blocked, false);
  });

  it("medição não pronta na janela libera o acesso sem inventar consumo (used continua nulo)", () => {
    const quota = evaluateOrderQuota({ limit: 50, usage: { used: 9999, ready: false }, now: NOW, trialEndsAt: END });
    assert.equal(quota.metering, "NOT_READY");
    assert.equal(quota.used, null);
    assert.equal(quota.remaining, null);
    assert.equal(quota.unavailable, false);
    assert.equal(quota.blocked, false);
    const missing = evaluateOrderQuota({ limit: 50, usage: null, now: NOW, trialEndsAt: END });
    assert.equal(missing.used, null);
    assert.equal(missing.unavailable, false);
    const outside = evaluateOrderQuota({ limit: 50, usage: null, now: END, trialEndsAt: END });
    assert.equal(outside.unavailable, true);
  });

  it("sem degustação o contrato anterior não muda, e o ilimitado só repassa a janela", () => {
    const normal = evaluateOrderQuota({ limit: 50, usage: ready(51), now: NOW });
    assert.equal(normal.blocked, true);
    assert.equal(normal.trialEndsAt, null);
    const unlimited = evaluateOrderQuota({ limit: null, usage: null, now: NOW, trialEndsAt: END });
    assert.equal(unlimited.blocked, false);
    assert.equal(unlimited.metering, "NOT_ACTIVE");
  });
});

describe("degustação de 15 dias do Free | resolveBillingEntitlement", () => {
  it("só o acesso Free recebe a janela; sem primeira conexão ou antes da ativação do Free não há degustação", () => {
    const free = resolveBillingEntitlement(subscription(), "PAID", NOW, true);
    assert.equal(free.entitlementSource, "FREE");
    assert.equal(free.orderQuotaTrialEndsAt?.toISOString(), END.toISOString());
    assert.equal(resolveBillingEntitlement(subscription({ firstMarketplaceConnectedAt: null }), "PAID", NOW, true).orderQuotaTrialEndsAt, null);
    assert.equal(resolveBillingEntitlement(subscription(), "PAID", NOW, false).orderQuotaTrialEndsAt, null);
    assert.equal(resolveBillingEntitlement(subscription(), "BETA", NOW, true).orderQuotaTrialEndsAt, null);
  });

  it("a marca de elegibilidade não prova Free agora: pago, cortesia e trial não ganham a isenção", () => {
    const paid = resolveBillingEntitlement(
      subscription({ status: SubscriptionStatus.ACTIVE, accessEndsAt: FUTURE, plan: BillingPlan.PRO }),
      "PAID",
      NOW,
      true,
    );
    assert.equal(paid.entitlementSource, "CAKTO");
    assert.equal(paid.orderLimit, 1500);
    assert.equal(paid.orderQuotaTrialEndsAt, null);
    const manual = resolveBillingEntitlement(
      subscription({ manualAccess: { plan: BillingPlan.PRO, endsAt: FUTURE, revokedAt: null } }),
      "PAID",
      NOW,
      true,
    );
    assert.equal(manual.entitlementSource, "MANUAL");
    assert.equal(manual.orderQuotaTrialEndsAt, null);
    const legacyTrial = resolveBillingEntitlement(
      subscription({ freePlanEligible: null, status: SubscriptionStatus.TRIALING, trialEndsAt: FUTURE }),
      "PAID",
      NOW,
      true,
    );
    assert.equal(legacyTrial.entitlementSource, "TRIAL");
    assert.equal(legacyTrial.orderQuotaTrialEndsAt, null);
  });
});

describe("degustação de 15 dias do Free | MCP", () => {
  const freeInput = (overrides: Partial<BillingEntitlementInput> = {}) => subscription(overrides);

  it("acima da cota o MCP libera dentro da janela e nega depois dela (mesma fonte da API)", () => {
    const exceeded = { orderUsage: { used: 80, ready: true }, freePlanAvailable: true };
    assert.deepEqual(evaluateMcpEntitlement(freeInput(), NOW, exceeded), {
      eligible: true,
      plan: "FREE",
      source: "FREE",
      endsAt: null,
    });
    assert.deepEqual(evaluateMcpEntitlement(freeInput(), END, exceeded), {
      eligible: false,
      reason: "ORDER_QUOTA_EXCEEDED",
    });
  });

  it("medição indisponível libera dentro da janela e nega fora dela; pago acima da cota continua bloqueado", () => {
    const notReady = { orderUsage: { used: 0, ready: false }, freePlanAvailable: true };
    assert.equal(evaluateMcpEntitlement(freeInput(), NOW, notReady).eligible, true);
    assert.deepEqual(evaluateMcpEntitlement(freeInput(), END, notReady), {
      eligible: false,
      reason: "ORDER_QUOTA_UNAVAILABLE",
    });
    const paid = freeInput({ status: SubscriptionStatus.ACTIVE, accessEndsAt: FUTURE, plan: BillingPlan.PRO });
    assert.deepEqual(evaluateMcpEntitlement(paid, NOW, { orderUsage: { used: 1501, ready: true } }), {
      eligible: false,
      reason: "ORDER_QUOTA_EXCEEDED",
    });
  });
});

describe("degustação de 15 dias do Free | BillingService.getAccess", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
  afterEach(() => mock.timers.reset());

  function build(first: Date | null, usage: { used: number; ready: boolean }) {
    const repository: Record<string, (...args: unknown[]) => unknown> = {
      getBillingConfiguration: () => ({ paidModeActivatedAt: PAST, plansV2ActivatedAt: PAST }),
      findSubscriptionByUserId: () => ({
        id: "subscription-1",
        userId: "user-1",
        plan: BillingPlan.START,
        billingInterval: BillingInterval.MONTHLY,
        status: SubscriptionStatus.EXPIRED,
        trialStartedAt: PAST,
        trialEndsAt: PAST,
        accessEndsAt: null,
        affiliateCodeId: null,
        pricingTermsVersion: "V2",
        freePlanEligible: true,
        firstMarketplaceConnectedAt: first,
        manualAccess: null,
      }),
    };
    const repo = new Proxy(repository, {
      get: (source, property: string) =>
        property === "then" ? undefined : (...args: unknown[]) => Promise.resolve(source[property](...args)),
    });
    return new BillingService(
      repo as never,
      { isConfigured: () => false } as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      { reconcileBillingAccess: async () => ({}) } as never,
      { getUsage: async () => usage, hasCompletedCurrentBackfill: async () => true } as never,
    );
  }

  it("dentro da janela o Free acima da cota acessa o produto e o DTO informa o vencimento", async () => {
    const access = await build(FIRST, { used: 80, ready: true }).getAccess("user-1");
    assert.equal(access.productAccessAllowed, true);
    assert.equal(access.orderQuota.blocked, false);
    assert.equal(access.orderQuota.used, 80);
    assert.equal(access.orderQuota.trialEndsAt?.toISOString(), END.toISOString());
    // A coleta, o plano e as regras de acesso não mudam: continua Free, sem virar Pro nem trial de 15 dias.
    assert.equal(access.accessPlan, "FREE");
    assert.equal(access.entitlementSource, "FREE");
    assert.equal(access.collectionAllowed, true);
  });

  it("antes da primeira conexão e depois dos 15 dias a cota normal bloqueia", async () => {
    const notStarted = await build(null, { used: 80, ready: true }).getAccess("user-1");
    assert.equal(notStarted.productAccessAllowed, false);
    assert.equal(notStarted.orderQuota.trialEndsAt, null);
    const expired = await build(new Date(NOW.getTime() - 16 * DAY), { used: 80, ready: true }).getAccess("user-1");
    assert.equal(expired.productAccessAllowed, false);
    assert.equal(expired.orderQuota.blocked, true);
    assert.equal(expired.orderQuota.used, 80);
    assert.equal(expired.orderQuota.trialEndsAt, null);
  });
});
