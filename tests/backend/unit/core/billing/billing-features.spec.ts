import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BILLING_FEATURES,
  BILLING_FEATURE_MINIMUM_PLAN,
  BILLING_PLAN_CODES,
  billingPlanIncludesFeature,
  getMinimumPlanForFeature,
  isBillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";

describe("matriz canônica de funcionalidades por plano", () => {
  it("mantém a hierarquia Start, Pro e Scale para todas as capacidades", () => {
    for (const feature of Object.values(BILLING_FEATURES)) {
      const requiredPlan = getMinimumPlanForFeature(feature);
      const requiredIndex = BILLING_PLAN_CODES.indexOf(requiredPlan);

      BILLING_PLAN_CODES.forEach((plan, index) => {
        assert.equal(
          billingPlanIncludesFeature(plan, feature),
          index >= requiredIndex,
          `${plan} divergiu para ${feature}`,
        );
      });
    }
  });

  it("posiciona fretes no Pro e inteligência de mercado no Scale", () => {
    assert.equal(
      BILLING_FEATURE_MINIMUM_PLAN.FREIGHT_MANAGEMENT,
      "PRO",
    );
    assert.equal(
      BILLING_FEATURE_MINIMUM_PLAN.MARKET_INTELLIGENCE,
      "SCALE",
    );
    assert.equal(
      billingPlanIncludesFeature("START", BILLING_FEATURES.FREIGHT_MANAGEMENT),
      false,
    );
    assert.equal(
      billingPlanIncludesFeature("PRO", BILLING_FEATURES.FREIGHT_MANAGEMENT),
      true,
    );
  });

  it("valida somente códigos de plano canônicos", () => {
    assert.equal(isBillingPlanCode("START"), true);
    assert.equal(isBillingPlanCode("PRO"), true);
    assert.equal(isBillingPlanCode("SCALE"), true);
    assert.equal(isBillingPlanCode("pro"), false);
    assert.equal(isBillingPlanCode(null), false);
  });
});
