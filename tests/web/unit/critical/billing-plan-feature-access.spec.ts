import { describe, expect, it } from "vitest";
import {
  BILLING_FEATURES,
  BILLING_PLAN_CODES,
  billingPlanIncludesFeature,
} from "@orbmetrics/core/billing/billing-features";
import {
  getBillingRouteAccess,
  getDashboardRouteAccess,
  getFirstAccessibleDashboardPath,
  userCanAccessRoute,
} from "../../../../apps/web/lib/permissions";
import {
  DASHBOARD_NAV,
  getNavItemBillingRequirement,
} from "../../../../apps/web/app/dashboard/_config/dashboard-nav";
import {
  PRICING_FEATURE_MATRIX,
  pricingPlanIncludesFeature,
} from "../../../../apps/web/lib/pricing-feature-matrix";
import { normalizeOverviewResult } from "../../../../apps/web/lib/api/ads";
import { isAdsBasic } from "../../../../apps/web/lib/types/ads";
import { comparison } from "../../../../apps/web/app/pricing/_lib/pricing-data";

const owner = (accessPlan: "START" | "PRO" | "SCALE") => ({
  isMember: false,
  subscription: { allowed: true, accessPlan },
});

describe("controle de acesso por plano no web", () => {
  it("mapeia as rotas restritas e mantém fretes no Pro", () => {
    const freight = getDashboardRouteAccess("/dashboard/gestao/fretes");
    const positioning = getDashboardRouteAccess(
      "/dashboard/publicidade/posicionamento",
    );

    expect(getBillingRouteAccess(owner("START"), freight)).toMatchObject({
      allowed: false,
      currentPlan: "START",
      requiredPlan: "PRO",
      feature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
    });
    expect(getBillingRouteAccess(owner("PRO"), freight).allowed).toBe(true);
    expect(getBillingRouteAccess(owner("PRO"), positioning)).toMatchObject({
      allowed: false,
      requiredPlan: "SCALE",
    });
    expect(getBillingRouteAccess(owner("SCALE"), positioning).allowed).toBe(
      true,
    );
  });

  it("cobre o de/para completo de rotas do dashboard", () => {
    const expected = [
      ["/dashboard", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/desempenho", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/vendas", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/vendas/analise", BILLING_FEATURES.CORE_ANALYTICS],
      // Curva ABC e DRE passaram a recursos próprios do Pro nos termos v2 (Start legado mantém pela lista efetiva).
      ["/dashboard/vendas/analise/curva-abc", BILLING_FEATURES.SALES_ABC_CURVE],
      ["/dashboard/products", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/products/analise", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/ads", BILLING_FEATURES.ADS_BASIC],
      ["/dashboard/ads/campanhas", BILLING_FEATURES.ADS_ADVANCED],
      ["/dashboard/ads/campanhas/campaign-1", BILLING_FEATURES.ADS_ADVANCED],
      ["/dashboard/ads/anuncios", BILLING_FEATURES.ADS_ADVANCED],
      ["/dashboard/publicidade/posicionamento", BILLING_FEATURES.MARKET_INTELLIGENCE],
      ["/dashboard/financeiro", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/financeiro/movimentacoes", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/financeiro/recorrencias", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/financeiro/categorias", BILLING_FEATURES.CORE_ANALYTICS],
      ["/dashboard/financeiro/dre", BILLING_FEATURES.FINANCIAL_DRE],
      ["/dashboard/gestao/promocoes", BILLING_FEATURES.PROMOTIONS_CAMPAIGNS],
      ["/dashboard/gestao/fretes", BILLING_FEATURES.FREIGHT_MANAGEMENT],
    ] as const;

    for (const [pathname, feature] of expected) {
      const requirement = getDashboardRouteAccess(pathname);
      expect(requirement && "billingFeature" in requirement
        ? requirement.billingFeature
        : null).toBe(feature);
    }
    expect(getDashboardRouteAccess("/dashboard/gestao")).not.toBeNull();
    expect(getDashboardRouteAccess("/dashboard/equipe")).toEqual({ ownerOnly: true });
    expect(getDashboardRouteAccess("/dashboard/marketplaces")).toEqual({ ownerOnly: true });
    expect(getDashboardRouteAccess("/dashboard/empresas")).toEqual({ ownerOnly: true });
    expect(getDashboardRouteAccess("/dashboard/connect-ml")).toEqual({ ownerOnly: true });
    expect(getDashboardRouteAccess("/dashboard/settings")).toBeNull();
  });

  it("combina permissão do membro com o plano do proprietário", () => {
    const campaigns = getDashboardRouteAccess("/dashboard/ads/campanhas");
    const member = {
      isMember: true,
      permissions: { "ads.campaigns": { access: "read" as const } },
      subscription: { allowed: true, accessPlan: "START" as const },
    };

    expect(userCanAccessRoute(member, campaigns)).toBe(true);
    expect(getBillingRouteAccess(member, campaigns).allowed).toBe(false);
    expect(
      userCanAccessRoute({ ...member, permissions: {} }, campaigns),
    ).toBe(false);
  });

  it("mantém recursos superiores visíveis com requisito de upgrade", () => {
    const adsModule = DASHBOARD_NAV.find((module) => module.id === "ads");
    const campaigns = adsModule?.items.find(
      (item) => item.href === "/dashboard/ads/campanhas",
    );
    expect(campaigns).toBeDefined();
    expect(getNavItemBillingRequirement(campaigns!, owner("START"))).toEqual({
      locked: true,
      requiredPlan: "PRO",
      label: "Disponível no plano Pro",
    });
    expect(getNavItemBillingRequirement(campaigns!, owner("PRO"))).toMatchObject(
      { locked: false },
    );
    expect(
      getNavItemBillingRequirement(
        { ...campaigns!, billingFeature: undefined },
        owner("START"),
      ),
    ).toBeNull();
    expect(getNavItemBillingRequirement(campaigns!, null)).toMatchObject({
      locked: true,
    });
    expect(getFirstAccessibleDashboardPath(owner("START"))).toBe("/dashboard");
  });

  it("trata requisitos sem capacidade e fallback de membros", () => {
    expect(getBillingRouteAccess(undefined, null)).toEqual({
      allowed: true,
      currentPlan: null,
      requiredPlan: null,
      feature: null,
    });
    expect(
      getBillingRouteAccess(owner("START"), { ownerOnly: true }),
    ).toMatchObject({ allowed: true, feature: null });
    expect(
      getBillingRouteAccess(undefined, {
        anyOf: [{ screen: "sales.orders", access: "read" }],
      }),
    ).toMatchObject({ allowed: true, currentPlan: null });

    const salesMember = {
      isMember: true,
      permissions: { "sales.orders": { access: "read" as const } },
      subscription: { allowed: true, accessPlan: "START" as const },
    };
    expect(getFirstAccessibleDashboardPath(salesMember)).toBe(
      "/dashboard/vendas",
    );
    expect(
      getFirstAccessibleDashboardPath({
        ...salesMember,
        permissions: { "ads.campaigns": { access: "read" as const } },
      }),
    ).toBe("/dashboard/suporte");
  });

  it("mantém a comparação comercial em paridade com a matriz canônica", () => {
    for (const row of PRICING_FEATURE_MATRIX) {
      for (const plan of BILLING_PLAN_CODES) {
        expect(pricingPlanIncludesFeature(plan, row.feature)).toBe(
          billingPlanIncludesFeature(plan, row.feature),
        );
      }
    }
    expect(
      PRICING_FEATURE_MATRIX.find((row) => row.label === "Gestão de fretes")
        ?.feature,
    ).toBe(BILLING_FEATURES.FREIGHT_MANAGEMENT);
    expect(comparison.find((row) => row.feature === "Gestão de fretes")).toEqual({
      feature: "Gestão de fretes",
      free: true,
      start: false,
      legacyStart: false,
      pro: true,
      scale: true,
    });
  });

  it("o Free libera todos os recursos da tabela comparativa e não é um degrau inferior", () => {
    for (const row of PRICING_FEATURE_MATRIX) {
      expect(pricingPlanIncludesFeature("FREE", row.feature)).toBe(true);
    }
    expect(comparison.every((row) => row.free)).toBe(true);
    expect(comparison.find((row) => row.feature === "DRE financeiro")).toMatchObject({
      free: true,
      start: false,
      legacyStart: true,
      pro: true,
      scale: true,
    });
  });

  it("decide recursos pela lista efetiva da API: Start legado mantém DRE e Curva ABC, Start v2 não", () => {
    const dre = getDashboardRouteAccess("/dashboard/financeiro/dre");
    const abc = getDashboardRouteAccess("/dashboard/vendas/analise/curva-abc");
    const legacyStart = {
      isMember: false,
      subscription: {
        allowed: true,
        accessPlan: "START" as const,
        accessFeatures: [
          BILLING_FEATURES.CORE_ANALYTICS,
          BILLING_FEATURES.ADS_BASIC,
          BILLING_FEATURES.FINANCIAL_DRE,
          BILLING_FEATURES.SALES_ABC_CURVE,
        ],
      },
    };
    const v2Start = {
      isMember: false,
      subscription: {
        allowed: true,
        accessPlan: "START" as const,
        accessFeatures: [BILLING_FEATURES.CORE_ANALYTICS, BILLING_FEATURES.ADS_BASIC],
      },
    };
    expect(getBillingRouteAccess(legacyStart, dre).allowed).toBe(true);
    expect(getBillingRouteAccess(legacyStart, abc).allowed).toBe(true);
    expect(getBillingRouteAccess(v2Start, dre)).toMatchObject({ allowed: false, requiredPlan: "PRO" });
    expect(getBillingRouteAccess(v2Start, abc)).toMatchObject({ allowed: false, requiredPlan: "PRO" });
    // Sem a lista (resposta antiga), vale o mapa do plano de acesso.
    expect(getBillingRouteAccess(owner("START"), dre).allowed).toBe(false);
    expect(getBillingRouteAccess(owner("PRO"), dre).allowed).toBe(true);

    const financial = DASHBOARD_NAV.find((module) => module.id === "financial");
    const dreItem = financial?.items.find((item) => item.href === "/dashboard/financeiro/dre");
    const abcItem = DASHBOARD_NAV.find((module) => module.id === "sales")?.items.find(
      (item) => item.href === "/dashboard/vendas/analise/curva-abc",
    );
    expect(dreItem?.billingFeature).toBe(BILLING_FEATURES.FINANCIAL_DRE);
    expect(abcItem?.billingFeature).toBe(BILLING_FEATURES.SALES_ABC_CURVE);
    expect(getNavItemBillingRequirement(dreItem!, legacyStart)).toMatchObject({ locked: false });
    expect(getNavItemBillingRequirement(dreItem!, v2Start)).toMatchObject({ locked: true, requiredPlan: "PRO" });
  });

  it("descarta métricas Pro quando o backend informa contrato BASIC", () => {
    const basic = normalizeOverviewResult({
        accessLevel: "BASIC",
        kpis: {
          adSpend: 100,
          totalAmount: 450,
          roas: 4.5,
          acos: 22.2,
        },
        chartData: [
          {
            date: "2026-08-22",
            adSpend: 100,
            totalAmount: 450,
            organicUnitsAmount: 900,
          },
        ],
        alerts: [{ type: "warning", message: "não pode vazar", count: 1 }],
      });
    expect(basic).toEqual({
      accessLevel: "BASIC",
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: null,
      metricAvailability: {},
      attributionModels: [],
      kpis: { adSpend: 100, totalAmount: 450 },
      chartData: [{ date: "2026-08-22", adSpend: 100, totalAmount: 450 }],
    });
    expect(isAdsBasic(basic)).toBe(true);
    expect(
      normalizeOverviewResult({ accessLevel: "BASIC", kpis: {}, chartData: null }),
    ).toEqual({
      accessLevel: "BASIC",
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: null,
      metricAvailability: {},
      attributionModels: [],
      kpis: { adSpend: 0, totalAmount: 0 },
      chartData: [],
    });
    expect(normalizeOverviewResult({ noAds: true, accessLevel: "BASIC" })).toEqual({
      noAds: true,
      accessLevel: "BASIC",
    });
    const fullEmpty = normalizeOverviewResult({ noAds: true });
    expect(fullEmpty).toEqual({ noAds: true, accessLevel: "FULL" });
    expect(isAdsBasic(fullEmpty)).toBe(false);
  });
});
