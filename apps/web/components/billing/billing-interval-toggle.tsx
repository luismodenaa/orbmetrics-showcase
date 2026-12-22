"use client";

import type { BillingInterval } from "@/lib/billing-plans";
import { cn } from "@/lib/utils";

export function BillingIntervalToggle({
  value,
  onChange,
  disabled = false,
  className,
}: {
  value: BillingInterval;
  onChange: (value: BillingInterval) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Periodicidade da assinatura"
      className={cn(
        "inline-flex rounded-xl border border-border bg-muted/50 p-1",
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={value === "MONTHLY"}
        disabled={disabled}
        onClick={() => onChange("MONTHLY")}
        className={cn(
          "min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
          value === "MONTHLY"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        Mensal
      </button>
      <button
        type="button"
        aria-pressed={value === "ANNUAL"}
        disabled={disabled}
        onClick={() => onChange("ANNUAL")}
        className={cn(
          "min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
          value === "ANNUAL"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        Anual
        <span className="ml-1.5 text-xs text-emerald-600 dark:text-emerald-400">
          até 20% off
        </span>
      </button>
    </div>
  );
}
