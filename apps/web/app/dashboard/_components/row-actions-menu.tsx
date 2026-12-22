"use client";

import { Popover } from "@base-ui/react/popover";
import { MoreHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface RowAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
}

export function RowActionsMenu({
  actions,
  label = "Abrir ações",
}: {
  actions: RowAction[];
  label?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={label}
        className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-60">
          <Popover.Popup className="w-44 rounded-xl border border-border bg-card p-1.5 shadow-xl outline-none">
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <Popover.Close
                  key={action.label}
                  disabled={action.disabled}
                  onClick={action.onSelect}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
                    action.tone === "danger" && "text-destructive hover:bg-destructive/10",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {action.label}
                </Popover.Close>
              );
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
