import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const consent = vi.hoisted(() => ({ navigate: vi.fn() }));
const capture = vi.hoisted(() => vi.fn());

vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a>,
}));
vi.mock("@/components/cookie-consent/cookie-consent-context", () => ({
  useCookieConsent: () => ({ navigatePricingWithMarketing: consent.navigate }),
}));
vi.mock("@/lib/analytics-vendors", () => ({ capturePosthogEvent: capture }));

import {
  BILLING_COMING_SOON_BY_PLAN,
  BILLING_PLAN_FEATURES,
  BILLING_FEATURES,
} from "@orbmetrics/core/billing/billing-features";
import {
  PLAN_OFFER_ORDER,
  getPlanOffer,
  orderLimitLabel,
  planOfferLines,
  OFFER_FEATURE_ROWS,
} from "../../../../apps/web/lib/plan-offer";
import { PricingCards } from "../../../../apps/web/app/(marketing)/_components/sections/pricing-cards";
import { PricingPlansClient } from "../../../../apps/web/app/pricing/_components/pricing-plans-client";

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  consent.navigate.mockReset();
  capture.mockReset();
});

describe("oferta pública derivada do catálogo", () => {
  it("apresenta os quatro planos na ordem Free, Start, Pro e Scale com os limites de pedidos", () => {
    expect(PLAN_OFFER_ORDER).toEqual(["FREE", "START", "PRO", "SCALE"]);
    expect(PLAN_OFFER_ORDER.map(orderLimitLabel)).toEqual([
      "Até 50 pedidos por mês",
      "Até 200 pedidos por mês",
      "Até 1.500 pedidos por mês",
      "Pedidos ilimitados",
    ]);
  });

  it("cada plano lista só o que acrescenta e herda o anterior, sem listar recursos fora da oferta", () => {
    const free = getPlanOffer("FREE");
    expect(free.inherits).toBeNull();
    expect(free.highlights).toEqual(["Todas as funcionalidades disponíveis", "Multiconta"]);
    expect(free.comingSoon).toEqual([]);

    const start = getPlanOffer("START");
    expect(start.inherits).toBeNull();
    expect(start.highlights).toContain("Dashboard geral");
    expect(start.highlights).not.toContain("DRE financeiro");

    const pro = getPlanOffer("PRO");
    expect(pro.inherits).toBe("Start");
    expect(pro.highlights).toEqual(
      expect.arrayContaining(["DRE financeiro", "Curva ABC", "Gestão de fretes", "Gestão de campanhas Ads"]),
    );
    expect(pro.highlights).not.toContain("Dashboard geral");

    const scale = getPlanOffer("SCALE");
    expect(scale.inherits).toBe("Pro");
    expect(scale.highlights).toEqual([
      "Gerente de contas dedicado",
      "Prioridade nos pedidos de melhoria",
      "Atendimento prioritário",
    ]);
    // Inteligência de mercado é um recurso do catálogo, mas não faz parte da oferta de nenhum plano.
    expect(BILLING_PLAN_FEATURES.SCALE).toContain(BILLING_FEATURES.MARKET_INTELLIGENCE);
    expect(OFFER_FEATURE_ROWS.some((row) => row.feature === BILLING_FEATURES.MARKET_INTELLIGENCE)).toBe(false);
  });

  it("estoque e agente de IA vêm do catálogo como em breve e são marcados nas linhas", () => {
    expect(BILLING_COMING_SOON_BY_PLAN.PRO).toEqual(["INVENTORY_MANAGEMENT"]);
    expect(planOfferLines(getPlanOffer("PRO")).filter((line) => line.comingSoon)).toEqual([
      { label: "Gestão de estoque", comingSoon: true },
    ]);
    expect(planOfferLines(getPlanOffer("SCALE")).filter((line) => line.comingSoon)).toEqual([
      { label: "Agente de IA integrado", comingSoon: true },
    ]);
    expect(planOfferLines(getPlanOffer("FREE")).some((line) => line.comingSoon)).toBe(false);
  });
});

function card(name: string): HTMLElement {
  const heading = screen.getAllByRole("heading", { level: 3 }).find((node) => node.textContent === name);
  const article = heading?.closest("article");
  if (!article) throw new Error(`card ${name} não encontrado`);
  return article;
}

function expectLandingOrderLimits() {
  for (const [plan, limit] of [
    ["Free", "Até 50 pedidos por mês"],
    ["Start", "Até 200 pedidos por mês"],
    ["Pro", "Até 1.500 pedidos por mês"],
    ["Scale", "Pedidos ilimitados"],
  ]) {
    const benefits = within(card(plan)).getAllByRole("listitem");
    expect(benefits[0]?.textContent).toBe(limit);
  }
}

