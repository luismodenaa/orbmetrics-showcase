import * as assert from "node:assert/strict";
import "reflect-metadata";
import { after, before, describe, it } from "node:test";
import { validateSync } from "class-validator";
import { GUARDS_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { JwtAuthGuard } from "@orbmetrics/api/auth/auth.guard";
import { ALLOW_EXPIRED_SUBSCRIPTION } from "@orbmetrics/api/auth/allow-expired-subscription.decorator";
import { BILLING_FEATURE_KEY } from "@orbmetrics/api/common/billing-feature.decorator";
import { assertBillingFeatureAccess } from "@orbmetrics/api/common/billing-feature-access";
import { DashboardController } from "@orbmetrics/api/dashboard/dashboard.controller";
import { FinancialController } from "@orbmetrics/api/financial/financial.controller";
import { CreateCheckoutDto } from "@orbmetrics/api/billing/dto/create-checkout.dto";
import { BillingController } from "@orbmetrics/api/billing/billing.controller";
import { ChangeBillingPlanDto } from "@orbmetrics/api/billing/dto/change-billing-plan.dto";
import { AdminBillingManualAccessDto } from "@orbmetrics/api/admin/dto/admin-billing-manual-access.dto";

const passportGuardPrototype = Object.getPrototypeOf(JwtAuthGuard.prototype) as {
  canActivate(context: unknown): Promise<boolean>;
};
const originalCanActivate = passportGuardPrototype.canActivate;

it("publica apenas o estado da oferta pela rota pública de billing", async () => {
  const offer = { plansV2Available: true };
  const controller = new BillingController({ getPublicOffer: async () => offer } as never);
  assert.equal(Reflect.getMetadata(PATH_METADATA, controller.getPublicOffer), "public-offer");
  assert.equal(Reflect.hasMetadata(GUARDS_METADATA, controller.getPublicOffer), false);
  assert.deepEqual(await controller.getPublicOffer(), offer);
});

function createContext(request: Record<string, unknown>) {
  const handler = () => undefined;
  class Controller {}
  return {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as any;
}

function createGuard(options: { access: Record<string, unknown>; feature?: string; allowExpired?: boolean }) {
  const calls = { reconcile: [] as string[] };
  const reflector = {
    getAllAndOverride(key: string) {
      if (key === ALLOW_EXPIRED_SUBSCRIPTION) return options.allowExpired;
      if (key === BILLING_FEATURE_KEY) return options.feature;
      return undefined;
    },
  };
  const billingService = {
    async getAccess() {
      return options.access;
    },
    async reconcileMarketplaceAccess(userId: string) {
      calls.reconcile.push(userId);
    },
  };
  return { guard: new JwtAuthGuard(reflector as never, billingService as never), calls };
}

function forbiddenCode(error: unknown) {
  const exception = error as { getStatus(): number; getResponse(): Record<string, unknown> };
  return { status: exception.getStatus(), body: exception.getResponse() };
}

describe("guard | planos v2, Free e cota de pedidos", () => {
  before(() => {
    passportGuardPrototype.canActivate = async () => true;
  });
  after(() => {
    passportGuardPrototype.canActivate = originalCanActivate;
  });

  it("usa a lista efetiva de recursos: Start legado mantém DRE e Start v2 recebe 403 pedindo o Pro", async () => {
    const legacy = createGuard({
      feature: BILLING_FEATURES.FINANCIAL_DRE,
      access: {
        allowed: true,
        productAccessAllowed: true,
        accessPlan: "START",
        accessFeatures: [BILLING_FEATURES.CORE_ANALYTICS, BILLING_FEATURES.FINANCIAL_DRE],
      },
    });
    assert.equal(await legacy.guard.canActivate(createContext({ user: { id: "owner-1" } })), true);

    const v2 = createGuard({
      feature: BILLING_FEATURES.FINANCIAL_DRE,
      access: {
        allowed: true,
        productAccessAllowed: true,
        accessPlan: "START",
        accessFeatures: [BILLING_FEATURES.CORE_ANALYTICS],
      },
    });
    await assert.rejects(v2.guard.canActivate(createContext({ user: { id: "owner-1" } })), (error: unknown) => {
      const { status, body } = forbiddenCode(error);
      assert.equal(status, 403);
      assert.equal(body.code, "PLAN_FEATURE_REQUIRED");
      assert.equal(body.requiredPlan, "PRO");
      return true;
    });
  });

  it("o Free passa por qualquer recurso e não é tratado como plano inferior", async () => {
    for (const feature of Object.values(BILLING_FEATURES)) {
      const { guard } = createGuard({
        feature,
        access: { allowed: true, accessPlan: "FREE" },
      });
      assert.equal(await guard.canActivate(createContext({ user: { id: "owner-1" } })), true, feature);
    }
    assert.doesNotThrow(() => assertBillingFeatureAccess("FREE", BILLING_FEATURES.MARKET_INTELLIGENCE));
    assert.throws(() => assertBillingFeatureAccess("START", BILLING_FEATURES.FINANCIAL_DRE));
  });

  it("cota excedida responde 402 próprio, sem reconciliar marketplaces e preservando a coleta", async () => {
    const access = {
      allowed: true,
      collectionAllowed: true,
      productAccessAllowed: false,
      accessPlan: "FREE",
      orderQuota: { limit: 50, used: 51, blocked: true },
    };
    const { guard, calls } = createGuard({ feature: BILLING_FEATURES.CORE_ANALYTICS, access });
    await assert.rejects(guard.canActivate(createContext({ user: { id: "member-1", ownerId: "owner-1" } })), (error: unknown) => {
      const { status, body } = forbiddenCode(error);
      assert.equal(status, 402);
      assert.equal(body.code, "ORDER_QUOTA_EXCEEDED");
      assert.equal(body.subscription, access);
      return true;
    });
    assert.deepEqual(calls.reconcile, []);
  });

  it("medição ainda não pronta responde 503 transitório próprio, sem afirmar cota excedida e sem reconciliar marketplaces", async () => {
    const access = {
      allowed: true,
      collectionAllowed: true,
      productAccessAllowed: false,
      accessPlan: "FREE",
      orderQuota: { limit: 50, used: null, blocked: false, unavailable: true, metering: "NOT_READY" },
    };
    const { guard, calls } = createGuard({ feature: BILLING_FEATURES.CORE_ANALYTICS, access });
    await assert.rejects(guard.canActivate(createContext({ user: { id: "owner-1" } })), (error: unknown) => {
      const { status, body } = forbiddenCode(error);
      assert.equal(status, 503);
      assert.equal(body.code, "ORDER_QUOTA_UNAVAILABLE");
      assert.equal(body.subscription, access);
      return true;
    });
    assert.deepEqual(calls.reconcile, []);
    const recovery = createGuard({ allowExpired: true, access });
    assert.equal(await recovery.guard.canActivate(createContext({ user: { id: "owner-1" } })), true);
  });

  it("Assinatura, Suporte e Perfil continuam acessíveis com a cota excedida", async () => {
    const { guard } = createGuard({
      allowExpired: true,
      access: { allowed: true, productAccessAllowed: false, accessPlan: "FREE" },
    });
    assert.equal(await guard.canActivate(createContext({ user: { id: "owner-1" } })), true);
  });

  it("sem entitlement continua sendo o 402 de pagamento com reconciliação, diferente do 402 de cota", async () => {
    const { guard, calls } = createGuard({
      access: { allowed: false, productAccessAllowed: false, accessPlan: "START" },
    });
    await assert.rejects(guard.canActivate(createContext({ user: { id: "owner-1" } })), (error: unknown) => {
      const { status, body } = forbiddenCode(error);
      assert.equal(status, 402);
      assert.equal(body.code, undefined);
      return true;
    });
    assert.deepEqual(calls.reconcile, ["owner-1"]);
  });
});

function methodFeature(controller: Function, method: string): unknown {
  return Reflect.getMetadata(
    BILLING_FEATURE_KEY,
    (controller as { prototype: Record<string, unknown> }).prototype[method],
  );
}

describe("recursos do Pro nas rotas", () => {
  it("DRE e Curva ABC exigem o recurso próprio e o restante do financeiro segue no básico", () => {
    assert.equal(methodFeature(FinancialController, "getDre"), BILLING_FEATURES.FINANCIAL_DRE);
    assert.equal(methodFeature(FinancialController, "recomputeDre"), BILLING_FEATURES.FINANCIAL_DRE);
    assert.equal(methodFeature(DashboardController, "abc"), BILLING_FEATURES.SALES_ABC_CURVE);
    assert.equal(
      Reflect.getMetadata(BILLING_FEATURE_KEY, FinancialController),
      BILLING_FEATURES.CORE_ANALYTICS,
    );
    assert.equal(methodFeature(FinancialController, "createEntry"), undefined);
  });
});

describe("whitelist de planos de checkout", () => {
  it("rejeita FREE em checkout, troca de plano e cortesia manual", () => {
    const checkout = Object.assign(new CreateCheckoutDto(), { plan: "FREE" });
    const change = Object.assign(new ChangeBillingPlanDto(), { plan: "FREE", billingInterval: "MONTHLY" });
    const manual = Object.assign(new AdminBillingManualAccessDto(), { plan: "FREE", mode: "PERMANENT", reason: "Cortesia" });
    for (const dto of [checkout, change, manual]) {
      const errors = validateSync(dto).filter((error) => error.property === "plan");
      assert.equal(errors.length, 1, dto.constructor.name);
    }
    assert.equal(validateSync(Object.assign(new CreateCheckoutDto(), { plan: "PRO" })).length, 0);
  });
});
