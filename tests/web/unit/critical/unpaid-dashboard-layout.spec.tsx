import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  pathname: "/dashboard",
  token: "session-token",
  redirect: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
  headers: async () => ({
    get: (name: string) => (name === "x-pathname" ? state.pathname : null),
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (pathname: string) => {
    state.redirect(pathname);
    throw new Error(`redirect:${pathname}`);
  },
}));

vi.mock("@/lib/permissions", () => ({
  getDashboardRouteAccess: () => null,
  getFirstAccessibleDashboardPath: () => "/dashboard",
  getBillingRouteAccess: () => ({ allowed: true }),
  userCanAccessRoute: () => true,
}));

vi.mock("@/app/dashboard/_components/sidebar", () => ({
  Sidebar: () => null,
}));
vi.mock("@/app/dashboard/_components/app-topbar", () => ({
  AppTopbar: () => null,
}));
vi.mock("@/app/dashboard/_components/module-subnav", () => ({
  ModuleSubnav: () => null,
}));
vi.mock("@/app/dashboard/_components/auth-guard", () => ({
  AuthGuard: () => null,
}));
vi.mock("@/app/dashboard/_components/pwa-push-bootstrap", () => ({
  PwaPushBootstrap: () => null,
}));
vi.mock("@/app/dashboard/_components/sales-digest-report-dialog", () => ({
  SalesDigestReportDialog: () => null,
}));
vi.mock("@/app/dashboard/_components/in-app-announcement-dialog", () => ({
  InAppAnnouncementDialog: () => null,
}));
vi.mock("@/app/dashboard/_components/dashboard-route-guard", () => ({
  DashboardRouteGuard: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("@/app/dashboard/_components/plan-access-required", () => ({
  PlanAccessRequired: () => null,
}));

import DashboardLayout from "@/app/dashboard/layout";

const unpaidUser = {
  id: "user-1",
  name: "Usuário Teste",
  email: "teste@orbmetrics.example",
  subscription: {
    allowed: false,
    plan: "PRO",
    accessPlan: "PRO",
  },
};

const paidUser = {
  ...unpaidUser,
  subscription: { ...unpaidUser.subscription, allowed: true },
};

function mockCurrentUser(user: typeof unpaidUser) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => user,
    }),
  );
}

async function renderLayout() {
  return DashboardLayout({ children: <div>Conteúdo operacional</div> });
}

afterEach(() => {
  state.pathname = "/dashboard";
  state.token = "session-token";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("layout com assinatura inativa", () => {
  it("não redireciona a assinatura usando um pathname antigo do layout", async () => {
    // O layout pode ter sido criado em /dashboard e reutilizado pelo Next na recuperação.
    state.pathname = "/dashboard";
    mockCurrentUser(unpaidUser);

    await expect(renderLayout()).resolves.toBeTruthy();
    expect(state.redirect).not.toHaveBeenCalled();
  });
  for (const pathname of [
    "/dashboard",
    "/dashboard/vendas",
    "/dashboard/empresas",
  ]) {
    it(`deixa o guard cliente decidir o acesso à rota ${pathname}`, async () => {
      state.pathname = pathname;
      mockCurrentUser(unpaidUser);

      await expect(renderLayout()).resolves.toBeTruthy();
      expect(state.redirect).not.toHaveBeenCalled();
    });
  }

  for (const pathname of [
    "/dashboard/subscription",
    "/dashboard/subscription/",
    "/dashboard/settings",
    "/dashboard/suporte/ticket-1",
  ]) {
    it(`mantém a rota de recuperação ${pathname} acessível`, async () => {
      state.pathname = pathname;
      mockCurrentUser(unpaidUser);

      await expect(renderLayout()).resolves.toBeTruthy();
      expect(state.redirect).not.toHaveBeenCalled();
    });
  }

  it("preserva o acesso operacional de uma assinatura ativa", async () => {
    state.pathname = "/dashboard/vendas";
    mockCurrentUser(paidUser);

    await expect(renderLayout()).resolves.toBeTruthy();
    expect(state.redirect).not.toHaveBeenCalled();
  });
});
