import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { assertBillingFeatureAccess } from "@orbmetrics/api/common/billing-feature-access";

describe("controle de capacidade da API", () => {
  it("aceita o plano mínimo e a herança dos planos superiores", () => {
    assert.doesNotThrow(() =>
      assertBillingFeatureAccess("START", BILLING_FEATURES.ADS_BASIC),
    );
    assert.doesNotThrow(() =>
      assertBillingFeatureAccess("SCALE", BILLING_FEATURES.FREIGHT_MANAGEMENT),
    );
  });

  it("responde 403 com contrato de upgrade quando há entitlement insuficiente", () => {
    assert.throws(
      () =>
        assertBillingFeatureAccess("START", BILLING_FEATURES.ADS_ADVANCED),
      (error: unknown) => {
        const exception = error as {
          getStatus(): number;
          getResponse(): Record<string, unknown>;
        };
        assert.equal(exception.getStatus(), 403);
        assert.deepEqual(exception.getResponse(), {
          statusCode: 403,
          error: "Forbidden",
          code: "PLAN_FEATURE_REQUIRED",
          message: "Este recurso exige o plano Pro.",
          feature: BILLING_FEATURES.ADS_ADVANCED,
          currentPlan: "START",
          requiredPlan: "PRO",
        });
        return true;
      },
    );
  });
});
