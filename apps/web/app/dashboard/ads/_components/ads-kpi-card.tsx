import { KpiCard } from "../../_components/kpi-card";
import type { ReactNode } from "react";
import type { MetricTooltipProps } from "@/components/ui/metric-tooltip";

interface AdsKpiCardProps {
  label: string;
  value: string;
  tooltip: MetricTooltipProps;
  isCost?: boolean;
  isResult?: boolean;
  detail?: ReactNode;
  loading?: boolean;
}

export function AdsKpiCard({
  label,
  value,
  tooltip,
  isCost,
  isResult,
  detail,
  loading,
}: AdsKpiCardProps) {
  return (
    <KpiCard
      label={label}
      value={value}
      tooltip={tooltip}
      isCost={isCost}
      isResult={isResult}
      detail={detail}
      loading={loading}
    />
  );
}
