"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuthStore, type AuthUser } from "@/store/auth.store";
import {
  filterNavItems,
  getNavItemAvailabilityLabel,
  getNavItemBillingRequirement,
  getModuleForPath,
  isNavItemActive,
  OPERATION_SETTINGS_NAV,
} from "../_config/dashboard-nav";
import { MarketplaceAvailabilityBadge } from "./marketplace-availability-badge";

export function ModuleSubnav({ initialUser }: { initialUser?: AuthUser | null }) {
  const pathname = usePathname();
  const storedUser = useAuthStore((state) => state.user);
  const user = initialUser ?? storedUser ?? null;
  const module = useMemo(() => getModuleForPath(pathname, user), [pathname, user]);
  const operationItems = filterNavItems(OPERATION_SETTINGS_NAV, user);
  const isOperationSettings = operationItems.some((item) =>
    isNavItemActive(pathname, item),
  );
  const items = isOperationSettings ? operationItems : module?.items ?? [];

  if (items.length < 2) return null;

  return (
    <nav
      aria-label={isOperationSettings ? "Configurações da operação" : module?.label}
      className="-mx-4 mb-6 overflow-x-auto border-b border-border px-4 sm:-mx-5 sm:px-5 lg:-mx-6 lg:px-6"
    >
      <div className="flex min-w-max gap-1">
        {items.map((item) => {
          const active = isNavItemActive(pathname, item);
          const availabilityLabel = getNavItemAvailabilityLabel(item);
          const billingRequirement = getNavItemBillingRequirement(item, user);
          const accessLabel = billingRequirement?.locked
            ? billingRequirement.label
            : availabilityLabel;
          return (
            <Link
              prefetch={false}
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={
                accessLabel
                  ? `${item.label}. ${accessLabel}`
                  : item.label
              }
              className={cn(
                "relative flex h-11 items-center px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {billingRequirement?.locked ? (
                <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <LockKeyhole className="size-3.5" aria-hidden="true" />
                  {billingRequirement.requiredPlan === "SCALE" ? "Scale" : "Pro"}
                </span>
              ) : item.feature ? (
                <MarketplaceAvailabilityBadge
                  feature={item.feature}
                  className="ml-1.5"
                />
              ) : item.badge ? (
                <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted-foreground">
                  {item.badge}
                </span>
              ) : null}
              {active ? (
                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary" />
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
