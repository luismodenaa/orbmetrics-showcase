"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { MoreHorizontal, Settings2 } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAuthStore, type AuthUser } from "@/store/auth.store";
import {
  filterNavItems,
  getNavModuleAvailability,
  getBottomNavModules,
  getDashboardModules,
  isBottomNavModuleActive,
  isNavModuleActive,
  CUSTOMER_MCP_NAV,
  OPERATION_SETTINGS_NAV,
  type BottomNavModule,
  type NavItem,
} from "../_config/dashboard-nav";
import { ModulePickerSheet } from "./module-picker-sheet";

function SidebarLink({
  href,
  label,
  icon: Icon,
  active,
  availability,
}: {
  href: string;
  label: string;
  icon: NavItem["icon"];
  active: boolean;
  availability?: { badge: string; label: string } | null;
}) {
  const link = (
    <Link
      prefetch={false}
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={availability ? `${label}. ${availability.label}` : label}
      className={cn(
        "group relative flex h-11 items-center justify-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[1440px]:justify-start",
        active
          ? "bg-primary/12 text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {active ? (
        <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-primary" />
      ) : null}
      <Icon
        className={cn(
          "size-4.5 shrink-0",
          active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
        )}
        aria-hidden="true"
      />
      <span className="hidden min-w-0 flex-1 items-center gap-2 min-[1440px]:flex">
        <span className="truncate">{label}</span>
        {availability ? (
          <span
            className="ml-auto shrink-0 rounded-full border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary"
            aria-label={availability.label}
            title={availability.label}
          >
            {availability.badge}
          </span>
        ) : null}
      </span>
    </Link>
  );

  return (
    <Tooltip
      content={availability ? `${label} · ${availability.label}` : label}
      side="right"
    >
      <span className="block min-[1440px]:contents">{link}</span>
    </Tooltip>
  );
}

function OperationSettingsLink({ active }: { active: boolean }) {
  const link = (
    <Link
      prefetch={false}
      href="/dashboard/empresas"
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex min-h-12 items-center justify-center gap-3 rounded-xl px-3 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[1440px]:justify-start",
        active
          ? "bg-primary/12 text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {active ? (
        <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-primary" />
      ) : null}
      <Settings2
        className={cn(
          "size-4.5 shrink-0",
          active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
        )}
        aria-hidden="true"
      />
      <span className="hidden min-w-0 min-[1440px]:block">
        <span className="block truncate text-sm font-medium text-foreground">Configurações</span>
        <span className="block truncate text-xs text-muted-foreground">Operação</span>
      </span>
    </Link>
  );

  return (
    <Tooltip content="Configurações da operação" side="right">
      <span className="block min-[1440px]:contents">{link}</span>
    </Tooltip>
  );
}

