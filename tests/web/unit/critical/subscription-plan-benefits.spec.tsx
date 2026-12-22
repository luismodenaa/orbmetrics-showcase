import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SubscriptionManagement,
  type SubscriptionManagementOverview,
} from "@/app/dashboard/subscription/_components/subscription-management";
import { getPricingPlanBenefits } from "@/lib/pricing-feature-matrix";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

function overview(
  overrides: Partial<SubscriptionManagementOverview> = {},
): SubscriptionManagementOverview {
  return {
    allowed: true,
    billingMode: "PAID",
    paidModeActivatedAt: "2026-07-01T12:00:00.000Z",
    plan: "PRO",
    accessPlan: "PRO",
    billingInterval: "MONTHLY",
    status: "ACTIVE",
    trialStartedAt: "2026-07-01T12:00:00.000Z",
    trialEndsAt: "2026-07-16T12:00:00.000Z",
    accessEndsAt: "2026-09-21T12:00:00.000Z",
    daysRemaining: 30,
    entitlementSource: "CAKTO",
    manualAccess: null,
    affiliateCode: null,
    paymentMethod: "credit_card",
    lastPaymentAt: "2026-08-21T12:00:00.000Z",
    canceledAt: null,
    checkoutConfiguredOptions: [
      { plan: "START", billingInterval: "MONTHLY" },
      { plan: "PRO", billingInterval: "MONTHLY" },
      { plan: "SCALE", billingInterval: "MONTHLY" },
    ],
    hasCaktoSubscription: true,
    providerManagementConfigured: true,
    providerSyncError: false,
    providerSubscription: {
      id: "cakto-sub-1",
      status: "active",
      amount: "97.90",
      paymentMethod: "credit_card",
      nextPaymentDate: "2026-09-21T12:00:00.000Z",
      paidPaymentsQuantity: 1,
      canceledAt: null,
    },
    billingCycles: [],
    timezone: "America/Sao_Paulo",
    isMember: false,
    ownerName: null,
    ...overrides,
  };
}

function planOption(name: "Start" | "Pro" | "Scale"): HTMLElement {
  const radio = screen.getByRole<HTMLInputElement>("radio", {
    name: `Selecionar plano ${name}`,
  });
  const option = radio.parentElement;
  if (!option) throw new Error(`Opção do plano ${name} não encontrada.`);
  return option;
}

const planSelectionFlows: Array<
  [string, Partial<SubscriptionManagementOverview>]
