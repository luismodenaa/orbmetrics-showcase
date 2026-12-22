import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { JwtAuthGuard } from "@orbmetrics/api/auth/auth.guard";
import { ALLOW_EXPIRED_SUBSCRIPTION } from "@orbmetrics/api/auth/allow-expired-subscription.decorator";
import { BILLING_FEATURE_KEY } from "@orbmetrics/api/common/billing-feature.decorator";

const passportGuardPrototype = Object.getPrototypeOf(
  JwtAuthGuard.prototype,
) as { canActivate(context: unknown): Promise<boolean> };
const originalCanActivate = passportGuardPrototype.canActivate;
let passportAllowsRequest = true;

function createContext(request: Record<string, unknown>) {
  const handler = () => undefined;
  class Controller {}
  return {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as any;
}

function createGuard(options: {
  access: Record<string, unknown>;
  feature?: string;
  allowExpired?: boolean;
}) {
  const calls = { getAccess: [] as string[], reconcile: [] as string[] };
  const reflector = {
    getAllAndOverride(key: string) {
      if (key === ALLOW_EXPIRED_SUBSCRIPTION) return options.allowExpired;
      if (key === BILLING_FEATURE_KEY) return options.feature;
      return undefined;
    },
  };
  const billingService = {
    async getAccess(userId: string) {
      calls.getAccess.push(userId);
      return options.access;
    },
    async reconcileMarketplaceAccess(userId: string) {
      calls.reconcile.push(userId);
    },
  };
  return {
    guard: new JwtAuthGuard(reflector as never, billingService as never),
    calls,
  };
}

describe("JwtAuthGuard | entitlement e plano", () => {
  before(() => {
    passportGuardPrototype.canActivate = async () => passportAllowsRequest;
  });

  after(() => {
    passportGuardPrototype.canActivate = originalCanActivate;
  });

  it("responde 402 antes de avaliar capacidade quando não há entitlement", async () => {
    const { guard, calls } = createGuard({
      feature: BILLING_FEATURES.ADS_ADVANCED,
      access: { allowed: false, accessPlan: "START" },
    });
    const request = { user: { id: "member-1", ownerId: "owner-1" } };

    await assert.rejects(guard.canActivate(createContext(request)), (error: unknown) => {
      assert.equal((error as { getStatus(): number }).getStatus(), 402);
      return true;
    });
    assert.deepEqual(calls.getAccess, ["owner-1"]);
    assert.deepEqual(calls.reconcile, ["owner-1"]);
  });

  it("preserva rejeição do Passport e ignora billing para admin", async () => {
    const authentication = createGuard({
      access: { allowed: true, accessPlan: "PRO" },
    });
    passportAllowsRequest = false;
    assert.equal(
      await authentication.guard.canActivate(
        createContext({ user: { id: "owner-1" } }),
      ),
      false,
    );
    assert.deepEqual(authentication.calls.getAccess, []);

    passportAllowsRequest = true;
    const admin = createGuard({
      access: { allowed: false, accessPlan: "START" },
    });
    assert.equal(
      await admin.guard.canActivate(
        createContext({ user: { id: "admin-1", systemRole: "ADMIN" } }),
      ),
      true,
    );
    assert.deepEqual(admin.calls.getAccess, []);
  });

  it("anexa o acesso consultado e responde 403 sem efeitos externos", async () => {
    const access = { allowed: true, accessPlan: "START" };
    const { guard, calls } = createGuard({
      feature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
      access,
    });
    const request: Record<string, unknown> = { user: { id: "owner-1" } };

    await assert.rejects(guard.canActivate(createContext(request)), (error: unknown) => {
      const exception = error as {
        getStatus(): number;
        getResponse(): Record<string, unknown>;
      };
      assert.equal(exception.getStatus(), 403);
      assert.equal(exception.getResponse().code, "PLAN_FEATURE_REQUIRED");
      assert.equal(exception.getResponse().requiredPlan, "PRO");
      return true;
    });
    assert.equal(request.billingAccess, access);
    assert.deepEqual(calls.getAccess, ["owner-1"]);
    assert.deepEqual(calls.reconcile, []);
  });

  it("permite plano suficiente e preserva rotas de recuperação", async () => {
    const regular = createGuard({
      feature: BILLING_FEATURES.MARKET_INTELLIGENCE,
      access: { allowed: true, accessPlan: "SCALE" },
    });
    assert.equal(
      await regular.guard.canActivate(
        createContext({ user: { id: "owner-1" } }),
      ),
      true,
    );

    const recovery = createGuard({
      allowExpired: true,
      access: { allowed: false, accessPlan: "START" },
    });
    assert.equal(
      await recovery.guard.canActivate(
        createContext({ user: { id: "owner-1" } }),
      ),
      true,
    );
    assert.deepEqual(recovery.calls.getAccess, []);

    const noFeature = createGuard({
      access: { allowed: true, accessPlan: "START" },
    });
    assert.equal(
      await noFeature.guard.canActivate(
        createContext({ user: { id: "owner-1" } }),
      ),
      true,
    );
  });
});
