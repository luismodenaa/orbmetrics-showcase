import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingPlan, SubscriptionStatus } from "@prisma/client";
import {
  BILLING_ACCESS_PLAN_CODES,
  BILLING_COMING_SOON_BY_PLAN,
  BILLING_FEATURES,
  BILLING_PLAN_CODES,
  BILLING_PLAN_FEATURES,
  BILLING_PLAN_ORDER_LIMITS,
  LEGACY_START_GRANDFATHERED_FEATURES,
  billingAccessFeatures,
  billingPlanIncludesFeature,
  isBillingAccessPlan,
  isBillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";
import {
  resolveBillingEntitlement,
  type BillingEntitlementInput,
} from "@orbmetrics/core/billing/billing-entitlement";
import {
  evaluateOrderQuota,
  orderQuotaPeriod,
  orderQuotaPeriodBounds,
  orderQuotaPeriodKeyOf,
} from "@orbmetrics/core/billing/billing-order-quota";
import {
  freePlanEligibility,
  normalizeBillingTermsVersion,
  termsAfterPurchase,
  termsForNewSubscription,
} from "@orbmetrics/core/billing/billing-terms";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";
import type { PrismaService } from "@orbmetrics/core/prisma/prisma.service";

const NOW = new Date("2026-11-11T15:00:00.000Z");
const FUTURE = new Date("2026-12-11T15:00:00.000Z");
const PAST = new Date("2026-10-11T15:00:00.000Z");

function subscription(overrides: Partial<BillingEntitlementInput> = {}): BillingEntitlementInput {
  return {
    plan: BillingPlan.START,
    status: SubscriptionStatus.TRIALING,
    trialEndsAt: PAST,
    accessEndsAt: null,
    pricingTermsVersion: null,
    manualAccess: null,
    ...overrides,
  };
}

describe("catálogo de planos de acesso", () => {
  it("mantém o Free fora dos planos de assinatura e dentro dos planos de acesso", () => {
    assert.deepEqual([...BILLING_PLAN_CODES], ["START", "PRO", "SCALE"]);
    assert.deepEqual([...BILLING_ACCESS_PLAN_CODES], ["FREE", "START", "PRO", "SCALE"]);
    assert.equal(isBillingPlanCode("FREE"), false);
    assert.equal(isBillingAccessPlan("FREE"), true);
    assert.equal(isBillingAccessPlan("ENTERPRISE"), false);
    assert.equal("FREE" in BillingPlan, false);
  });

  it("define os limites mensais de pedidos 50, 200, 1.500 e ilimitado", () => {
    assert.deepEqual(BILLING_PLAN_ORDER_LIMITS, { FREE: 50, START: 200, PRO: 1500, SCALE: null });
  });

  it("o Free libera todos os recursos existentes e não é um degrau inferior de recursos", () => {
    for (const feature of Object.values(BILLING_FEATURES)) {
      assert.equal(billingPlanIncludesFeature("FREE", feature), true, feature);
    }
    // O Free tem recursos que o Start não tem: a relação não é hierárquica.
    assert.equal(billingPlanIncludesFeature("START", BILLING_FEATURES.FREIGHT_MANAGEMENT), false);
    assert.equal(billingPlanIncludesFeature("FREE", BILLING_FEATURES.FREIGHT_MANAGEMENT), true);
    assert.equal(BILLING_PLAN_FEATURES.FREE.length > BILLING_PLAN_FEATURES.START.length, true);
  });

  it("move DRE, Curva ABC e MCP para o Pro nos termos v2 e preserva o restante do Start", () => {
    assert.deepEqual(
      [...BILLING_PLAN_FEATURES.START],
      [BILLING_FEATURES.CORE_ANALYTICS, BILLING_FEATURES.ADS_BASIC],
    );
    for (const feature of [
      BILLING_FEATURES.FINANCIAL_DRE,
      BILLING_FEATURES.SALES_ABC_CURVE,
      BILLING_FEATURES.CUSTOMER_MCP,
    ]) {
      assert.equal(billingPlanIncludesFeature("START", feature), false, feature);
      assert.equal(billingPlanIncludesFeature("PRO", feature), true, feature);
      assert.equal(billingPlanIncludesFeature("SCALE", feature), true, feature);
    }
    assert.equal(billingPlanIncludesFeature("PRO", BILLING_FEATURES.MARKET_INTELLIGENCE), false);
    assert.equal(billingPlanIncludesFeature("SCALE", BILLING_FEATURES.MARKET_INTELLIGENCE), true);
  });

  it("preserva DRE e Curva ABC do Start apenas para contratos legados", () => {
    assert.deepEqual(
      LEGACY_START_GRANDFATHERED_FEATURES,
      [BILLING_FEATURES.FINANCIAL_DRE, BILLING_FEATURES.SALES_ABC_CURVE],
    );
    const legacy = billingAccessFeatures("START", true);
    const v2 = billingAccessFeatures("START", false);
    assert.equal(legacy.includes(BILLING_FEATURES.FINANCIAL_DRE), true);
    assert.equal(legacy.includes(BILLING_FEATURES.SALES_ABC_CURVE), true);
    assert.equal(legacy.includes(BILLING_FEATURES.CUSTOMER_MCP), false);
    assert.equal(v2.includes(BILLING_FEATURES.FINANCIAL_DRE), false);
    // Direitos legados do Start não vazam para outros planos.
    assert.deepEqual(billingAccessFeatures("PRO", true), billingAccessFeatures("PRO", false));
    assert.deepEqual(billingAccessFeatures("FREE", true), billingAccessFeatures("FREE", false));
  });

  it("trata estoque e agente de IA somente como itens de oferta em breve, sem gate de backend", () => {
    assert.deepEqual(BILLING_COMING_SOON_BY_PLAN, {
      START: [],
      PRO: ["INVENTORY_MANAGEMENT"],
      SCALE: ["AI_AGENT"],
    });
    const gated = Object.values(BILLING_FEATURES) as string[];
    assert.equal(gated.includes("INVENTORY_MANAGEMENT"), false);
    assert.equal(gated.includes("AI_AGENT"), false);
  });
});

describe("resolveBillingEntitlement", () => {
  it("antes da ativação: trial legado vigente dá Pro sem cota e expiração bloqueia", () => {
    const before = resolveBillingEntitlement(subscription({ trialEndsAt: FUTURE }), "PAID", NOW);
    assert.equal(before.allowed, true);
    assert.equal(before.entitlementSource, "TRIAL");
    assert.equal(before.accessPlan, "PRO");
    assert.equal(before.termsVersion, "LEGACY");
    assert.equal(before.orderLimit, null);

    const after = resolveBillingEntitlement(subscription({ trialEndsAt: PAST }), "PAID", NOW);
    assert.equal(after.allowed, false);
    assert.equal(after.collectionAllowed, false);
    assert.equal(after.entitlementSource, null);
    assert.equal(after.accessPlan, "START");
    assert.equal(after.orderLimit, null);
  });

  it("cadastro elegível usa Free imediatamente, mesmo com datas antigas de trial", () => {
    const before = resolveBillingEntitlement(
      subscription({ pricingTermsVersion: "V2", trialEndsAt: FUTURE, plan: BillingPlan.SCALE }),
      "PAID",
      NOW,
    );
    assert.equal(before.entitlementSource, "TRIAL");
    assert.equal(before.accessPlan, "PRO");
    assert.equal(before.orderLimit, 1500);

    const after = resolveBillingEntitlement(
      subscription({ pricingTermsVersion: "V2", freePlanEligible: true, trialEndsAt: FUTURE, plan: BillingPlan.SCALE }),
      "PAID",
      NOW,
      true,
    );
    assert.equal(after.allowed, true);
    assert.equal(after.collectionAllowed, true);
    assert.equal(after.entitlementSource, "FREE");
    assert.equal(after.accessPlan, "FREE");
    assert.equal(after.termsVersion, "V2");
    assert.equal(after.orderLimit, 50);
    assert.equal(after.features.length, Object.values(BILLING_FEATURES).length);
  });

  it("pago vigente: ativo e cancelado dentro do período mantêm o plano; legado sem cota e v2 com a cota do plano", () => {
    for (const status of [SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED]) {
      for (const [terms, limit] of [[null, null], ["V2", 200]] as const) {
        const result = resolveBillingEntitlement(
          subscription({ status, accessEndsAt: FUTURE, pricingTermsVersion: terms }),
          "PAID",
          NOW,
        );
        assert.equal(result.entitlementSource, "CAKTO");
        assert.equal(result.accessPlan, "START");
        assert.equal(result.orderLimit, limit);
        assert.equal(result.activePaidAllowed, status === SubscriptionStatus.ACTIVE);
        assert.equal(result.paidAllowed, true);
      }
    }
    const scale = resolveBillingEntitlement(
      subscription({ plan: BillingPlan.SCALE, status: SubscriptionStatus.ACTIVE, accessEndsAt: FUTURE, pricingTermsVersion: "V2" }),
      "PAID",
      NOW,
    );
    assert.equal(scale.orderLimit, null);
  });

  it("sem vigência paga, Free depende da ativação e usa cota própria em qualquer versão dos termos", () => {
    for (const overrides of [
      { status: SubscriptionStatus.ACTIVE, accessEndsAt: PAST },
      { status: SubscriptionStatus.ACTIVE, accessEndsAt: null },
      { status: SubscriptionStatus.PAST_DUE, accessEndsAt: FUTURE },
      { status: SubscriptionStatus.CANCELED, accessEndsAt: PAST },
      { status: SubscriptionStatus.EXPIRED, accessEndsAt: null },
      { status: SubscriptionStatus.REFUNDED, accessEndsAt: null },
    ]) {
      for (const pricingTermsVersion of [null, "V2"]) {
        const row = subscription({ ...overrides, pricingTermsVersion });
        const before = resolveBillingEntitlement(row, "PAID", NOW);
        const after = resolveBillingEntitlement(row, "PAID", NOW, true);
        assert.equal(before.allowed, false);
        assert.equal(before.collectionAllowed, false);
        assert.equal(after.allowed, true);
        assert.equal(after.collectionAllowed, true);
        assert.equal(after.entitlementSource, "FREE");
        assert.equal(after.termsVersion, pricingTermsVersion ?? "LEGACY");
        assert.equal(after.orderLimit, 50);
      }
    }
  });

  it("cortesia manual tem precedência sobre trial, pago e Free; revogada ou vencida é ignorada", () => {
    const manual = { plan: BillingPlan.SCALE, endsAt: FUTURE, revokedAt: null };
    const withTrial = resolveBillingEntitlement(
      subscription({ trialEndsAt: FUTURE, manualAccess: manual, pricingTermsVersion: "V2" }),
      "PAID",
      NOW,
    );
    assert.equal(withTrial.entitlementSource, "MANUAL");
    assert.equal(withTrial.accessPlan, "SCALE");
    assert.equal(withTrial.orderLimit, null);
    const permanent = resolveBillingEntitlement(
      subscription({ manualAccess: { plan: BillingPlan.PRO, endsAt: null, revokedAt: null }, pricingTermsVersion: "V2" }),
      "PAID",
      NOW,
    );
    assert.equal(permanent.entitlementSource, "MANUAL");
    assert.equal(permanent.orderLimit, 1500);
    const legacyManual = resolveBillingEntitlement(
      subscription({ manualAccess: manual }),
      "PAID",
      NOW,
    );
    assert.equal(legacyManual.allowed, true);
    assert.equal(legacyManual.orderLimit, null);

    for (const ignored of [
      { plan: BillingPlan.SCALE, endsAt: FUTURE, revokedAt: PAST },
      { plan: BillingPlan.SCALE, endsAt: PAST, revokedAt: null },
    ]) {
      const result = resolveBillingEntitlement(subscription({ manualAccess: ignored }), "PAID", NOW);
      assert.equal(result.manualActive, false);
      assert.equal(result.allowed, false);
    }
  });

  it("BETA libera tudo como antes, sem Free e sem cota, qualquer que seja a versão dos termos", () => {
    for (const terms of [null, "V2"]) {
      const open = resolveBillingEntitlement(subscription({ pricingTermsVersion: terms }), "BETA", NOW);
      assert.equal(open.allowed, true);
      assert.equal(open.entitlementSource, null);
      assert.equal(open.accessPlan, "PRO");
      assert.equal(open.orderLimit, null);
    }
    const manual = resolveBillingEntitlement(
      subscription({ manualAccess: { plan: BillingPlan.SCALE, endsAt: null, revokedAt: null } }),
      "BETA",
      NOW,
    );
    assert.equal(manual.entitlementSource, "MANUAL");
    assert.equal(manual.accessPlan, "SCALE");
  });
});

describe("termos comerciais", () => {
  it("normaliza a versão persistida: nulo e desconhecido são legado", () => {
    assert.equal(normalizeBillingTermsVersion(null), "LEGACY");
    assert.equal(normalizeBillingTermsVersion(undefined), "LEGACY");
    assert.equal(normalizeBillingTermsVersion("V1"), "LEGACY");
    assert.equal(normalizeBillingTermsVersion("V2"), "V2");
  });

  it("assinatura nova só é v2 quando a ativação persistida existe, sem depender de relógio", () => {
    assert.equal(termsForNewSubscription(null), null);
    assert.equal(termsForNewSubscription(undefined), null);
    assert.equal(termsForNewSubscription(new Date("2099-01-01T00:00:00.000Z")), "V2");
    assert.equal(termsForNewSubscription(new Date("2026-01-01T00:00:00.000Z")), "V2");
  });

  it("coorte de cadastro sem trial usa a data do usuário e a ativação persistida", () => {
    const activatedAt = new Date("2026-11-01T00:00:00.000Z");
    assert.equal(freePlanEligibility(activatedAt, new Date("2026-11-01T00:00:00.000Z")), true);
    assert.equal(freePlanEligibility(activatedAt, new Date("2026-11-05T00:00:00.000Z")), true);
    assert.equal(freePlanEligibility(activatedAt, new Date("2026-10-31T23:59:59.999Z")), null);
    assert.equal(freePlanEligibility(null, new Date("2026-11-05T00:00:00.000Z")), null);
    assert.equal(freePlanEligibility(undefined, new Date("2026-11-05T00:00:00.000Z")), null);
    assert.equal(freePlanEligibility(activatedAt, null), null);
    assert.equal(freePlanEligibility(activatedAt, undefined), null);
  });

  const activated = new Date("2026-11-01T00:00:00.000Z");
  const base = {
    currentTerms: null,
    plansV2ActivatedAt: activated,
    paidAt: activated,
    eventType: "purchase_approved",
    currentPlan: "START",
    currentInterval: "MONTHLY",
    nextPlan: "START",
    nextInterval: "MONTHLY",
  };

  it("contrato legado migra para v2 na compra nova ou na troca de plano ou periodicidade", () => {
    assert.equal(termsAfterPurchase(base), "V2");
    assert.equal(termsAfterPurchase({ ...base, eventType: "subscription_renewed", nextPlan: "PRO" }), "V2");
    assert.equal(
      termsAfterPurchase({ ...base, eventType: "subscription_renewed", nextInterval: "ANNUAL" }),
      "V2",
    );
  });

  it("renovação igual, cancelamento, recusa, reembolso e chargeback mantêm o contrato legado", () => {
    assert.equal(termsAfterPurchase({ ...base, eventType: "subscription_renewed" }), null);
    assert.equal(
      termsAfterPurchase({ ...base, eventType: "subscription_renewed", nextPlan: undefined, nextInterval: undefined }),
      null,
    );
    for (const eventType of [
      "subscription_canceled",
      "purchase_refused",
      "subscription_renewal_refused",
      "refund",
      "chargeback",
    ]) {
      assert.equal(termsAfterPurchase({ ...base, eventType, nextPlan: "PRO" }), null, eventType);
    }
  });

  it("não migra antes da ativação e não regrava quando já é v2", () => {
    assert.equal(termsAfterPurchase({ ...base, plansV2ActivatedAt: null }), null);
    assert.equal(termsAfterPurchase({ ...base, plansV2ActivatedAt: undefined }), null);
    assert.equal(termsAfterPurchase({ ...base, currentTerms: "V2" }), null);
    assert.equal(termsAfterPurchase({ ...base, paidAt: new Date(activated.getTime() - 1) }), null);
    assert.equal(termsAfterPurchase({ ...base, paidAt: null }), null);
  });
});

describe("cota mensal de pedidos", () => {
  it("usa o mês civil de São Paulo e vira em 00:00 de São Paulo, não em UTC", () => {
    const beforeMidnight = orderQuotaPeriod(new Date("2026-11-01T02:59:59.999Z"));
    assert.equal(beforeMidnight.periodKey, "2026-10");
    assert.equal(beforeMidnight.resetsAt.toISOString(), "2026-11-01T03:00:00.000Z");
    const afterMidnight = orderQuotaPeriod(new Date("2026-11-01T03:00:00.000Z"));
    assert.equal(afterMidnight.periodKey, "2026-11");
    assert.equal(afterMidnight.resetsAt.toISOString(), "2026-12-01T03:00:00.000Z");
  });

  it("vira o ano em dezembro", () => {
    const december = orderQuotaPeriod(new Date("2026-12-15T12:00:00.000Z"));
    assert.equal(december.periodKey, "2026-12");
    assert.equal(december.resetsAt.toISOString(), "2027-01-01T03:00:00.000Z");
  });

  it("o último pedido do limite é permitido e o seguinte bloqueia (51, 201 e 1.501)", () => {
    for (const limit of [50, 200, 1500]) {
      const at = evaluateOrderQuota({ limit, usage: { used: limit, ready: true }, now: NOW });
      assert.equal(at.blocked, false, `${limit}`);
      assert.equal(at.remaining, 0);
      const over = evaluateOrderQuota({ limit, usage: { used: limit + 1, ready: true }, now: NOW });
      assert.equal(over.blocked, true, `${limit + 1}`);
      assert.equal(over.remaining, 0);
      assert.equal(over.metering, "ACTIVE");
    }
    const below = evaluateOrderQuota({ limit: 50, usage: { used: 10, ready: true }, now: NOW });
    assert.equal(below.remaining, 40);
  });

  it("sem limite nunca mede nem bloqueia; medição ausente ou incompleta não inventa used e fica indisponível (nunca liberada)", () => {
    const unlimited = evaluateOrderQuota({ limit: null, usage: { used: 999_999, ready: true }, now: NOW });
    assert.equal(unlimited.blocked, false);
    assert.equal(unlimited.metering, "NOT_ACTIVE");
    assert.equal(unlimited.used, null);
    assert.equal(unlimited.unavailable, false);
    assert.equal(unlimited.remaining, null);
    for (const usage of [null, undefined, { used: 999, ready: false }]) {
      const notReady = evaluateOrderQuota({ limit: 50, usage, now: NOW });
      assert.equal(notReady.metering, "NOT_READY");
      assert.equal(notReady.used, null);
      assert.equal(notReady.remaining, null);
      assert.equal(notReady.blocked, false);
      assert.equal(notReady.unavailable, true);
      assert.equal(notReady.limit, 50);
    }
  });

  it("calcula a competência e os limites do mês de São Paulo a partir de um instante e de uma chave", () => {
    assert.equal(orderQuotaPeriodKeyOf(new Date("2026-11-01T02:59:59.999Z")), "2026-10");
    assert.equal(orderQuotaPeriodKeyOf(new Date("2026-11-01T03:00:00.000Z")), "2026-11");
    assert.equal(orderQuotaPeriodKeyOf(new Date("2026-12-31T23:59:59.000Z")), "2026-12");
    const december = orderQuotaPeriodBounds("2026-12");
    assert.equal(december.from.toISOString(), "2026-12-01T03:00:00.000Z");
    assert.equal(december.to.toISOString(), "2027-01-01T03:00:00.000Z");
    const november = orderQuotaPeriodBounds("2026-11");
    assert.equal(november.to.getTime(), orderQuotaPeriodBounds("2026-12").from.getTime());
  });
});

type Where = Record<string, any>;

/** Interpretador mínimo do filtro Prisma gerado por reconcileBillingAccess, para provar paridade com a fonte pura. */
function matches(row: BillingEntitlementInput, where: Where): boolean {
  if (where.OR && !where.OR.some((clause: Where) => matches(row, clause))) return false;
  if ("freePlanEligible" in where && where.freePlanEligible !== (row.freePlanEligible ?? null)) return false;
  if (where.manualAccess) {
    const manual = row.manualAccess;
    const condition = where.manualAccess.is;
    if (!manual || manual.revokedAt !== condition.revokedAt) return false;
    const live = condition.OR.some(
      (entry: Where) => entry.endsAt === null ? manual.endsAt === null : Boolean(manual.endsAt && manual.endsAt > entry.endsAt.gt),
    );
    if (!live) return false;
  }
  if (where.status) {
    const allowed: string[] = where.status.in ?? [where.status];
    if (!allowed.includes(row.status)) return false;
  }
  if (where.trialEndsAt && !(row.trialEndsAt > where.trialEndsAt.gt)) return false;
  if (where.accessEndsAt && !(row.accessEndsAt && row.accessEndsAt > where.accessEndsAt.gt)) return false;
  return true;
}

describe("paridade entre a fonte pura e o SQL de suspensão dos marketplaces", () => {
  it("o filtro de entitlement concede exatamente o que resolveBillingEntitlement concede no modo pago", async () => {
    let entitlementFilter: Where | undefined;
    const transaction = {
      marketplaceAccount: {
        updateMany: async (input: Where) => {
          entitlementFilter ??= input.where.NOT.user.subscription.is;
          return { count: 0 };
        },
      },
    };
    const prisma = {
      $transaction: async <T>(operation: (tx: typeof transaction) => Promise<T>) => operation(transaction),
    } as unknown as PrismaService;
    const repo = new MarketplaceAccountRepository(prisma);
    for (const freePlanAvailable of [false, true]) {
      entitlementFilter = undefined;
      await repo.reconcileBillingAccess({ now: NOW, userId: "user-1", freePlanAvailable });
      assert.ok(entitlementFilter);

      const statuses = Object.values(SubscriptionStatus);
      const dates = [null, PAST, FUTURE];
      const manuals = [
        null,
        { plan: BillingPlan.PRO, endsAt: FUTURE, revokedAt: null },
        { plan: BillingPlan.PRO, endsAt: null, revokedAt: null },
        { plan: BillingPlan.PRO, endsAt: PAST, revokedAt: null },
        { plan: BillingPlan.PRO, endsAt: FUTURE, revokedAt: PAST },
      ];
      let cases = 0;
      for (const status of statuses) {
        for (const trialEndsAt of [PAST, FUTURE]) {
          for (const accessEndsAt of dates) {
            for (const manualAccess of manuals) {
              for (const [pricingTermsVersion, freePlanEligible] of [[null, null], ["V2", null], ["V2", true], [null, true]] as const) {
                const row = { plan: BillingPlan.START, status, trialEndsAt, accessEndsAt, manualAccess, pricingTermsVersion, freePlanEligible };
                const expected = resolveBillingEntitlement(row, "PAID", NOW, freePlanAvailable).allowed;
                assert.equal(matches(row, entitlementFilter), expected, JSON.stringify(row));
                cases += 1;
              }
            }
          }
        }
      }
      assert.equal(cases, statuses.length * 2 * dates.length * manuals.length * 4);
    }
  });
});