> = [
  [
    "beta",
    { billingMode: "BETA", status: "TRIALING", entitlementSource: null },
  ],
  [
    "checkout",
    {
      allowed: false,
      status: "EXPIRED",
      hasCaktoSubscription: false,
      providerSubscription: null,
    },
  ],
  ["alteração", {}],
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("benefícios dos planos na assinatura", () => {
  it("deriva os diferenciais da matriz comercial canônica", () => {
    expect(getPricingPlanBenefits("FREE")).toEqual([
      "Até 50 pedidos por mês",
      "Todas as funcionalidades disponíveis",
      "Multiconta",
    ]);
    expect(getPricingPlanBenefits("START")).toEqual([
      "Até 200 pedidos por mês",
      "Dashboard geral",
      "Análise de vendas",
      "Análise de produtos",
      "Lucro, custos e margem",
      "Visão básica de anúncios",
      "Multicontas: Mercado Livre e Shopee",
      "Suporte humanizado",
    ]);
    expect(getPricingPlanBenefits("PRO")).toEqual([
      "Até 1.500 pedidos por mês",
      "Tudo do Start",
      "Métricas completas de anúncios",
      "Gestão de campanhas Ads",
      "Gestão de promoções",
      "Gestão de fretes",
      "DRE financeiro",
      "Curva ABC",
      "Conexão com clientes de IA (MCP)",
      "Gestão de estoque (em breve)",
    ]);
    expect(getPricingPlanBenefits("SCALE")).toEqual([
      "Pedidos ilimitados",
      "Tudo do Pro",
      "Gerente de contas dedicado",
      "Prioridade nos pedidos de melhoria",
      "Atendimento prioritário",
      "Agente de IA integrado (em breve)",
    ]);
  });

  it("apresenta benefícios verificáveis e seleciona o plano com radio", () => {
    render(<SubscriptionManagement initialOverview={overview()} />);

    const start = within(planOption("Start"));
    const pro = within(planOption("Pro"));
    const scale = within(planOption("Scale"));

    expect(start.getByText("Controle essencial da operação.")).toBeDefined();
    expect(start.getByText("Dashboard geral")).toBeDefined();
    expect(start.getByText("Até 200 pedidos por mês")).toBeDefined();
    expect(pro.getByText("Operação completa com anúncios.")).toBeDefined();
    expect(pro.getByText("Tudo do Start")).toBeDefined();
    expect(pro.getByText("Gestão de estoque (em breve)")).toBeDefined();
    expect(scale.getByText("Operação completa sem limite de pedidos.")).toBeDefined();
    expect(scale.getByText("Tudo do Pro")).toBeDefined();
    expect(scale.getByText("Agente de IA integrado (em breve)")).toBeDefined();
    // Inteligência de mercado e ranqueamento estão fora da oferta de todos os planos.
    expect(scale.queryByText("Inteligência de mercado")).toBeNull();
    expect(scale.queryByText("Ranqueamento de anúncios e produtos")).toBeNull();

    const proRadio = screen.getByRole<HTMLInputElement>("radio", {
      name: "Selecionar plano Pro",
    });
    const scaleRadio = screen.getByRole<HTMLInputElement>("radio", {
      name: "Selecionar plano Scale",
    });
    expect(proRadio.checked).toBe(true);
    expect(scaleRadio.checked).toBe(false);

    const scaleLabel = screen
      .getByText("Selecionar plano Scale")
      .closest("label");
    if (!scaleLabel) throw new Error("Label do plano Scale não encontrado.");
    fireEvent.click(scaleLabel);

    expect(proRadio.checked).toBe(false);
    expect(scaleRadio.checked).toBe(true);
    expect(
      screen.getByRole("button", { name: "Alterar para Scale mensal" }),
    ).toBeDefined();
  });

  it.each(planSelectionFlows)(
    "reutiliza a comparação no fluxo de %s",
    (_flow, overrides) => {
      render(<SubscriptionManagement initialOverview={overview(overrides)} />);

      expect(screen.getAllByRole("radio")).toHaveLength(3);
      expect(
        within(planOption("Scale")).getByText("Agente de IA integrado (em breve)"),
      ).toBeDefined();
    },
  );

  it("mantém preço e economia anual junto aos benefícios", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({
          billingInterval: "ANNUAL",
          checkoutConfiguredOptions: [
            { plan: "START", billingInterval: "ANNUAL" },
            { plan: "PRO", billingInterval: "ANNUAL" },
            { plan: "SCALE", billingInterval: "ANNUAL" },
          ],
        })}
      />,
    );

    expect(within(planOption("Start")).getByText("Economize 10%")).toBeDefined();
    expect(within(planOption("Pro")).getByText("Economize 15%")).toBeDefined();
    expect(within(planOption("Scale")).getByText("Economize 20%")).toBeDefined();
  });

  it("mantém os benefícios legíveis com a seleção desabilitada", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({
          allowed: false,
          status: "PAST_DUE",
          accessEndsAt: "2026-08-20T12:00:00.000Z",
          providerSubscription: {
            id: "cakto-sub-1",
            status: "past_due",
            amount: "97.90",
            paymentMethod: "credit_card",
            nextPaymentDate: null,
            paidPaymentsQuantity: 1,
            canceledAt: null,
          },
        })}
      />,
    );

    for (const radio of screen.getAllByRole<HTMLInputElement>("radio")) {
      expect(radio.disabled).toBe(true);
    }
    expect(
      within(planOption("Scale")).getByText("Agente de IA integrado (em breve)"),
    ).toBeDefined();
  });
});
