"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, Info } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { cn } from "@/lib/utils";
import type { IAdsProfitBreakdown } from "@/lib/ads-profit-breakdown";

export const MISSING_COST_CAMPAIGN_WARNING =
  "Um ou mais anúncios desta campanha estão sem custo cadastrado. Lucro e Margem Após Ads calculados sem CMV.";

export const MISSING_COST_ITEM_WARNING =
  "Produto sem custo cadastrado. Lucro e Margem Após Ads calculados sem CMV.";

function fmtMoney(n: number | null): string {
  return n === null
    ? "Indisponível"
    : `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function CompositionRows({
  breakdown,
  compact,
}: {
  breakdown: IAdsProfitBreakdown;
  compact?: boolean;
}) {
  const rows: Array<{ label: string; value: number | null; sign: "+" | "−" | "=" }> = [
    { label: "Receita Ads", value: breakdown.totalRevenue, sign: "+" },
    { label: "CMV (custo do produto)", value: breakdown.productCost, sign: "−" },
    { label: "Investimento Ads", value: breakdown.adSpend, sign: "−" },
    { label: "Taxa marketplace", value: breakdown.fees, sign: "−" },
    { label: "Frete", value: breakdown.shipping, sign: "−" },
    { label: "Impostos da conta", value: breakdown.accountTax, sign: "−" },
  ];

  return (
    <div className={cn("space-y-1.5", compact && "space-y-1")}>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-3">
          <span className={cn("text-muted-foreground", compact ? "text-[11px]" : "text-xs")}>
            <span className="tabular-nums text-muted-foreground/80 mr-1">{row.sign}</span>
            {row.label}
          </span>
          <span
            className={cn(
              "tabular-nums font-medium text-foreground shrink-0",
              compact ? "text-[11px]" : "text-xs",
              row.sign === "−" && row.value !== null && row.value > 0 && "text-destructive",
            )}
          >
            {row.sign === "−" && row.value !== null && row.value > 0 ? "−" : ""}
            {fmtMoney(row.value)}
          </span>
        </div>
      ))}
      <div className="border-t border-border/60 pt-1.5 mt-1.5 flex items-center justify-between gap-3">
        <span className={cn("font-semibold text-foreground", compact ? "text-[11px]" : "text-xs")}>
          Lucro
        </span>
        <span
          className={cn(
            "tabular-nums font-bold shrink-0",
            compact ? "text-xs" : "text-sm",
            breakdown.netProfit === null
              ? "text-muted-foreground"
              : breakdown.netProfit >= 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-destructive",
          )}
        >
          {fmtMoney(breakdown.netProfit)}
        </span>
      </div>
    </div>
  );
}

export function AdsProfitCompositionPanel({
  breakdown,
  missingCost,
}: {
  breakdown: IAdsProfitBreakdown;
  missingCost: boolean;
}) {
  const [open, setOpen] = useState(
    breakdown.netProfit !== null && breakdown.netProfit < 0,
  );

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Composição do Lucro
          </span>
          {missingCost && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              Sem CMV
            </span>
          )}
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground shrink-0">
          {open ? "Ocultar" : "Ver composição"}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <div className="border-t border-border/60 px-4 py-3 space-y-3">
          {missingCost && (
            <p className="flex gap-2 rounded-md bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              {MISSING_COST_CAMPAIGN_WARNING}
            </p>
          )}
          <CompositionRows breakdown={breakdown} />
        </div>
      )}
    </div>
  );
}

export function AdsProfitCompositionPopover({
  breakdown,
  missingCost,
  children,
}: {
  breakdown: IAdsProfitBreakdown;
  missingCost: boolean;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="inline-flex items-center gap-1 rounded-md hover:bg-muted/40 px-1 -mx-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Ver composição do lucro"
      >
        {children}
        <Info className="h-3 w-3 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-60">
          <Popover.Popup className="z-60 w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-3 shadow-lg outline-none">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              Composição do Lucro
            </p>
            {missingCost && (
              <p className="flex gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200 mb-2">
                <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                {MISSING_COST_ITEM_WARNING}
              </p>
            )}
            <CompositionRows breakdown={breakdown} compact />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function MissingCostWarningIcon({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  return (
    <span
      title={message}
      className={cn(
        "inline-flex text-amber-600 dark:text-amber-400",
        className,
      )}
      aria-label={message}
    >
      <AlertTriangle className="h-3 w-3" />
    </span>
  );
}
