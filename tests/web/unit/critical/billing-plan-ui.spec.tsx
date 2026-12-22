import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: "/dashboard/ads",
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push, replace: navigation.replace }),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CartesianGrid: () => null,
  Legend: ({ formatter }: { formatter(value: string): string }) => (
    <span>{formatter("adSpend")}{formatter("totalAmount")}</span>
  ),
  Line: () => null,
  Tooltip: ({ formatter, labelFormatter }: {
    formatter(value: number, name: string): unknown;
    labelFormatter(value: string): string;
  }) => {
    formatter(100, "adSpend");
    formatter(450, "totalAmount");
    return <span>{labelFormatter("2026-08-22")}</span>;
  },
  XAxis: ({ tickFormatter }: { tickFormatter(value: string): string }) => (
    <span>{tickFormatter("2026-08-22")}</span>
  ),
  YAxis: ({ tickFormatter }: { tickFormatter(value: number): string }) => (
    <span>{tickFormatter(1_000_000)}{tickFormatter(1_000)}{tickFormatter(1)}</span>
  ),
}));

vi.mock(
  "../../../../apps/web/app/dashboard/_components/notification-bell",
  () => ({ NotificationBell: () => null }),
);

import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { useAuthStore, type AuthUser } from "../../../../apps/web/store/auth.store";
import { PlanAccessRequired } from "../../../../apps/web/app/dashboard/_components/plan-access-required";
import { AdsBasicOverviewTab } from "../../../../apps/web/app/dashboard/ads/_components/ads-basic-overview-tab";
import { ModulePickerSheet } from "../../../../apps/web/app/dashboard/_components/module-picker-sheet";
import { ModuleSubnav } from "../../../../apps/web/app/dashboard/_components/module-subnav";
import { AppTopbar } from "../../../../apps/web/app/dashboard/_components/app-topbar";
import { DashboardRouteGuard } from "../../../../apps/web/app/dashboard/_components/dashboard-route-guard";
import { DASHBOARD_NAV } from "../../../../apps/web/app/dashboard/_config/dashboard-nav";
import GestaoPage from "../../../../apps/web/app/dashboard/gestao/page";

function user(accessPlan: "START" | "PRO" | "SCALE" = "START"): AuthUser {
  return {
    id: "owner-1",
    name: "Ana Silva",
    email: "ana@example.com",
    phoneNumber: null,
    timezone: "America/Sao_Paulo",
    isMember: false,
    ownerId: null,
    permissions: null,
    ownerName: null,
    subscription: { allowed: true, plan: accessPlan, accessPlan },
  };
}

beforeEach(() => {
  navigation.pathname = "/dashboard/ads";
  navigation.push.mockReset();
  navigation.replace.mockReset();
  act(() => useAuthStore.setState({ user: user("START") }));
});

afterEach(() => {
  cleanup();
  act(() => useAuthStore.setState({ user: null }));
});

