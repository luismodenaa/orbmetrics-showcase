import { cn } from "@/lib/utils";
import type { FloatingMetric, FloatingMetricTone } from "../../_lib/landing-content";

const toneClasses: Record<FloatingMetricTone, string> = {
  default: "text-foreground",
  success: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

const heroIslandToneClasses: Record<FloatingMetricTone, string> = {
  default: "text-white",
  success: "text-emerald-400",
  warning: "text-amber-400",
  danger: "text-red-400",
  muted: "text-white/65",
};

type FloatingMetricCardProps = {
  metric: FloatingMetric;
  className?: string;
  variant?: "default" | "hero-island";
};

export function FloatingMetricCard({
  metric,
  className,
  variant = "default",
}: FloatingMetricCardProps) {
  const tone = metric.tone ?? "default";
  const isHeroIsland = variant === "hero-island";

  return (
    <div
      className={cn(
        "pointer-events-none absolute z-20",
        metric.positionClass,
        metric.desktopOnly && "hidden lg:block",
        className,
      )}
      aria-hidden
    >
      <div
        className={cn(
          "marketing-float w-[140px] max-w-[152px] rounded-lg px-3 py-2.5 sm:w-[152px] sm:max-w-[168px] sm:px-3.5 sm:py-3",
          isHeroIsland ? "marketing-hero-island-card" : "marketing-glass",
        )}
        style={{ animationDelay: metric.floatDelay }}
      >
        <p
          className={cn(
            "text-[10px] font-medium tracking-wide uppercase sm:text-[11px]",
            isHeroIsland ? "text-white/55" : "text-muted-foreground",
          )}
        >
          {metric.label}
        </p>
        <p
          className={cn(
            "mt-0.5 text-sm font-semibold tabular-nums sm:text-[15px]",
            isHeroIsland ? heroIslandToneClasses[tone] : toneClasses[tone],
          )}
        >
          {metric.value}
        </p>
      </div>
    </div>
  );
}
