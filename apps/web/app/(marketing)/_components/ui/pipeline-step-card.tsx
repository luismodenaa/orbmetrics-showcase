import { ArrowDown, ArrowRight } from "lucide-react";
import { GlassCard } from "./glass-card";
import type { PROBLEM_PIPELINE } from "../../_lib/landing-content";
import { cn } from "@/lib/utils";

export type PipelineStep = (typeof PROBLEM_PIPELINE)[number];

const valueTone: Record<string, string> = {
  neutral: "text-emerald-600 dark:text-emerald-400",
  negative: "text-red-600 dark:text-red-400",
  positive: "text-primary",
};

type PipelineStepCardProps = {
  step: PipelineStep;
  compact?: boolean;
};

export function PipelineStepCard({ step, compact = false }: PipelineStepCardProps) {
  return (
    <GlassCard
      hover={step.tone === "positive"}
      className={cn(
        "h-full p-4",
        step.tone === "positive" &&
          "border-primary/40 bg-primary/10 ring-1 ring-primary/25",
      )}
    >
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {step.label}
      </p>
      <p
        className={cn(
          "mt-1.5 font-bold tabular-nums",
          compact ? "text-base lg:text-lg" : "text-lg",
          valueTone[step.tone] ?? "text-foreground",
        )}
      >
        {step.value}
      </p>
      {"pct" in step && step.pct ? (
        <p className="mt-0.5 text-xs font-semibold tabular-nums text-primary/80">
          {step.pct}
        </p>
      ) : null}
    </GlassCard>
  );
}

type PipelineArrowProps = {
  direction: "right" | "down";
  className?: string;
};

export function PipelineArrow({ direction, className }: PipelineArrowProps) {
  const Icon = direction === "right" ? ArrowRight : ArrowDown;

  return (
    <Icon
      className={cn(
        "h-4 w-4 shrink-0 text-muted-foreground/60",
        direction === "right" ? "self-center" : undefined,
        className,
      )}
      aria-hidden
    />
  );
}
