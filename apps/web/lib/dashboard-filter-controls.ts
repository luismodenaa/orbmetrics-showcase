import { cn } from "@/lib/utils";

/**
 * Controles compactos em pílula (altura ~30px), alinhados ao AccountScopeSelector
 * e ao trilho de período: fundo muted, sem borda de cabelo, cantos totalmente arredondados.
 */
const pillShell =
  "box-border h-9 min-h-9 rounded-lg border border-border bg-background text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11 max-sm:min-h-11";

export const dashboardFilterSegmentedTrackClassName =
  "flex h-9 items-center gap-0.5 rounded-lg border border-border bg-background p-0.5";

export function dashboardFilterSegmentClassName(active: boolean) {
  return cn(
    "flex h-8 cursor-pointer items-center rounded-md px-3 text-xs font-medium transition-colors",
    active
      ? "bg-background text-foreground shadow-sm"
      : "text-muted-foreground hover:text-foreground",
  );
}

export function dashboardFilterTriggerClassName(active: boolean) {
  return cn(
    "flex h-9 min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "border-primary/40 bg-primary/12 text-primary"
      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
  );
}

export const dashboardFilterSelectClassName = cn(
  pillShell,
  "shrink-0 cursor-pointer px-3 text-muted-foreground hover:text-foreground",
);

export const dashboardFilterTextInputClassName = cn(
  pillShell,
  "min-w-0 px-3 text-foreground placeholder:text-muted-foreground",
);

export const dashboardFilterSearchInputClassName = cn(
  pillShell,
  "w-full min-w-0 pl-9 pr-8 text-foreground placeholder:text-muted-foreground",
);

export const dashboardFilterSecondaryButtonClassName = cn(
  pillShell,
  "flex shrink-0 cursor-pointer items-center gap-1.5 px-3 text-muted-foreground hover:text-foreground",
);

/** Inputs nativos type="date" | "month" em barras de filtro (fora de modais). */
export const dashboardFilterNativeDateOrMonthInputClassName = cn(
  pillShell,
  "cursor-pointer px-3 text-foreground",
);

/** Conteúdo do menu flutuante (lista de contas, selects custom, etc.). */
export const dashboardFilterDropdownPanelClassName =
  "rounded-xl border border-border bg-card py-1 shadow-lg";
