import { GlassCard } from "./glass-card";
import type { PipelineStep } from "./pipeline-step-card";
import { cn } from "@/lib/utils";

const valueTone: Record<string, string> = {
  neutral: "text-emerald-600 dark:text-emerald-400",
  negative: "text-red-600 dark:text-red-400",
  positive: "text-primary",
};

function BridgeDivider() {
  return <div className="border-t border-border/60" role="presentation" />;
}

function BridgeRow({
  step,
  indent = false,
  valueClassName,
}: {
  step: PipelineStep;
  indent?: boolean;
  valueClassName?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4",
        indent && "pl-3 sm:pl-4",
      )}
    >
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase sm:text-[11px]">
        {step.label}
      </p>
      <p
        className={cn(
          "shrink-0 text-right text-base font-bold tabular-nums sm:text-lg",
          valueTone[step.tone] ?? "text-foreground",
          valueClassName,
        )}
      >
        {step.value}
      </p>
    </div>
  );
}

function BridgeMilestone({ step }: { step: PipelineStep }) {
  return (
    <div className="rounded-lg bg-muted/20 px-3 py-3 sm:px-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs font-semibold tracking-wide text-foreground uppercase sm:text-[11px]">
          {step.label}
        </p>
        <div className="text-right">
          <p
            className={cn(
              "text-base font-bold tabular-nums sm:text-xl",
              valueTone[step.tone] ?? "text-foreground",
            )}
          >
            {step.value}
          </p>
          {"pct" in step && step.pct ? (
            <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
              {step.pct} da receita
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function BridgeResult({ step }: { step: PipelineStep }) {
  return (
    <div className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-4 ring-1 ring-primary/25 sm:px-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs font-semibold tracking-wide text-foreground uppercase sm:text-sm">
          {step.label}
        </p>
        <div className="text-right">
          <p className="text-xl font-bold text-primary tabular-nums sm:text-2xl">
            {step.value}
          </p>
          {"pct" in step && step.pct ? (
            <p className="mt-0.5 text-xs font-semibold text-primary/80 tabular-nums sm:text-sm">
              {step.pct} da receita
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

type PipelineMarginBridgeProps = {
  steps: PipelineStep[];
};

export function PipelineMarginBridge({ steps }: PipelineMarginBridgeProps) {
  const revenue = steps[0];
  const preMarginDeductions = steps.slice(1, 5);
  const contributionMargin = steps[5];
  const ads = steps[6];
  const finalMargin = steps[7];

  if (
    !revenue ||
    !contributionMargin ||
    !ads ||
    !finalMargin ||
    preMarginDeductions.length !== 4
  ) {
    return null;
  }

  return (
    <GlassCard className="mx-auto max-w-2xl p-5 sm:p-6">
      <div className="relative space-y-3 sm:space-y-3.5">
        <div
          className="absolute top-2 bottom-2 left-0 w-px bg-border/70"
          aria-hidden
        />

        <div className="space-y-3 pl-4 sm:pl-5">
          <BridgeRow
            step={revenue}
            valueClassName="text-lg sm:text-xl"
          />

          <BridgeDivider />

          <div className="space-y-2.5">
            {preMarginDeductions.map((step) => (
              <BridgeRow key={step.label} step={step} indent />
            ))}
          </div>

          <BridgeMilestone step={contributionMargin} />

          <BridgeRow step={ads} indent />

          <BridgeResult step={finalMargin} />
        </div>
      </div>
    </GlassCard>
  );
}
