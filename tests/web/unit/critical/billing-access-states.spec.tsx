import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: "/dashboard",
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push, replace: navigation.replace, refresh: navigation.refresh }),
  useSearchParams: () => new URLSearchParams(),
}));

import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import {
  isFreeAccess,
  isProductAccessBlockedByQuota,
  isQuotaExceeded,
  isQuotaPreparing,
  orderQuotaState,
  subscriptionIncludesFeature,
  type BillingOrderQuotaView,
  type SubscriptionAccessView,
} from "../../../../apps/web/lib/billing-access";
import { DashboardRouteGuard } from "../../../../apps/web/app/dashboard/_components/dashboard-route-guard";
import { OrderQuotaSummary, formatQuotaDate } from "../../../../apps/web/app/dashboard/_components/order-quota-summary";
import { useAuthStore, type AuthUser } from "../../../../apps/web/store/auth.store";
import {
  SubscriptionManagement,
  type SubscriptionManagementOverview,
} from "../../../../apps/web/app/dashboard/subscription/_components/subscription-management";

const RESETS = "2026-12-01T03:00:00.000Z";

function quota(overrides: Partial<BillingOrderQuotaView> = {}): BillingOrderQuotaView {
  return {
    limit: 50,
    used: 12,
    remaining: 38,
    periodKey: "2026-11",
    resetsAt: RESETS,
    metering: "ACTIVE",
    blocked: false,
    unavailable: false,
    ...overrides,
  };
}

const exceeded = quota({ used: 51, remaining: 0, blocked: true });
const preparing = quota({ used: null, remaining: null, metering: "NOT_READY", unavailable: true });

function subscription(overrides: Partial<SubscriptionAccessView> = {}) {
  return {
    allowed: true,
    plan: "START" as const,
    accessPlan: "FREE" as const,
    entitlementSource: "FREE" as const,
    productAccessAllowed: true,
    collectionAllowed: true,
    orderQuota: quota(),
    ...overrides,
  };
}

function user(sub: ReturnType<typeof subscription> | null): AuthUser {
  return {
    id: "owner-1",
    name: "Ana",
    email: "ana@example.com",
    isMember: false,
    ownerId: null,
    permissions: null,
    ownerName: null,
    subscription: sub,
  };
}

beforeEach(() => {
  navigation.pathname = "/dashboard";
  navigation.push.mockReset();
  navigation.replace.mockReset();
  navigation.refresh.mockReset();
  act(() => useAuthStore.setState({ user: null }));
});

afterEach(() => {
  cleanup();
  act(() => useAuthStore.setState({ user: null }));
});

describe("estados de acesso e cota (funções puras)", () => {
  it("classifica a cota: ilimitada, disponível, excedida e medição em preparo", () => {
    expect(orderQuotaState(null)).toBe("unlimited");
    expect(orderQuotaState({})).toBe("unlimited");
    expect(orderQuotaState(subscription({ orderQuota: quota({ limit: null, used: null, metering: "NOT_ACTIVE" }) }))).toBe("unlimited");
    expect(orderQuotaState(subscription())).toBe("available");
    expect(orderQuotaState(subscription({ orderQuota: exceeded }))).toBe("exceeded");
    expect(orderQuotaState(subscription({ orderQuota: preparing }))).toBe("preparing");
  });

  it("só considera bloqueio por cota quando o direito de acesso é válido e o produto está fechado", () => {
    const blocked = subscription({ productAccessAllowed: false, orderQuota: exceeded });
    expect(isProductAccessBlockedByQuota(blocked)).toBe(true);
    expect(isQuotaExceeded(blocked)).toBe(true);
    expect(isQuotaPreparing(blocked)).toBe(false);
    const pending = subscription({ productAccessAllowed: false, orderQuota: preparing });
    expect(isQuotaPreparing(pending)).toBe(true);
    expect(isQuotaExceeded(pending)).toBe(false);
    // Sem direito de acesso é o fluxo de pagamento, não de cota.
    expect(isProductAccessBlockedByQuota({ ...blocked, allowed: false })).toBe(false);
    expect(isProductAccessBlockedByQuota(subscription())).toBe(false);
    expect(isProductAccessBlockedByQuota(null)).toBe(false);
    // Resposta antiga sem os campos novos nunca bloqueia.
    expect(isProductAccessBlockedByQuota({ allowed: true })).toBe(false);
  });

  it("identifica o Free pelo entitlementSource, não pelo status", () => {
    expect(isFreeAccess(subscription())).toBe(true);
    expect(isFreeAccess(subscription({ entitlementSource: "TRIAL" }))).toBe(false);
    expect(isFreeAccess(null)).toBe(false);
  });

  it("recursos vêm da lista efetiva e, sem ela, do mapa do plano de acesso", () => {
    expect(subscriptionIncludesFeature(null, BILLING_FEATURES.CORE_ANALYTICS)).toBe(false);
    expect(subscriptionIncludesFeature({}, BILLING_FEATURES.CORE_ANALYTICS)).toBe(false);
    expect(subscriptionIncludesFeature({ accessPlan: "FREE" }, BILLING_FEATURES.FINANCIAL_DRE)).toBe(true);
    expect(subscriptionIncludesFeature({ accessPlan: "START" }, BILLING_FEATURES.FINANCIAL_DRE)).toBe(false);
    expect(
      subscriptionIncludesFeature(
        { accessPlan: "START", accessFeatures: [BILLING_FEATURES.FINANCIAL_DRE] },
        BILLING_FEATURES.FINANCIAL_DRE,
      ),
    ).toBe(true);
    expect(
      subscriptionIncludesFeature({ accessPlan: "PRO", accessFeatures: [] }, BILLING_FEATURES.FINANCIAL_DRE),
    ).toBe(false);
  });
});

