"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import {
  ChevronDown,
  LockKeyhole,
  LogOut,
  Menu,
  Settings2,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import { useAuthStore, type AuthUser } from "@/store/auth.store";
import {
  ACCOUNT_NAV,
  CUSTOMER_MCP_NAV,
  filterNavItems,
  getDashboardModules,
  getNavItemBillingRequirement,
  isNavItemActive,
  isNavModuleActive,
  OPERATION_SETTINGS_NAV,
} from "../_config/dashboard-nav";
import { NotificationBell } from "./notification-bell";

function initialsFor(name: string | null | undefined): string {
  if (!name?.trim()) return "?";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function TabletNavigation({ user }: { user: AuthUser | null }) {
  const pathname = usePathname();
  const modules = useMemo(() => getDashboardModules(user), [user]);
  const operationItems = filterNavItems(OPERATION_SETTINGS_NAV, user);

  return (
    <Dialog.Root>
      <Dialog.Trigger
        aria-label="Abrir navegação"
        className="hidden size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex lg:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Viewport className="fixed inset-0 z-50 flex justify-start">
          <Dialog.Popup className="flex h-dvh w-[min(22rem,88vw)] flex-col border-r border-border bg-card shadow-2xl transition-transform duration-200 data-ending-style:-translate-x-full data-starting-style:-translate-x-full">
            <div className="flex h-16 items-center justify-between border-b border-border px-5">
              <div>
                <Dialog.Title className="text-base font-semibold text-foreground">
                  Navegação
                </Dialog.Title>
                <Dialog.Description className="text-xs text-muted-foreground">
                  Módulos da operação
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Fechar navegação"
                className="flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4.5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <nav className="flex-1 space-y-5 overflow-y-auto p-4" aria-label="Módulos">
              {modules.map((module) => (
                <div key={module.id}>
                  <p className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">
                    {module.label}
                  </p>
                  <div className="space-y-1">
                    {module.items.map((item) => {
                      const Icon = item.icon;
                      const active = isNavItemActive(pathname, item);
                      const billingRequirement = getNavItemBillingRequirement(
                        item,
                        user,
                      );
                      return (
                        <Dialog.Close
                          key={item.href}
                          nativeButton={false}
                          render={<Link prefetch={false} href={item.href} />}
                          className={cn(
                            "flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                            active
                              ? "bg-primary/12 text-primary"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4.5" aria-hidden="true" />
                          <span className="min-w-0 flex-1">{item.label}</span>
                          {billingRequirement?.locked ? (
                            <span
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                              aria-label={billingRequirement.label}
                            >
                              <LockKeyhole className="size-3.5" aria-hidden="true" />
                              {billingRequirement.requiredPlan === "SCALE"
                                ? "Scale"
                                : "Pro"}
                            </span>
                          ) : null}
                        </Dialog.Close>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="border-t border-border pt-4">
                <Dialog.Close
                  nativeButton={false}
                  render={<Link prefetch={false} href={CUSTOMER_MCP_NAV.href} />}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                    pathname === CUSTOMER_MCP_NAV.href
                      ? "bg-primary/12 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <CUSTOMER_MCP_NAV.icon className="size-4.5" aria-hidden="true" />
                  {CUSTOMER_MCP_NAV.label}
                </Dialog.Close>
              </div>
              {operationItems.length > 0 ? (
                <div className="border-t border-border pt-4">
                  <p className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">
                    Configurações da operação
                  </p>
                  {operationItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavItemActive(pathname, item);
                    return (
                      <Dialog.Close
                        key={item.href}
                        nativeButton={false}
                        render={<Link prefetch={false} href={item.href} />}
                        className={cn(
                          "flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary/12 text-primary"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <Icon className="size-4.5" aria-hidden="true" />
                        {item.label}
                      </Dialog.Close>
                    );
                  })}
                </div>
              ) : null}
            </nav>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AccountMenu({ user }: { user: AuthUser | null }) {
  const router = useRouter();
  const clearUser = useAuthStore((state) => state.clearUser);
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    clearUser();
    setOpen(false);
    router.push("/login");
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label="Abrir menu da conta"
        className="flex h-11 max-w-55 items-center gap-2 rounded-xl px-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/16 text-xs font-semibold text-primary">
          {initialsFor(user?.name)}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block truncate text-sm font-medium text-foreground">
            {user?.name ?? "Minha conta"}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {user?.email ?? ""}
          </span>
        </span>
        <ChevronDown className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="z-60">
          <Popover.Popup className="w-[min(19rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-2 shadow-2xl outline-none">
            <div className="border-b border-border px-2 py-2.5 sm:hidden">
              <p className="truncate text-sm font-medium text-foreground">
                {user?.name ?? "Minha conta"}
              </p>
              <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
            </div>
            <div className="py-1">
              {ACCOUNT_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    prefetch={false}
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-y border-border px-3 py-2">
              <span className="text-sm text-muted-foreground">Tema</span>
              <ThemeToggle />
            </div>
            <div className="pt-1">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <LogOut className="size-4" aria-hidden="true" />
                {loggingOut ? "Saindo…" : "Sair"}
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function AppTopbar({ initialUser }: { initialUser?: AuthUser | null }) {
  const pathname = usePathname();
  const storedUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const user = initialUser ?? storedUser ?? null;
  const activeModule = useMemo(
    () => getDashboardModules(user).find((module) => isNavModuleActive(pathname, module)),
    [pathname, user],
  );

  useEffect(() => {
    if (initialUser) setUser(initialUser);
  }, [initialUser, setUser]);

  return (
    <header className="relative z-30 flex h-16 shrink-0 items-center justify-between border-b border-border bg-background/92 px-3 backdrop-blur sm:px-5 lg:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <TabletNavigation user={user} />
        <Link prefetch={false} href="/dashboard" className="flex items-center gap-2 lg:hidden" aria-label="OrbMetrics">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/14 text-sm font-bold text-primary">
            O
          </span>
        </Link>
        <div className="hidden min-w-0 lg:block">
          <p className="truncate text-sm font-medium text-foreground">
            {activeModule?.label ?? "OrbMetrics"}
          </p>
          <p className="text-xs text-muted-foreground">Central de operação</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {user?.authPurpose !== "support_access" ? <NotificationBell /> : null}
        <AccountMenu user={user} />
      </div>
    </header>
  );
}
