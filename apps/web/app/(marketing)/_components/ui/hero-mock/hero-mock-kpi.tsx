import { cn } from "@/lib/utils";
import type { HeroKpiTone } from "../../../_lib/hero-demo-data";

const TONE_BORDER: Record<HeroKpiTone, string> = {
  blue: "border-l-[3px] border-l-blue-500/80 dark:border-l-blue-400/70",
  violet: "border-l-[3px] border-l-violet-500/80 dark:border-l-violet-400/70",
  cyan: "border-l-[3px] border-l-cyan-600/75 dark:border-l-cyan-400/70",
  indigo: "border-l-[3px] border-l-indigo-500/80 dark:border-l-indigo-400/70",
  emerald: "border-l-[3px] border-l-emerald-500/80 dark:border-l-emerald-400/70",
};

const TONE_GRADIENT: Record<HeroKpiTone, string> = {
  blue: "bg-gradient-to-r from-blue-500/[0.05] from-0% via-blue-500/[0.02] via-100% to-card to-100%",
  violet:
    "bg-gradient-to-r from-violet-500/[0.05] from-0% via-violet-500/[0.02] via-100% to-card to-100%",
  cyan: "bg-gradient-to-r from-cyan-500/[0.05] from-0% via-cyan-500/[0.02] via-100% to-card to-100%",
  indigo:
    "bg-gradient-to-r from-indigo-500/[0.05] from-0% via-indigo-500/[0.02] via-100% to-card to-100%",
  emerald:
    "bg-gradient-to-r from-emerald-500/[0.05] from-0% via-emerald-500/[0.02] via-100% to-card to-100%",
};

type HeroMockKpiProps = {
  label: string;
  value: string;
  tone?: HeroKpiTone;
  subValue?: string;
  className?: string;
  compact?: boolean;
};

export function HeroMockKpi({
  label,
  value,
  tone = "blue",
  subValue,
  className,
  compact = false,
}: HeroMockKpiProps) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border/60",
        TONE_BORDER[tone],
        TONE_GRADIENT[tone],
        compact ? "px-2.5 py-2" : "px-3 py-2.5",
        className,
      )}
    >
      <p
        className={cn(
          "font-semibold uppercase leading-tight tracking-wide text-muted-foreground",
          compact ? "text-[9px]" : "text-[10px]",
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 font-bold leading-none text-foreground tabular-nums",
          compact ? "text-sm" : "text-base",
        )}
      >
        {value}
      </p>
      {subValue ? (
        <p className="mt-0.5 text-[9px] text-muted-foreground">{subValue}</p>
      ) : null}
    </div>
  );
}
