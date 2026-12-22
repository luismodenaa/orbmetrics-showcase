import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type DashboardLoadingVariant =
  | "dashboard"
  | "dashboard-performance"
  | "ads-overview"
  | "ads-campaigns"
  | "ads-items"
  | "ads-detail"
  | "positioning"
  | "financial-overview"
  | "financial-list"
  | "financial-dre"
  | "financial-categories"
  | "financial-recurrences";

const VARIANT_CONFIG: Record<
  DashboardLoadingVariant,
  { filterCells: number; metrics: number; label: string }
> = {
  dashboard: { filterCells: 4, metrics: 4, label: "Carregando visão geral" },
  "dashboard-performance": {
    filterCells: 4,
    metrics: 5,
    label: "Carregando desempenho",
  },
  "ads-overview": {
    filterCells: 4,
    metrics: 5,
    label: "Carregando publicidade",
  },
  "ads-campaigns": {
    filterCells: 4,
    metrics: 5,
    label: "Carregando campanhas",
  },
  "ads-items": { filterCells: 4, metrics: 5, label: "Carregando anúncios" },
  "ads-detail": { filterCells: 1, metrics: 5, label: "Carregando campanha" },
  positioning: {
    filterCells: 1,
    metrics: 0,
    label: "Carregando posicionamento",
  },
  "financial-overview": {
    filterCells: 4,
    metrics: 4,
    label: "Carregando visão financeira",
  },
  "financial-list": {
    filterCells: 4,
    metrics: 4,
    label: "Carregando lançamentos",
  },
  "financial-dre": { filterCells: 4, metrics: 4, label: "Carregando DRE" },
  "financial-categories": {
    filterCells: 0,
    metrics: 0,
    label: "Carregando categorias",
  },
  "financial-recurrences": {
    filterCells: 1,
    metrics: 4,
    label: "Carregando recorrências",
  },
};

function PageHeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-8 w-52 max-w-full" />
      <Skeleton className="h-4 w-96 max-w-full" />
    </div>
  );
}

function FilterBarSkeleton({ cells }: { cells: number }) {
  return (
    <div
      className={cn(
        "grid overflow-hidden rounded-xl border border-border bg-card",
        cells === 1 && "max-w-md",
        cells === 2 && "md:grid-cols-2",
        cells === 3 && "md:grid-cols-2 xl:grid-cols-3",
        cells >= 4 && "md:grid-cols-2 xl:grid-cols-4",
      )}
    >
      {Array.from({ length: cells }).map((_, index) => (
        <div
          key={index}
          className={cn(
            "min-h-16 space-y-2 border-border px-4 py-3",
            index > 0 && "border-t md:border-t-0 md:border-l",
            cells >= 4 &&
              index === 2 &&
              "md:border-l-0 md:border-t xl:border-l xl:border-t-0",
          )}
        >
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-5 w-32 max-w-full" />
        </div>
      ))}
    </div>
  );
}

function MetricStripSkeleton({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <div
      className={cn(
        "grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2",
        count >= 5 ? "xl:grid-cols-5" : "xl:grid-cols-4",
      )}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className={cn(
            "space-y-3 bg-card p-4 sm:p-5",
            count >= 5 && index === count - 1 && "sm:col-span-2 xl:col-span-1",
          )}
        >
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-32 max-w-full" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

function ChartSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="space-y-2 border-b border-border p-5">
        <Skeleton className="h-5 w-52 max-w-full" />
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
      <div className="p-5">
        <Skeleton
          className={cn("w-full rounded-lg", compact ? "h-40" : "h-64")}
        />
      </div>
    </div>
  );
}

export function DashboardRowsLoading({ count = 6 }: { count?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex min-h-16 items-center gap-4 border-b border-border px-4 py-3 last:border-b-0"
        >
          <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
          <Skeleton className="hidden h-6 w-24 sm:block" />
        </div>
      ))}
    </div>
  );
}

function PositioningContentSkeleton() {
  return (
    <>
      <div className="rounded-xl border border-border bg-card p-5">
        <Skeleton className="h-5 w-32" />
        <div className="mt-5 flex gap-3">
          <Skeleton className="h-10 min-w-0 flex-1" />
          <Skeleton className="h-10 w-28" />
        </div>
      </div>
      <div className="rounded-xl border border-border bg-card p-5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-5 h-20 w-full rounded-lg" />
      </div>
    </>
  );
}

export function DashboardLoadingState({
  variant,
  showChrome = true,
}: {
  variant: DashboardLoadingVariant;
  showChrome?: boolean;
}) {
  const config = VARIANT_CONFIG[variant];
  const isList =
    variant === "ads-campaigns" ||
    variant === "ads-items" ||
    variant === "financial-list" ||
    variant === "financial-categories" ||
    variant === "financial-recurrences";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={config.label}
      className="space-y-6"
    >
      <span className="sr-only">{config.label}…</span>
      <div aria-hidden="true" className="space-y-6">
        {showChrome && variant === "ads-detail" ? (
          <Skeleton className="h-4 w-44" />
        ) : null}
        {showChrome && variant !== "ads-detail" ? <PageHeaderSkeleton /> : null}
        {showChrome && variant === "ads-detail" ? <PageHeaderSkeleton /> : null}
        {showChrome && config.filterCells > 0 ? (
          <FilterBarSkeleton cells={config.filterCells} />
        ) : null}
        {variant === "positioning" ? <PositioningContentSkeleton /> : null}
        <MetricStripSkeleton count={config.metrics} />
        {variant === "dashboard-performance" ? (
          <>
            <ChartSkeleton />
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(22rem,0.85fr)]">
              <DashboardRowsLoading count={7} />
              <ChartSkeleton />
            </div>
            <ChartSkeleton />
          </>
        ) : isList ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-10 w-72 max-w-full" />
              <Skeleton className="h-10 w-36" />
            </div>
            <DashboardRowsLoading />
          </>
        ) : variant !== "positioning" && variant !== "financial-dre" ? (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <ChartSkeleton />
            <ChartSkeleton compact />
          </div>
        ) : null}
        {variant === "financial-dre" ? <ChartSkeleton /> : null}
        {variant === "ads-detail" ? <DashboardRowsLoading count={4} /> : null}
      </div>
    </div>
  );
}
