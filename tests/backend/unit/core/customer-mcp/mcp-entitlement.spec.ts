import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingPlan, SubscriptionStatus } from "@prisma/client";
import {
  evaluateMcpEntitlement,
  type McpEntitlementInput,
} from "@orbmetrics/core/customer-mcp/helpers/mcp-entitlement";

const now = new Date("2026-11-08T12:00:00.000Z");
const future = new Date("2026-12-08T12:00:00.000Z");
const past = new Date("2026-10-08T12:00:00.000Z");

function subscription(overrides: Partial<McpEntitlementInput> = {}): McpEntitlementInput {
  return {
    plan: BillingPlan.START,
    status: SubscriptionStatus.TRIALING,
    trialEndsAt: past,
    accessEndsAt: null,
    manualAccess: null,
    ...overrides,
  };
}

describe("evaluateMcpEntitlement", () => {
  it("denies a missing subscription", () => {
    assert.deepEqual(evaluateMcpEntitlement(null, now), {
      eligible: false,
      reason: "NO_SUBSCRIPTION",
    });
  });

  it("accepts a paid PRO and SCALE entitlement still inside its access period", () => {
    for (const plan of [BillingPlan.PRO, BillingPlan.SCALE]) {
      const result = evaluateMcpEntitlement(
        subscription({ plan, status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
        now,
      );
      assert.deepEqual(result, { eligible: true, plan, source: "PAID", endsAt: future });
    }
    const canceled = evaluateMcpEntitlement(
      subscription({
        plan: BillingPlan.PRO,
        status: SubscriptionStatus.CANCELED,
        accessEndsAt: future,
      }),
      now,
    );
    assert.equal(canceled.eligible, true);
  });

  it("denies START even with a valid paid period, and a lapsed paid period", () => {
    assert.deepEqual(
      evaluateMcpEntitlement(
        subscription({ status: SubscriptionStatus.ACTIVE, accessEndsAt: future }),
        now,
      ),
      { eligible: false, reason: "PLAN_REQUIRED" },
    );
    for (const accessEndsAt of [past, now, null]) {
      assert.deepEqual(
        evaluateMcpEntitlement(
          subscription({
            plan: BillingPlan.SCALE,
            status: SubscriptionStatus.ACTIVE,
            accessEndsAt,
          }),
          now,
        ),
        { eligible: false, reason: "ACCESS_EXPIRED" },
      );
    }
  });

  it("treats a valid trial as PRO even when the chosen plan is START (beta or not)", () => {
    assert.deepEqual(
      evaluateMcpEntitlement(
        subscription({ plan: BillingPlan.START, trialEndsAt: future }),
        now,
      ),
      { eligible: true, plan: "PRO", source: "TRIAL", endsAt: future },
    );
  });

  it("denies an expired trial, including the exact expiry instant", () => {
    for (const trialEndsAt of [past, now]) {
      assert.deepEqual(evaluateMcpEntitlement(subscription({ trialEndsAt }), now), {
        eligible: false,
        reason: "TRIAL_EXPIRED",
      });
    }
  });

  it("denies inactive statuses regardless of dates", () => {
    for (const status of [
      SubscriptionStatus.PAST_DUE,
      SubscriptionStatus.EXPIRED,
      SubscriptionStatus.REFUNDED,
    ]) {
      assert.deepEqual(
        evaluateMcpEntitlement(
          subscription({ status, plan: BillingPlan.PRO, trialEndsAt: future, accessEndsAt: future }),
          now,
        ),
        { eligible: false, reason: "SUBSCRIPTION_INACTIVE" },
      );
    }
  });

  it("grants only active manual PRO/SCALE access and ignores revoked, expired or START grants", () => {
    const base = { status: SubscriptionStatus.EXPIRED as SubscriptionStatus };
    const permanent = evaluateMcpEntitlement(
      subscription({
        ...base,
        manualAccess: { plan: BillingPlan.SCALE, endsAt: null, revokedAt: null },
      }),
      now,
    );
    assert.deepEqual(permanent, { eligible: true, plan: "SCALE", source: "MANUAL", endsAt: null });
    const cases = [
      { plan: BillingPlan.PRO, endsAt: past, revokedAt: null },
      { plan: BillingPlan.PRO, endsAt: now, revokedAt: null },
      { plan: BillingPlan.PRO, endsAt: future, revokedAt: past },
      { plan: BillingPlan.START, endsAt: future, revokedAt: null },
    ];
    for (const manualAccess of cases) {
      assert.equal(evaluateMcpEntitlement(subscription({ ...base, manualAccess }), now).eligible, false);
    }
  });

  it("re-evaluates the same subscription differently between calls as time and facts change", () => {
    const trial = subscription({ trialEndsAt: new Date(now.getTime() + 1_000) });
    assert.equal(evaluateMcpEntitlement(trial, now).eligible, true);
    assert.equal(evaluateMcpEntitlement(trial, new Date(now.getTime() + 1_000)).eligible, false);
    const downgraded = subscription({
      plan: BillingPlan.START,
      status: SubscriptionStatus.ACTIVE,
      accessEndsAt: future,
    });
    assert.equal(evaluateMcpEntitlement(downgraded, now).eligible, false);
  });
});
