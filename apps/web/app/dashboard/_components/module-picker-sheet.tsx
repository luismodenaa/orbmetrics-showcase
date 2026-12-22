"use client";

import { useEffect } from "react";
import { LockKeyhole, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getNavItemAvailabilityLabel,
  getNavItemBillingRequirement,
  isNavItemActive,
  type BottomNavModule,
  type NavItem,
} from "../_config/dashboard-nav";
import { MarketplaceAvailabilityBadge } from "./marketplace-availability-badge";
import { useAuthStore } from "@/store/auth.store";

interface ModulePickerSheetProps {
  module: BottomNavModule;
  pathname: string;
  onClose: () => void;
  onSelect: (item: NavItem) => void;
}

export function ModulePickerSheet({
  module,
  pathname,
  onClose,
  onSelect,
}: ModulePickerSheetProps) {
  const ModuleIcon = module.icon;
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
      <button
        type="button"
        className="absolute inset-0 bg-background/60 backdrop-blur-sm"
        aria-label="Fechar menu"
        onClick={onClose}
      />

      <div
        className="absolute inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-h-[min(70vh,28rem)] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        role="document"
      >
        <div className="flex items-center gap-3 border-b border-border/70 px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ModuleIcon className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Módulo
            </p>
            <h2 className="truncate text-base font-semibold text-foreground">
              {module.label}
            </h2>
          </div>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Fechar menu"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[calc(min(70vh,28rem)-4.125rem)] overflow-y-auto p-2">
          {module.items.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(pathname, item);
            const availabilityLabel = getNavItemAvailabilityLabel(item);
            const billingRequirement = getNavItemBillingRequirement(item, user);
            const accessLabel = billingRequirement?.locked
              ? billingRequirement.label
              : availabilityLabel;

            return (
              <button
                key={`${item.href}-${item.label}`}
                type="button"
                disabled={item.disabled}
                onClick={() => onSelect(item)}
                aria-current={active ? "page" : undefined}
                aria-label={
                  accessLabel
                    ? `${item.label}. ${accessLabel}`
                    : item.label
                }
                className={cn(
                  "relative flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition-colors",
                  active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  item.disabled && "cursor-not-allowed opacity-45 hover:bg-transparent",
                )}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {billingRequirement?.locked ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                    <LockKeyhole className="size-3.5" aria-hidden="true" />
                    {billingRequirement.requiredPlan === "SCALE" ? "Scale" : "Pro"}
                  </span>
                ) : item.feature ? (
                  <MarketplaceAvailabilityBadge feature={item.feature} />
                ) : item.badge ? (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