describe("landing: cards dos quatro planos", () => {
  it("mostra o Free em breve sem abrir cadastro e preserva a oferta paga legada", () => {
    render(<PricingCards plansV2Available={false} />);
    const free = within(card("Free"));
    expect(free.getByText("R$ 0,00")).toBeTruthy();
    expect(free.getByText("Até 50 pedidos por mês")).toBeTruthy();
    expect(free.getByText("Plano gratuito em breve")).toBeTruthy();
    const signup = free.getByRole<HTMLButtonElement>("button", { name: "Criar conta" });
    expect(signup.disabled).toBe(true);
    signup.click();
    expect(consent.navigate).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expectLandingOrderLimits();
    expect(screen.getByText(/Os limites de Start e Pro passam a valer com a ativação do Free/)).toBeTruthy();
    expect(screen.queryByText(/15 dias/i)).toBeNull();
    expect(within(card("Start")).getByText("DRE financeiro")).toBeTruthy();
    expect(within(card("Start")).getByRole<HTMLButtonElement>("button", { name: /Começar com Start/ }).disabled).toBe(false);
  });
  it("mostra Free sem cobrança, preços pagos atuais, limites e itens em breve identificados", () => {
    render(<PricingCards plansV2Available />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent)).toEqual([
      "Free",
      "Start",
      "Pro",
      "Scale",
    ]);
    const free = within(card("Free"));
    expect(free.getByText("R$ 0,00")).toBeDefined();
    expect(free.getByText("sem cobrança")).toBeDefined();
    expect(free.getByText("Até 50 pedidos por mês")).toBeDefined();
    expect(free.getByText(/Disponível para contas novas e existentes/)).toBeDefined();
    expect(within(card("Start")).getByText("R$ 49,90")).toBeDefined();
    expect(within(card("Pro")).getByText("R$ 97,90")).toBeDefined();
    expect(within(card("Scale")).getByText("R$ 197,90")).toBeDefined();
    expectLandingOrderLimits();
    screen.getByRole("button", { name: /Anual/ }).click();
    expectLandingOrderLimits();
    expect(within(card("Pro")).getByText("Gestão de estoque (em breve)")).toBeDefined();
    expect(within(card("Scale")).getByText("Agente de IA integrado (em breve)")).toBeDefined();
    expect(screen.queryByText(/inteligência de mercado/i)).toBeNull();
  });

  it("o Free leva direto ao cadastro e mantém os CTAs pagos", () => {
    render(<PricingCards plansV2Available />);
    within(card("Free")).getByRole("button", { name: /Criar conta/ }).click();
    expect(consent.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ href: "/register", plan: "Free", valueBrl: 0 }),
    );
    within(card("Start")).getByRole("button", { name: /Começar com Start/ }).click();
    expect(consent.navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ href: "/register", plan: "Start", valueBrl: 49.9 }),
    );
  });
});

describe("página de preços: cards dos quatro planos", () => {
  it("mostra o Free em breve e mantém os recursos legados dos planos pagos", () => {
    render(<PricingPlansClient plansV2Available={false} />);
    expect(screen.getByRole("heading", { name: "Free" })).toBeTruthy();
    expect(screen.getByText("R$ 0,00")).toBeTruthy();
    expect(screen.getByText("Até 50 pedidos por mês")).toBeTruthy();
    expect(screen.getByText("Plano gratuito em breve")).toBeTruthy();
    const signup = screen.getByRole<HTMLButtonElement>("button", { name: "Criar conta" });
    expect(signup.disabled).toBe(true);
    signup.click();
    expect(consent.navigate).not.toHaveBeenCalled();
    expect(screen.queryByText(/até 200 pedidos|até 1\.500 pedidos|15 dias/i)).toBeNull();
    expect(screen.getByText("Curva ABC")).toBeTruthy();
  });
  it("lista os quatro planos com limite, preço e rótulo em breve, sem linhas negativas", () => {
    render(<PricingPlansClient plansV2Available />);
    expect(screen.getByText("sem cobrança")).toBeDefined();
    expect(screen.getByText("Até 1.500 pedidos por mês")).toBeDefined();
    expect(screen.getByText("Pedidos ilimitados")).toBeDefined();
    expect(screen.getByText("Gestão de estoque (em breve)")).toBeDefined();
    expect(screen.getByText("Agente de IA integrado (em breve)")).toBeDefined();
    expect(screen.getByText(/Disponível para contas novas e existentes/)).toBeDefined();
    expect(screen.queryByText(/inteligência de mercado/i)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Criar conta|Começar com Start|Escolher Pro|Ir para Scale/ })).toHaveLength(4);
    screen.getByRole("button", { name: "Criar conta" }).click();
    expect(consent.navigate).toHaveBeenCalledWith(expect.objectContaining({ href: "/register", plan: "Free", valueBrl: 0 }));
  });
});
