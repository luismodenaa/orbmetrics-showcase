"use client";

import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  MetricTooltip,
  type MetricTooltipProps,
} from "@/components/ui/metric-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { cn } from "@/lib/utils";

function KpiSplitSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-4 w-24 rounded" />
      <Skeleton className="h-7 w-36 rounded" />
      <Skeleton className="h-3 w-16 rounded" />
    </div>
  );
}

function KpiMetricBlock({
  label,
  tooltip,
  value,
  bordered,
}: {
  label: string;
  tooltip: MetricTooltipProps;
  value: string;
  bordered?: "right" | "bottom";
}) {
  return (
    <div
      className={cn(
        "min-w-0",
        bordered === "right" &&
          "border-b border-border pb-4 @sm:border-r @sm:border-b-0 @sm:pb-0 @sm:pr-3",
        bordered === "bottom" && "@sm:pl-1",
      )}
    >
      <div className="mb-1 flex min-w-0 items-start gap-1">
        <p className="text-[11px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground @sm:text-xs">
          {label}
        </p>
        <MetricTooltip {...tooltip} />
      </div>
      <p className="mb-1.5 text-xl font-bold leading-none text-foreground @sm:text-2xl">
        {value}
      </p>
    </div>
  );
}

function KpiSplitMetrics({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 @sm:grid-cols-2 @sm:gap-4">
      {children}
    </div>
  );
}

function SubValueRow({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="min-w-0 truncate text-muted-foreground">{label}</span>
      <span className={cn("shrink-0 font-medium", valueClassName)}>{value}</span>
    </div>
  );
}

interface PromotionMarginEfficiencyKpiCardProps {
  marginValue: string;
  marginPercent: string;
  efficiencyValue: string;
  loading?: boolean;
  isPositiveMargin?: boolean;
}

export function PromotionMarginEfficiencyKpiCard({
  marginValue,
  marginPercent,
  efficiencyValue,
  loading = false,
  isPositiveMargin = true,
}: PromotionMarginEfficiencyKpiCardProps) {
  return (
    <Card
      className={cn(
        "@container",
        isPositiveMargin
          ? "border-l-[3px] border-l-emerald-500/60"
          : "border-l-[3px] border-l-destructive/50",
      )}
    >
      <CardContent className="pt-5 pb-5">
        {loading ? (
          <KpiSplitSkeleton />
        ) : (
          <>
            <KpiSplitMetrics>
              <KpiMetricBlock
                label="Margem contrib."
                tooltip={METRIC_TOOLTIPS.promotionContributionMargin}
                value={marginValue}
                bordered="right"
              />
              <KpiMetricBlock
                label="Eficiência"
                tooltip={METRIC_TOOLTIPS.promotionDiscountEfficiency}
                value={efficiencyValue}
                bordered="bottom"
              />
            </KpiSplitMetrics>

            <div className="mt-3 space-y-1 border-t border-border pt-2">
              <SubValueRow
                label="Da receita"
                value={marginPercent}
                valueClassName={
                  isPositiveMargin
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-destructive"
                }
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
