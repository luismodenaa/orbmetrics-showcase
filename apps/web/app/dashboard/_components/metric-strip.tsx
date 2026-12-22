import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MetricStripItem {
  label: string;
  value: string;
  delta?: number | null;
  deltaSuffix?: string;
  supporting?: string;
  action?: ReactNode;
  state?: "default" | "positive" | "attention" | "danger";
}

function Delta({ value, suffix = "%" }: { value: number; suffix?: string }) {
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : ArrowRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        value > 0 && "text-success",
        value < 0 && "text-destructive",
        value === 0 && "text-muted-foreground",
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {value > 0 ? "+" : ""}
      {value.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}{suffix}
      <span className="sr-only"> em relação ao período anterior</span>
    </span>
  );
}

export function MetricStrip({ items }: { items: MetricStripItem[] }) {
  const desktopColumns =
    items.length >= 5
      ? "xl:grid-cols-5"
      : items.length === 4
        ? "xl:grid-cols-4"
        : items.length === 3
          ? "xl:grid-cols-3"
          : items.length === 2
            ? "xl:grid-cols-2"
            : "xl:grid-cols-1";
  return (
    <section
      aria-label="Principais métricas"
      className={cn(
        "grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2",
        desktopColumns,
      )}
    >
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn(
            "relative min-w-0 bg-card p-4 sm:p-5",
            items.length % 2 === 1 &&
              items.length > 1 &&
              index === items.length - 1 &&
              "sm:col-span-2 xl:col-span-1",
          )}
        >
          <span
            className={cn(
              "absolute inset-y-4 left-0 w-0.5 rounded-full",
              item.state === "positive" && "bg-success",
              item.state === "attention" && "bg-warning",
              item.state === "danger" && "bg-destructive",
              (!item.state || item.state === "default") && "bg-primary",
            )}
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-muted-foreground">{item.label}</p>
          <p className="mt-2 truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {item.value}
          </p>
          <div className="mt-2 flex min-h-5 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {typeof item.delta === "number" ? (
                <Delta value={item.delta} suffix={item.deltaSuffix} />
              ) : null}
              {item.supporting ? (
                <span className="truncate text-xs text-muted-foreground">{item.supporting}</span>
              ) : null}
            </div>
            {item.action ? <div className="shrink-0">{item.action}</div> : null}
          </div>
        </div>
      ))}
    </section>
  );
}
