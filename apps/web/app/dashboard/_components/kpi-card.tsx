import type { ReactNode } from "react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  MetricTooltip,
  type MetricTooltipProps,
} from "@/components/ui/metric-tooltip";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { cn } from "@/lib/utils";
import { kpiCardToneClass, type KpiCardTone } from "../_lib/kpi-card-tones";

interface SubValue {
  label: string;
  value: string;
  icon?: React.ReactNode;
  negative?: boolean;
}

interface KpiCardProps {
  label: string;
  value: string;
  delta?: number; // positive = up, negative = down, undefined = no delta
  deltaSuffix?: string;
  loading?: boolean;
  icon?: React.ReactNode;
  tooltip: MetricTooltipProps;
  isCost?: boolean;      // custo — borda esquerda vermelha
  isResult?: boolean;    // resultado — borda esquerda verde
  isHighlight?: boolean; // destaque — fundo verde tintado, valor colorido
  subValues?: SubValue[]; // métricas secundárias exibidas abaixo do valor principal
  /** Linha secundária logo abaixo do valor principal (ex.: percentual do desconto). */
  detail?: ReactNode;
  labelBadge?: React.ReactNode; // badge inline ao lado direito do label
  /** Classes extras no Card (ex.: tint de fundo / ring); sobrescreve bg-card quando necessário */
  cardClassName?: string;
  /** Tom sutil de fundo + faixa lateral (dashboard) */
  tone?: KpiCardTone;
}

function DeltaBadge({
  delta,
  suffix = "%",
}: {
  delta: number;
  suffix?: string;
}) {
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Minus className="w-3 h-3" />
        0{suffix}
        <MetricTooltip {...METRIC_TOOLTIPS.delta} />
      </span>
    );
  }

  const isPositive = delta > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        isPositive
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-destructive/80",
      )}
    >
      {isPositive ? (
        <TrendingUp className="w-3 h-3" />
      ) : (
        <TrendingDown className="w-3 h-3" />
      )}
      {isPositive ? "+" : ""}
      {Math.abs(delta).toFixed(1)}
      {suffix}
      <MetricTooltip {...METRIC_TOOLTIPS.delta} />
    </span>
  );
}

function SkeletonPulse({ className }: { className?: string }) {
  return (
    <div className={["rounded bg-muted animate-pulse", className].join(" ")} />
  );
}

export function KpiCard({
  label,
  value,
  delta,
  deltaSuffix,
  loading,
  icon,
  tooltip,
  isCost,
  isResult,
  isHighlight,
  subValues,
  detail,
  labelBadge,
  cardClassName,
  tone,
}: KpiCardProps) {
  return (
    <Card
      className={cn(
        "@container",
        tone
          ? kpiCardToneClass(tone)
          : cn(
              isCost && "border-l-[3px] border-l-destructive/50",
              isResult && !isHighlight && "border-l-[3px] border-l-emerald-500/60",
              isHighlight && "border-l-4 border-l-emerald-500",
            ),
        cardClassName,
      )}
    >
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <div className="space-y-2">
            <SkeletonPulse className="h-4 w-16" />
            <SkeletonPulse className="h-7 w-24" />
            <SkeletonPulse className="h-3 w-12" />
          </div>
        ) : (
          <>
            <div className="mb-1 flex min-w-0 items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <p className="text-xs font-semibold uppercase leading-tight tracking-wide text-muted-foreground break-words">
                  {label}
                </p>
                <MetricTooltip {...tooltip} />
              </div>
              {labelBadge && <div className="shrink-0">{labelBadge}</div>}
              {!labelBadge && icon && (
                <div
                  className={[
                    "w-8 h-8 rounded-lg flex items-center justify-center",
                    isCost
                      ? "bg-destructive/10 text-destructive"
                      : "bg-primary/10 text-primary",
                  ].join(" ")}
                >
                  {icon}
                </div>
              )}
            </div>
            <p
              className={cn(
                "font-bold leading-none text-foreground",
                isHighlight ? "text-2xl @sm:text-3xl" : "text-xl @sm:text-2xl",
                detail || delta !== undefined ? "mb-1" : "mb-1.5",
              )}
            >
              {value}
            </p>
            {detail ? (
              <div className="mb-1.5 leading-snug">{detail}</div>
            ) : null}
            {delta !== undefined && (
              <DeltaBadge delta={delta} suffix={deltaSuffix} />
            )}
            {subValues && subValues.length > 0 && (
              <div className="mt-2 pt-2 border-t border-border space-y-1">
                {subValues.map((sv) => (
                  <div
                    key={sv.label}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-1 text-muted-foreground">
                      {sv.icon}
                      {sv.label}
                    </span>
                    <span
                      className={
                        sv.negative ? "text-destructive font-medium" : "text-amber-600 font-medium"
                      }
                    >
                      {sv.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
