import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingPlan, SubscriptionStatus } from "@prisma/client";
import {
  resolveMcpEntitlement,
  evaluateMcpEntitlement,
  type McpEntitlementInput,
} from "@orbmetrics/core/customer-mcp/helpers/mcp-entitlement";

const now = new Date("2026-11-11T12:00:00.000Z");
const ready = { orderUsage: { used: 0, ready: true } };
const future = new Date("2026-12-11T12:00:00.000Z");
const past = new Date("2026-10-11T12:00:00.000Z");

function subscription(overrides: Partial<McpEntitlementInput> = {}): McpEntitlementInput {
  return {
    plan: BillingPlan.START,
    status: SubscriptionStatus.TRIALING,
    trialEndsAt: past,
    accessEndsAt: null,
    pricingTermsVersion: null,
    freePlanEligible: null,
    manualAccess: null,
    ...overrides,
  };
}

describe("evaluateMcpEntitlement | termos v2 e Free", () => {
  it("contrato v2 sem trial nem pagamento tem o MCP no Free, o mesmo entitlement da API", () => {
    assert.deepEqual(evaluateMcpEntitlement(subscription({ pricingTermsVersion: "V2", freePlanEligible: true }), now, ready), {
      eligible: true,
      plan: "FREE",
      source: "FREE",
      endsAt: null,
    });
    for (const status of [SubscriptionStatus.EXPIRED, SubscriptionStatus.PAST_DUE, SubscriptionStatus.CANCELED]) {
      const result = evaluateMcpEntitlement(subscription({ pricingTermsVersion: "V2", freePlanEligible: true, status, accessEndsAt: past }), now, ready);
      assert.equal(result.eligible && result.source, "FREE");
    }
  });

  it("contrato legado expirado mantém os motivos anteriores até ativar o Free", () => {
    assert.deepEqual(evaluateMcpEntitlement(subscription(), now), { eligible: false, reason: "TRIAL_EXPIRED" });
    assert.deepEqual(
      evaluateMcpEntitlement(subscription({ status: SubscriptionStatus.ACTIVE, accessEndsAt: past }), now),
      { eligible: false, reason: "ACCESS_EXPIRED" },
    );
    assert.deepEqual(
      evaluateMcpEntitlement(subscription({ status: SubscriptionStatus.EXPIRED }), now),
      { eligible: false, reason: "SUBSCRIPTION_INACTIVE" },
    );
  });

  it("pago Start v2 e legado continuam sem MCP; Pro e Scale mantêm o plano pago", () => {
    for (const terms of [null, "V2"]) {
      assert.deepEqual(
        evaluateMcpEntitlement(
          subscription({ pricingTermsVersion: terms, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
          now,
        ),
        { eligible: false, reason: "PLAN_REQUIRED" },
      );
    }
    const pro = evaluateMcpEntitlement(
      subscription({ pricingTermsVersion: "V2", plan: BillingPlan.PRO, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
      now,
      ready,
    );
    assert.deepEqual(pro, { eligible: true, plan: "PRO", source: "PAID", endsAt: future });
  });

  it("cortesia de plano sem MCP não mascara um trial ou pagamento válido", () => {
    const startManual = { plan: BillingPlan.START, endsAt: future, revokedAt: null };
    const withTrial = evaluateMcpEntitlement(subscription({ trialEndsAt: future, manualAccess: startManual }), now);
    assert.equal(withTrial.eligible && withTrial.source, "TRIAL");
    const alone = evaluateMcpEntitlement(subscription({ manualAccess: startManual }), now, { freePlanAvailable: true });
    assert.equal(alone.eligible, false);
    const proManual = evaluateMcpEntitlement(
      subscription({ manualAccess: { plan: BillingPlan.PRO, endsAt: null, revokedAt: null } }),
      now,
    );
    assert.deepEqual(proManual, { eligible: true, plan: "PRO", source: "MANUAL", endsAt: null });
  });

  it("a cota de pedidos excedida bloqueia o MCP como as demais telas, sem alterar a elegibilidade comercial", () => {
    const over = (limit: number) => ({ orderUsage: { used: limit + 1, ready: true } });
    for (const [input, limit] of [
      [subscription({ pricingTermsVersion: "V2", freePlanEligible: true }), 50],
      [subscription({ pricingTermsVersion: "V2", trialEndsAt: future }), 1500],
      [subscription({ pricingTermsVersion: "V2", plan: BillingPlan.PRO, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }), 1500],
    ] as const) {
      assert.deepEqual(evaluateMcpEntitlement(input, now, over(limit)), {
        eligible: false,
        reason: "ORDER_QUOTA_EXCEEDED",
      });
      assert.equal(evaluateMcpEntitlement(input, now, { orderUsage: { used: limit, ready: true } }).eligible, true);
    }
    // Sem direito comercial o motivo continua sendo o comercial.
    assert.deepEqual(evaluateMcpEntitlement(subscription(), now, over(50)), {
      eligible: false,
      reason: "TRIAL_EXPIRED",
    });
  });

  it("legado e Scale nunca são bloqueados por cota; medição ausente ou incompleta num contrato limitado nega como indisponível, nunca libera", () => {
    const huge = { orderUsage: { used: 999_999, ready: true } };
    assert.equal(evaluateMcpEntitlement(subscription({ trialEndsAt: future }), now, huge).eligible, true);
    assert.equal(
      evaluateMcpEntitlement(
        subscription({ pricingTermsVersion: "V2", plan: BillingPlan.SCALE, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
        now,
        huge,
      ).eligible,
      true,
    );
    const free = subscription({ pricingTermsVersion: "V2", freePlanEligible: true });
    // Sem prova de consumo o MCP é negado de forma transitória (não é cota excedida nem falta de plano).
    for (const options of [{ orderUsage: { used: 999, ready: false } }, { orderUsage: null }, {}]) {
      assert.deepEqual(evaluateMcpEntitlement(free, now, options), { eligible: false, reason: "ORDER_QUOTA_UNAVAILABLE" });
    }
    // Contrato sem limite não depende da medição.
    assert.equal(evaluateMcpEntitlement(subscription({ trialEndsAt: future }), now, { orderUsage: null }).eligible, true);
  });
});

describe("resolveMcpEntitlement | leitura real da medição", () => {
  function access(used: number, ready = true, freePlanAvailable = false) {
    const calls: string[] = [];
    return {
      calls,
      findFreePlanAvailable: async () => {
        calls.push("free-plan");
        return freePlanAvailable;
      },
      findOrderUsage: async (ownerId: string, periodKey: string) => {
        calls.push(`${ownerId}:${periodKey}`);
        return { used, ready };
      },
    };
  }

  it("consulta a ativação só para o fallback de uma conta antiga e aplica a cota de 50 pedidos", async () => {
    const row = subscription();
    const before = access(0);
    assert.deepEqual(await resolveMcpEntitlement(before, "owner-1", row, now), {
      eligible: false, reason: "TRIAL_EXPIRED",
    });
    assert.deepEqual(before.calls, ["free-plan"]);
    const after = access(50, true, true);
    assert.deepEqual(await resolveMcpEntitlement(after, "owner-1", row, now), {
      eligible: true, plan: "FREE", source: "FREE", endsAt: null,
    });
    assert.deepEqual(after.calls, ["free-plan", "owner-1:2026-11"]);
    const exceeded = access(51, true, true);
    assert.deepEqual(await resolveMcpEntitlement(exceeded, "owner-1", row, now), {
      eligible: false, reason: "ORDER_QUOTA_EXCEEDED",
    });
  });

  it("lê a medição do owner no mês corrente de São Paulo só quando há limite e nega a partir do limite + 1", async () => {
    const free = subscription({ pricingTermsVersion: "V2", freePlanEligible: true });
    const within = access(50);
    assert.equal((await resolveMcpEntitlement(within, "owner-1", free, now)).eligible, true);
    assert.deepEqual(within.calls, ["owner-1:2026-11"]);
    const exceeded = access(51);
    assert.deepEqual(await resolveMcpEntitlement(exceeded, "owner-1", free, now), {
      eligible: false,
      reason: "ORDER_QUOTA_EXCEEDED",
    });
    const notReady = access(500, false);
    assert.deepEqual(await resolveMcpEntitlement(notReady, "owner-1", free, now), {
      eligible: false,
      reason: "ORDER_QUOTA_UNAVAILABLE",
    });
  });

  it("legado, ilimitado e sem assinatura nunca tocam as tabelas de cota", async () => {
    const probe = access(999_999);
    assert.equal((await resolveMcpEntitlement(probe, "owner-1", subscription({ trialEndsAt: future }), now)).eligible, true);
    assert.equal(
      (
        await resolveMcpEntitlement(
          probe,
          "owner-1",
          subscription({ pricingTermsVersion: "V2", plan: BillingPlan.SCALE, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
          now,
        )
      ).eligible,
      true,
    );
    assert.deepEqual(await resolveMcpEntitlement(probe, "owner-1", null, now), {
      eligible: false,
      reason: "NO_SUBSCRIPTION",
    });
    assert.deepEqual(probe.calls, []);
  });

  it("erro de leitura propaga: nunca falha aberto", async () => {
    const broken = { findFreePlanAvailable: async () => true, findOrderUsage: async () => { throw new Error("banco indisponível"); } };
    await assert.rejects(
      resolveMcpEntitlement(broken, "owner-1", subscription({ pricingTermsVersion: "V2", freePlanEligible: true }), now),
      /banco indisponível/,
    );
  });
});
