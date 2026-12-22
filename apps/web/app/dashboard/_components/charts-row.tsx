import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { RevenueChart } from "./revenue-chart";
import type { DashboardChartPoint } from "@/lib/types/dashboard";

interface ChartsRowProps {
  data: DashboardChartPoint[];
  loading?: boolean;
}

function ChartSkeleton() {
  return (
    <div className="h-50 flex flex-col justify-end gap-1 px-2 pt-4">
      <div className="flex items-end gap-1 h-full">
        {Array.from({ length: 20 }).map((_, i) => (
          <div key={i} className="flex-1" style={{ height: `${30 + Math.random() * 60}%` }}>
            <Skeleton className="h-full w-full rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartsRow({ data, loading }: ChartsRowProps) {
  return (
    <Card className="mb-4 overflow-hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <div className="flex items-center gap-2">
            Vendas por Dia
            <MetricTooltip {...METRIC_TOOLTIPS.revenueChart} />
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="pr-2">
        {loading ? <ChartSkeleton /> : <RevenueChart data={data} />}
      </CardContent>
    </Card>
  );
}
