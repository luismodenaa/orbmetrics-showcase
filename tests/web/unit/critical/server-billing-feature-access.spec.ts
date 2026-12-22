import { afterEach, describe, expect, it, vi } from "vitest";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";

const state = vi.hoisted(() => ({ token: "token" as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));

import { getServerBillingFeatureAccess } from "../../../../apps/web/lib/server-billing-feature-access";

afterEach(() => {
  state.token = "token";
  vi.unstubAllGlobals();
});

describe("gate server-side por plano", () => {
  it("delega autenticação ausente e falha transitória ao backend protegido", async () => {
    state.token = undefined;
    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: true });

    state.token = "token";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: true });
  });

  it("não bloqueia por resposta HTTP inválida e bloqueia plano insuficiente", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subscription: { allowed: true, accessPlan: "START" },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: true });
    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: false, requiredPlan: "PRO" });
  });

  it("permite plano suficiente e exige entitlement ativo", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subscription: { allowed: true, accessPlan: "PRO" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subscription: { allowed: false, accessPlan: "SCALE" },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: true });
    expect(
      await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED),
    ).toEqual({ allowed: false, requiredPlan: "PRO" });
  });
});

describe("gate server-side por lista efetiva de recursos", () => {
  it("Start legado mantém DRE pela lista da API; Start v2 e resposta sem lista usam o plano", async () => {
    const respond = (subscription: unknown) =>
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ subscription }) }));

    respond({
      allowed: true,
      accessPlan: "START",
      accessFeatures: [BILLING_FEATURES.CORE_ANALYTICS, BILLING_FEATURES.FINANCIAL_DRE],
    });
    expect(await getServerBillingFeatureAccess(BILLING_FEATURES.FINANCIAL_DRE)).toEqual({ allowed: true });

    respond({ allowed: true, accessPlan: "START", accessFeatures: [BILLING_FEATURES.CORE_ANALYTICS] });
    expect(await getServerBillingFeatureAccess(BILLING_FEATURES.FINANCIAL_DRE)).toEqual({
      allowed: false,
      requiredPlan: "PRO",
    });

    respond({ allowed: true, accessPlan: "FREE" });
    expect(await getServerBillingFeatureAccess(BILLING_FEATURES.FINANCIAL_DRE)).toEqual({ allowed: true });

    // Cota excedida não é falta de recurso: o guard de rota e a API cuidam do bloqueio por cota.
    respond({ allowed: true, accessPlan: "FREE", productAccessAllowed: false });
    expect(await getServerBillingFeatureAccess(BILLING_FEATURES.ADS_ADVANCED)).toEqual({ allowed: true });
  });
});
