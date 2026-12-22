import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/dashboard/subscription", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => nav }));
vi.mock("next/link", () => ({ default: ({ prefetch, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean }) => <a {...props} data-prefetch={String(prefetch)} /> }));
vi.mock("next/image", () => ({ default: ({ priority: _priority, ...props }: React.ComponentProps<"img"> & { priority?: boolean }) => <img {...props} /> }));
vi.mock("../../../../apps/web/app/dashboard/_components/notification-bell", () => ({ NotificationBell: () => null }));
import { Sidebar } from "../../../../apps/web/app/dashboard/_components/sidebar";
import { AppTopbar } from "../../../../apps/web/app/dashboard/_components/app-topbar";
import { ModuleSubnav } from "../../../../apps/web/app/dashboard/_components/module-subnav";
import { DashboardRouteGuard } from "../../../../apps/web/app/dashboard/_components/dashboard-route-guard";
import { useAuthStore, type AuthUser } from "../../../../apps/web/store/auth.store";

const user: AuthUser = { id: "user-1", name: "Usuario Teste", email: "test@example.com", isMember: false, subscription: { allowed: false, plan: "PRO", accessPlan: "PRO" } };
afterEach(() => { cleanup(); useAuthStore.getState().clearUser(); vi.clearAllMocks(); });

function expectNoPrefetch() {
  // Base UI renders some navigation anchors with role=button. Check all hrefs.
  const links = document.querySelectorAll("a[href]");
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link.getAttribute("data-prefetch")).toBe("false");
}

describe("unpaid navigation", () => {
  for (const pathname of ["/dashboard", "/dashboard/vendas", "/dashboard/empresas"]) {
    it(`redirects ${pathname} before mounting operational effects`, async () => {
      nav.pathname = pathname;
      const load = vi.fn();
      function OperationalPage() { useEffect(load, []); return <div>Operacao</div>; }
      render(<DashboardRouteGuard initialUser={user}><OperationalPage /></DashboardRouteGuard>);
      await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dashboard/subscription"));
      expect(load).not.toHaveBeenCalled();
      expect(screen.queryByText("Operacao")).toBeNull();
    });
  }
  it("emite uma única navegação enquanto a assinatura ainda não abriu", async () => {
    nav.pathname = "/dashboard";
    const view = (currentUser: AuthUser) => (
      <DashboardRouteGuard initialUser={currentUser}><div>Operacao</div></DashboardRouteGuard>
    );
    const result = render(<StrictMode>{view(user)}</StrictMode>);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledTimes(1));

    result.rerender(<StrictMode>{view({ ...user })}</StrictMode>);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });
  it("libera a rota de recuperação e permite novo redirecionamento após sair dela", async () => {
    nav.pathname = "/dashboard/vendas";
    const view = render(
      <DashboardRouteGuard initialUser={user}><div>Recuperação</div></DashboardRouteGuard>,
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Recuperação")).toBeNull();

    nav.pathname = "/dashboard/subscription";
    view.rerender(
      <DashboardRouteGuard initialUser={user}><div>Recuperação</div></DashboardRouteGuard>,
    );
    expect(screen.getByText("Recuperação")).toBeDefined();
    expect(nav.replace).toHaveBeenCalledTimes(1);

    nav.pathname = "/dashboard/empresas";
    view.rerender(
      <DashboardRouteGuard initialUser={user}><div>Recuperação</div></DashboardRouteGuard>,
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledTimes(2));
    expect(nav.replace).toHaveBeenLastCalledWith("/dashboard/subscription");
    expect(screen.queryByText("Recuperação")).toBeNull();
  });
  for (const pathname of ["/dashboard/subscription", "/dashboard/settings", "/dashboard/mcp", "/dashboard/suporte/ticket-1"]) {
    it(`keeps ${pathname} accessible without redirecting to itself`, () => {
      nav.pathname = pathname;
      render(<DashboardRouteGuard initialUser={user}><div>Recuperacao</div></DashboardRouteGuard>);
      expect(screen.getByText("Recuperacao")).toBeDefined();
      expect(nav.replace).not.toHaveBeenCalled();
    });
  }
  it("preserves paid access", () => {
    nav.pathname = "/dashboard/vendas";
    render(<DashboardRouteGuard initialUser={{ ...user, subscription: { plan: "PRO", accessPlan: "PRO", allowed: true } }}><div>Operacao</div></DashboardRouteGuard>);
    expect(screen.getByText("Operacao")).toBeDefined();
    expect(nav.replace).not.toHaveBeenCalled();
  });
  it("does not prefetch the desktop sidebar, brand or operation settings", () => {
    nav.pathname = "/dashboard/subscription";
    render(<Sidebar initialUser={user} />);
    expectNoPrefetch();
    expect(document.querySelectorAll('a[href="/dashboard/mcp"]').length).toBeGreaterThan(0);
  });
  it("does not prefetch module tabs", () => {
    nav.pathname = "/dashboard/vendas";
    render(<ModuleSubnav initialUser={user} />);
    expectNoPrefetch();
  });
  it("does not prefetch tablet navigation or account recovery links", async () => {
    nav.pathname = "/dashboard/subscription";
    render(<AppTopbar initialUser={user} />);
    expectNoPrefetch();
    fireEvent.click(screen.getByRole("button", { name: "Abrir navegação" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeDefined());
    expectNoPrefetch();
    fireEvent.click(screen.getByRole("button", { name: "Fechar navegação" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu da conta" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Assinatura" })).toBeDefined());
    expectNoPrefetch();
  });
});