function BottomNav({ initialUser }: { initialUser?: AuthUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const storedUser = useAuthStore((state) => state.user);
  const user = initialUser ?? storedUser ?? null;
  const modules = useMemo(() => getBottomNavModules(user), [user]);
  const mainModules = modules.slice(0, 4);
  const remainingModules = modules.slice(4);
  const operationItems = filterNavItems(OPERATION_SETTINGS_NAV, user);
  const moreItems: NavItem[] = [
    ...remainingModules.map((module) => ({
      ...module.items[0],
      label: module.label,
      icon: module.icon,
    })),
    CUSTOMER_MCP_NAV,
    ...(operationItems.length > 0
      ? [
          {
            href: operationItems[0].href,
            label: "Configurações",
            icon: Settings2,
            exact: false,
            ownerOnly: true,
          } satisfies NavItem,
        ]
      : []),
  ];
  const moreModule: BottomNavModule = {
    id: "more",
    label: "Mais",
    icon: MoreHorizontal,
    items: moreItems,
  };
  const [openModule, setOpenModule] = useState<BottomNavModule | null>(null);

  useEffect(() => setOpenModule(null), [pathname]);

  return (
    <>
      {openModule ? (
        <ModulePickerSheet
          module={openModule}
          pathname={pathname}
          onClose={() => setOpenModule(null)}
          onSelect={(item) => {
            setOpenModule(null);
            router.push(item.href);
          }}
        />
      ) : null}

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card/95 backdrop-blur md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {mainModules.map((module) => {
          const Icon = module.icon;
          const active = isBottomNavModuleActive(pathname, module);
          const availability = getNavModuleAvailability(module);
          return (
            <button
              key={module.id}
              type="button"
              aria-current={active ? "page" : undefined}
              aria-label={
                availability
                  ? `${module.label}. ${availability.label}`
                  : module.label
              }
              onClick={() => router.push(module.items[0].href)}
              className={cn(
                "flex min-h-15 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              <span className="flex max-w-full items-center gap-1">
                <span className="truncate">{module.label}</span>
                {availability ? (
                  <span
                    className="rounded-full border border-primary/25 bg-primary/8 px-1 py-0.5 text-[8px] font-semibold leading-none text-primary"
                    aria-label={availability.label}
                    title={availability.label}
                  >
                    {availability.badge}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
        {moreItems.length > 0 ? (
          <button
            type="button"
            aria-expanded={Boolean(openModule)}
            onClick={() => setOpenModule(moreModule)}
            className={cn(
              "flex min-h-15 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors",
              isBottomNavModuleActive(pathname, moreModule)
                ? "text-primary"
                : "text-muted-foreground",
            )}
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
            <span>Mais</span>
          </button>
        ) : null}
      </nav>
    </>
  );
}

export function Sidebar({ initialUser }: { initialUser?: AuthUser | null }) {
  const pathname = usePathname();
  const storedUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const user = initialUser ?? storedUser ?? null;
  const modules = useMemo(() => getDashboardModules(user), [user]);
  const operationItems = filterNavItems(OPERATION_SETTINGS_NAV, user);
  const operationActive = operationItems.some((item) =>
    pathname === item.href || pathname.startsWith(`${item.href}/`),
  );

  useEffect(() => {
    if (initialUser) setUser(initialUser);
  }, [initialUser, setUser]);

  return (
    <>
      <aside className="hidden h-dvh w-18 shrink-0 flex-col border-r border-border bg-card lg:flex min-[1440px]:w-56">
        <div className="flex h-16 shrink-0 items-center justify-center border-b border-border px-3 min-[1440px]:justify-start min-[1440px]:px-5">
          <Link prefetch={false} href="/dashboard" aria-label="OrbMetrics" className="flex items-center justify-center">
            <Image
              src="/icone-orbmetrics.svg"
              alt=""
              width={32}
              height={32}
              className="size-8 shrink-0 min-[1440px]:hidden"
              priority
            />
            <Image
              src="/orbmetrics-themedark.svg"
              alt=""
              width={430}
              height={100}
              className="hidden h-auto w-[148px] dark:min-[1440px]:block"
              priority
            />
            <Image
              src="/orbmetrics-themelight.svg"
              alt=""
              width={430}
              height={100}
              className="hidden h-auto w-[148px] min-[1440px]:block dark:min-[1440px]:hidden"
              priority
            />
          </Link>
        </div>

        <nav aria-label="Módulos" className="flex flex-1 flex-col gap-1 overflow-y-auto p-2.5">
          {modules.map((module) => {
            const availability = getNavModuleAvailability(module);
            return (
              <SidebarLink
                key={module.id}
                href={module.items[0].href}
                label={module.label}
                icon={module.icon}
                active={isNavModuleActive(pathname, module)}
                availability={availability}
              />
            );
          })}
        </nav>

        <div className="border-t border-border p-2.5">
          <SidebarLink
            href={CUSTOMER_MCP_NAV.href}
            label={CUSTOMER_MCP_NAV.label}
            icon={CUSTOMER_MCP_NAV.icon}
            active={pathname === CUSTOMER_MCP_NAV.href}
          />
        </div>

        {operationItems.length > 0 ? (
          <div className="border-t border-border p-2.5">
            <OperationSettingsLink active={operationActive} />
          </div>
        ) : null}
      </aside>
      <BottomNav initialUser={initialUser} />
    </>
  );
}