describe("interface de acesso por plano", () => {
  it("explica o plano exigido com CTA de assinatura", () => {
    render(
      <PlanAccessRequired
        feature={BILLING_FEATURES.FREIGHT_MANAGEMENT}
        requiredPlan="PRO"
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Disponível no plano Pro" }),
    ).toBeDefined();
    expect(screen.getByText(/Gestão de fretes faz parte do plano Pro/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Ver planos" }).getAttribute("href")).toBe(
      "/dashboard/subscription",
    );
  });

  it("mostra no Ads Start somente investimento, receita e sua evolução", () => {
    const { rerender } = render(
      <AdsBasicOverviewTab
        data={{
          accessLevel: "BASIC",
          kpis: { adSpend: 100, totalAmount: 450 },
          chartData: [
            { date: "2026-08-22", adSpend: 100, totalAmount: 450 },
          ],
        }}
      />,
    );

    expect(screen.getAllByText("Investimento em Ads").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Receita por Ads").length).toBeGreaterThan(0);
    expect(screen.queryByText(/ROAS|ACOS|TACOS|CTR|CAC|CPC/)).toBeNull();

    rerender(
      <AdsBasicOverviewTab
        data={{
          accessLevel: "BASIC",
          kpis: { adSpend: 0, totalAmount: 0 },
          chartData: [],
        }}
      />,
    );
    expect(screen.getByText("Sem dados para o período selecionado.")).toBeDefined();
  });

  it("identifica Pro e Scale no seletor móvel e mantém a ação navegável", () => {
    const adsModule = DASHBOARD_NAV.find((module) => module.id === "ads")!;
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <ModulePickerSheet
        module={adsModule}
        pathname="/dashboard/ads"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("button", {
        name: "Campanhas. Disponível no plano Pro",
      }),
    ).toBeDefined();
    // Posicionamento foi desativado por decisão de produto: nenhum plano o exibe no menu.
    expect(within(dialog).queryByRole("button", { name: /Posicionamento/ })).toBeNull();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Campanhas. Disponível no plano Pro",
      }),
    );
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ href: "/dashboard/ads/campanhas" }),
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();

    cleanup();
    act(() => useAuthStore.setState({ user: user("SCALE") }));
    render(
      <ModulePickerSheet
        module={adsModule}
        pathname="/dashboard/ads/campanhas"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: "Visão geral. Disponível para Mercado Livre",
      }),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: /Campanhas/ })).toBeDefined();
  });

  it("exibe cadeados na subnavegação e navegação de tablet", async () => {
    const startUser = user("START");
    const { unmount } = render(<ModuleSubnav initialUser={startUser} />);
    expect(
      screen.getByRole("link", {
        name: "Campanhas. Disponível no plano Pro",
      }),
    ).toBeDefined();
    expect(screen.queryByRole("link", { name: /Posicionamento/ })).toBeNull();
    unmount();

    render(<AppTopbar initialUser={startUser} />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir navegação" }));
    const navigationDialog = await screen.findByRole("dialog");
    expect(
      within(navigationDialog).getAllByLabelText("Disponível no plano Pro").length,
    ).toBeGreaterThan(0);
    expect(within(navigationDialog).queryByLabelText("Disponível no plano Scale")).toBeNull();

    cleanup();
    act(() => useAuthStore.setState({ user: user("SCALE") }));
    render(<ModuleSubnav initialUser={user("SCALE")} />);
    expect(
      screen.getByRole("link", {
        name: "Visão geral. Disponível para Mercado Livre",
      }),
    ).toBeDefined();
    expect(screen.getByRole("link", { name: /Campanhas/ })).toBeDefined();
  });

  it("mantém recursos bloqueados visíveis no hub de Gestão", () => {
    navigation.pathname = "/dashboard/gestao";
    render(<GestaoPage />);

    expect(screen.getByRole("link", { name: "Acessar Produtos" })).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Promoções. Disponível no plano Pro" }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Monitoramento de frete. Disponível no plano Pro",
      }),
    ).toBeDefined();
    expect(screen.getByRole("link", { name: "Acessar Equipe" })).toBeDefined();
  });

  it("bloqueia a rota no cliente e hidrata accessPlan ao recuperar o usuário", async () => {
    navigation.pathname = "/dashboard/ads/campanhas";
    const { rerender } = render(
      <DashboardRouteGuard initialUser={user("START")}>
        <span>Conteúdo avançado</span>
      </DashboardRouteGuard>,
    );
    expect(
      screen.getByRole("heading", { name: "Disponível no plano Pro" }),
    ).toBeDefined();
    expect(screen.queryByText("Conteúdo avançado")).toBeNull();

    rerender(
      <DashboardRouteGuard initialUser={user("PRO")}>
        <span>Conteúdo avançado</span>
      </DashboardRouteGuard>,
    );
    expect(screen.getByText("Conteúdo avançado")).toBeDefined();
    cleanup();

    act(() => useAuthStore.setState({ user: null }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ...user("PRO"), authPurpose: "user_access" }),
    }));
    render(
      <DashboardRouteGuard>
        <span>Conteúdo recuperado</span>
      </DashboardRouteGuard>,
    );
    await waitFor(() => expect(screen.getByText("Conteúdo recuperado")).toBeDefined());
    expect(useAuthStore.getState().user?.subscription?.accessPlan).toBe("PRO");
    vi.unstubAllGlobals();
  });
});
