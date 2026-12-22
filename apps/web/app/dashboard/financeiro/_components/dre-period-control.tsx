"use client";

import { Popover } from "@base-ui/react/popover";
import { CalendarRange, ChevronDown } from "lucide-react";
import { fieldControlClassName } from "./financial-format";

export const DRE_MONTHS = [
  ["01", "Janeiro"], ["02", "Fevereiro"], ["03", "Março"], ["04", "Abril"],
  ["05", "Maio"], ["06", "Junho"], ["07", "Julho"], ["08", "Agosto"],
  ["09", "Setembro"], ["10", "Outubro"], ["11", "Novembro"], ["12", "Dezembro"],
] as const;

export type DreViewMode = "month" | "year";

export function DrePeriodControl({
  mode,
  year,
  month,
  onChange,
}: {
  mode: DreViewMode;
  year: number;
  month: string;
  onChange: (next: { mode: DreViewMode; year: number; month: string }) => void;
}) {
  const monthLabel = DRE_MONTHS.find(([value]) => value === month)?.[1] ?? month;
  const years = Array.from({ length: 8 }, (_, index) => new Date().getFullYear() + 1 - index);

  return (
    <Popover.Root>
      <Popover.Trigger className="flex min-h-14 w-full items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm">
        <span className="flex min-w-0 items-center gap-3">
          <CalendarRange className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-xs font-medium text-muted-foreground">Período da DRE</span>
            <span className="mt-0.5 block truncate text-sm font-semibold text-foreground">
              {mode === "month" ? `${monthLabel} de ${year}` : `Ano de ${year}`}
            </span>
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={8} className="z-60">
          <Popover.Popup className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 shadow-xl outline-none">
            <p className="text-sm font-semibold text-foreground">Selecionar período</p>
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
              {(["month", "year"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => onChange({ mode: option, year, month })}
                  className={`min-h-10 rounded-md px-3 text-sm font-medium transition-colors ${mode === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {option === "month" ? "Mensal" : "Anual"}
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
                Ano
                <select value={year} onChange={(event) => onChange({ mode, year: Number(event.target.value), month })} className={fieldControlClassName}>
                  {years.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              {mode === "month" ? (
                <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
                  Mês
                  <select value={month} onChange={(event) => onChange({ mode, year, month: event.target.value })} className={fieldControlClassName}>
                    {DRE_MONTHS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              ) : null}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