describe("resumo de pedidos do mês", () => {
  it("mostra usados, limite, barra de progresso e a data de renovação (Free dentro da cota)", () => {
    render(<OrderQuotaSummary subscription={subscription()} />);
    expect(screen.getByText("12")).toBeDefined();
    expect(screen.getByText(/de 50 pedidos/)).toBeDefined();
    const bar = screen.getByRole("progressbar", { name: "Pedidos usados no mês" });
    expect(bar.getAttribute("aria-valuenow")).toBe("12");
    expect(bar.getAttribute("aria-valuemax")).toBe("50");
    expect(screen.getByText(/A contagem reinicia em 01\/12/)).toBeDefined();
    expect(screen.getByText(/Pedidos cancelados não contam/)).toBeDefined();
    expect(screen.queryByRole("link", { name: "Ver planos" })).toBeNull();
  });

  it("no limite exato ainda não está excedido; acima dele orienta o upgrade e garante coleta e dados", () => {
    const { unmount } = render(<OrderQuotaSummary subscription={subscription({ orderQuota: quota({ used: 50, remaining: 0 }) })} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    expect(screen.queryByRole("link", { name: "Ver planos" })).toBeNull();
    unmount();

    render(<OrderQuotaSummary subscription={subscription({ productAccessAllowed: false, orderQuota: exceeded })} />);
    expect(screen.getByText(/Você atingiu o limite do plano/)).toBeDefined();
    expect(screen.getByText(/seus pedidos continuam sendo coletados/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Ver planos" }).getAttribute("href")).toBe("#planos");
    // Acima do limite a barra nunca passa do máximo.
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
  });

  it("degustação: acima do limite mostra o consumo, o vencimento e os +15 dias, sem aviso de bloqueio", () => {
    const trial = quota({ used: 80, remaining: 0, trialEndsAt: "2026-11-25T15:30:00.000Z" });
    render(<OrderQuotaSummary subscription={subscription({ orderQuota: trial })} />);
    expect(screen.getByText("80")).toBeDefined();
    expect(screen.getByText(/\+15 dias de degustação: sem bloqueio por limite até 25\/11, 12:30/)).toBeDefined();
    expect(screen.queryByText(/Você atingiu o limite do plano/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Ver planos" })).toBeNull();
  });

  it("degustação com medição em preparo mostra o prazo sem inventar consumo", () => {
    const trial = quota({ used: null, remaining: null, metering: "NOT_READY", trialEndsAt: "2026-11-25T15:30:00.000Z" });
    render(<OrderQuotaSummary subscription={subscription({ orderQuota: trial, productAccessAllowed: true })} />);
    expect(screen.getByText(/\+15 dias de degustação/)).toBeDefined();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("sem degustação vigente nenhum texto de +15 dias aparece", () => {
    render(<OrderQuotaSummary subscription={subscription({ orderQuota: quota({ trialEndsAt: null }) })} />);
    expect(screen.queryByText(/\+15 dias/)).toBeNull();
  });

  it("medição em preparo não mostra números de uso (nunca zero) e oferece verificar novamente", () => {
    const onRetry = vi.fn();
    render(<OrderQuotaSummary subscription={subscription({ productAccessAllowed: false, orderQuota: preparing })} onRetry={onRetry} />);
    expect(screen.getByRole("status").textContent).toMatch(/preparando a medição de pedidos/);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByRole("link", { name: "Ver planos" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Verificar novamente" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("não aparece para contratos sem limite e a data respeita o fuso informado", () => {
    const { container, unmount } = render(
      <OrderQuotaSummary subscription={subscription({ orderQuota: quota({ limit: null, used: null, metering: "NOT_ACTIVE" }) })} />,
    );
    expect(container.textContent).toBe("");
    unmount();
    const none = render(<OrderQuotaSummary subscription={{ allowed: true }} />);
    expect(none.container.textContent).toBe("");
    expect(formatQuotaDate(RESETS)).toBe("01/12");
    expect(formatQuotaDate("2026-12-01T01:00:00.000Z", "UTC")).toBe("01/12");
  });
});

describe("guard de rota do dashboard com cota", () => {
  it("cota excedida em rota de produto redireciona uma única vez para a Assinatura", () => {
    navigation.pathname = "/dashboard/vendas";
    const current = user(subscription({ productAccessAllowed: false, orderQuota: exceeded }));
    const { rerender } = render(<DashboardRouteGuard initialUser={current}><p>conteúdo</p></DashboardRouteGuard>);
    expect(navigation.replace).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith("/dashboard/subscription");
    expect(screen.queryByText("conteúdo")).toBeNull();
    rerender(<DashboardRouteGuard initialUser={current}><p>conteúdo</p></DashboardRouteGuard>);
    expect(navigation.replace).toHaveBeenCalledTimes(1);
  });

  it("Assinatura, Suporte, Perfil e MCP continuam navegáveis com a cota excedida, sem laço de redirecionamento", () => {
    const current = user(subscription({ productAccessAllowed: false, orderQuota: exceeded }));
    for (const path of ["/dashboard/subscription", "/dashboard/suporte", "/dashboard/settings", "/dashboard/mcp"]) {
      cleanup();
      navigation.pathname = path;
      navigation.replace.mockReset();
      render(<DashboardRouteGuard initialUser={current}><p>conteúdo {path}</p></DashboardRouteGuard>);
      expect(screen.getByText(`conteúdo ${path}`)).toBeDefined();
      expect(navigation.replace).not.toHaveBeenCalled();
    }
  });

  it("medição em preparo mostra aviso transitório em vez de redirecionar, e permite tentar de novo", () => {
    navigation.pathname = "/dashboard/vendas";
    const current = user(subscription({ productAccessAllowed: false, orderQuota: preparing }));
    render(<DashboardRouteGuard initialUser={current}><p>conteúdo</p></DashboardRouteGuard>);
    expect(screen.getByRole("heading", { name: "Preparando a medição dos seus pedidos" })).toBeDefined();
    expect(screen.queryByText("conteúdo")).toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Ver assinatura" }).getAttribute("href")).toBe("/dashboard/subscription");
    fireEvent.click(screen.getByRole("button", { name: "Verificar novamente" }));
    expect(navigation.refresh).toHaveBeenCalledTimes(1);
  });

  it("medição em preparo não bloqueia as rotas de recuperação", () => {
    navigation.pathname = "/dashboard/suporte";
    const current = user(subscription({ productAccessAllowed: false, orderQuota: preparing }));
    render(<DashboardRouteGuard initialUser={current}><p>suporte</p></DashboardRouteGuard>);
    expect(screen.getByText("suporte")).toBeDefined();
  });

  it("Free dentro da cota e contrato sem limite abrem o produto normalmente", () => {
    navigation.pathname = "/dashboard/vendas";
    render(<DashboardRouteGuard initialUser={user(subscription())}><p>vendas</p></DashboardRouteGuard>);
    expect(screen.getByText("vendas")).toBeDefined();
    cleanup();
    render(
      <DashboardRouteGuard
        initialUser={user(subscription({ accessPlan: "SCALE", entitlementSource: "CAKTO", orderQuota: quota({ limit: null, used: null, metering: "NOT_ACTIVE" }) }))}
      >
        <p>vendas</p>
      </DashboardRouteGuard>,
    );
    expect(screen.getByText("vendas")).toBeDefined();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("sem direito de acesso continua redirecionando para a Assinatura como antes", () => {
    navigation.pathname = "/dashboard/vendas";
    const current = user({ ...subscription(), allowed: false, productAccessAllowed: false });
    render(<DashboardRouteGuard initialUser={current}><p>vendas</p></DashboardRouteGuard>);
    expect(navigation.replace).toHaveBeenCalledWith("/dashboard/subscription");
  });
});

function overview(overrides: Partial<SubscriptionManagementOverview> = {}): SubscriptionManagementOverview {
  return {
    allowed: true,
    billingMode: "PAID",
    paidModeActivatedAt: "2026-07-01T12:00:00.000Z",
    plan: "START",
    accessPlan: "FREE",
    billingInterval: "MONTHLY",
    status: "EXPIRED",
    trialStartedAt: "2026-10-01T12:00:00.000Z",
    trialEndsAt: "2026-10-16T12:00:00.000Z",
    accessEndsAt: null,
    daysRemaining: 0,
    entitlementSource: "FREE",
    productAccessAllowed: true,
    collectionAllowed: true,
    termsVersion: "V2",
    orderQuota: quota(),
    manualAccess: null,
    affiliateCode: null,
    paymentMethod: null,
    lastPaymentAt: null,
    canceledAt: null,
    checkoutConfiguredOptions: [{ plan: "START", billingInterval: "MONTHLY" }],
    hasCaktoSubscription: false,
    providerManagementConfigured: true,
    providerSyncError: false,
    providerSubscription: null,
    billingCycles: [],
    timezone: "America/Sao_Paulo",
    isMember: false,
    ownerName: null,
    ...overrides,
  };
}

describe("assinatura com Free e cota", () => {
  it("Free com status EXPIRED é apresentado como acesso válido, sem cobrança e com o resumo de pedidos", () => {
    render(<SubscriptionManagement initialOverview={overview()} />);
    expect(screen.getByRole("heading", { name: "Plano Free" })).toBeDefined();
    expect(screen.getByText("R$ 0,00")).toBeDefined();
    expect(screen.getByText("sem cobrança")).toBeDefined();
    expect(screen.queryByText("Expirada")).toBeNull();
    expect(screen.queryByText(/recuperar o acesso/)).toBeNull();
    expect(screen.getByText(/limite de 50 pedidos por mês/)).toBeDefined();
    expect(screen.getByRole("heading", { name: "Pedidos do mês" })).toBeDefined();
    expect(screen.getByText("12")).toBeDefined();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuemax")).toBe("50");
    // O Free pode contratar um plano: a escolha de plano continua disponível.
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    // O Free não é um dos planos contratáveis: nenhum cartão aparece como plano atual.
    expect(screen.queryByText("Plano atual")).toBeNull();
  });

  it("cota excedida orienta o upgrade e a lista de planos é o destino do link", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({ productAccessAllowed: false, orderQuota: exceeded })}
      />,
    );
    expect(screen.getByText(/Você atingiu o limite do plano/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Ver planos" }).getAttribute("href")).toBe("#planos");
    expect(document.getElementById("planos")).not.toBeNull();
  });

  it("medição em preparo na assinatura mostra o aviso e verificar novamente atualiza a rota", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({ productAccessAllowed: false, orderQuota: preparing })}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/preparando a medição/);
    fireEvent.click(screen.getByRole("button", { name: "Verificar novamente" }));
    expect(navigation.refresh).toHaveBeenCalledTimes(1);
  });

  it("contrato legado e Scale ilimitado não mostram o resumo de pedidos, e membros não veem o resumo", () => {
    const { unmount } = render(
      <SubscriptionManagement
        initialOverview={overview({
          plan: "START",
          accessPlan: "START",
          entitlementSource: "CAKTO",
          status: "ACTIVE",
          allowed: true,
          termsVersion: "LEGACY",
          orderQuota: quota({ limit: null, used: null, metering: "NOT_ACTIVE" }),
        })}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Pedidos do mês" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Plano Free" })).toBeNull();
    unmount();
    render(<SubscriptionManagement initialOverview={overview({ isMember: true })} />);
    expect(screen.queryByRole("heading", { name: "Pedidos do mês" })).toBeNull();
  });
});
