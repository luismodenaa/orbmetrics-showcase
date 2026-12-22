import { Activity, BarChart3, CircleDollarSign, Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InsightMetric } from "@/components/dashboard/insight-metric";
import type {
  ItemAnalyticsResult,
  ItemTag,
  ItemTagDistribution,
} from "@/lib/types/products";
import { ITEM_TAG_CONFIG } from "./item-tag-badge";
import { ClassificationGuideShell } from "./classification-guide";

const TAG_COLORS: Record<ItemTag, string> = {
  campiao: "#10b981",
  estrela_emergente: "#3b82f6",
  em_queda_rentavel: "#f59e0b",
  em_queda_risco: "#ef4444",
  estavel: "#94a3b8",
  vendendo_prejuizo: "#f43f5e",
};

function formatNumber(value: number) {
  return value.toLocaleString("pt-BR");
}

function formatPercent(value: number) {
  return `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`;
}

function tagLabel(tag: ItemTag) {
  return ITEM_TAG_CONFIG[tag]?.label ?? tag;
}

function RevenueCompositionBar({ stages }: { stages: ItemTagDistribution[] }) {
  const total = stages.reduce((sum, stage) => sum + stage.revenueShare, 0);

  if (total <= 0) return null;

  return (
    <div
      className="mb-4 flex h-2.5 w-full overflow-hidden rounded-full bg-muted/30"
      role="img"
      aria-label="Composição do faturamento por classificação"
    >
      {stages.map((stage) => {
        const width = (stage.revenueShare / total) * 100;
        if (width < 0.4) return null;

        return (
          <div
            key={stage.tag}
            className="h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${width}%`,
              background: TAG_COLORS[stage.tag as ItemTag] ?? TAG_COLORS.estavel,
            }}
            title={`${tagLabel(stage.tag as ItemTag)}: ${stage.revenueShare.toFixed(1)}%`}
          />
        );
      })}
    </div>
  );
}

function ClassificationBars({ stages }: { stages: ItemTagDistribution[] }) {
  const maxValue = Math.max(...stages.map((stage) => stage.revenueShare), 0);

  return (
    <div className="space-y-2">
      {stages.map((stage) => {
        const rawPct = maxValue > 0 ? (stage.revenueShare / maxValue) * 100 : 0;
        const barPct = Math.max(rawPct, 4);
        const color = TAG_COLORS[stage.tag as ItemTag] ?? TAG_COLORS.estavel;
        const label = tagLabel(stage.tag as ItemTag);
        const countLabel = `${stage.count} produto${stage.count > 1 ? "s" : ""}`;

        return (
          <div key={stage.tag} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(140px,200px)_1fr_auto]">
            <p className="truncate text-xs leading-snug text-muted-foreground sm:text-right">
              <span className="font-medium text-foreground">{label}</span>
              <span className="hidden sm:inline"> · </span>
              <span className="block sm:inline">{countLabel}</span>
            </p>

            <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
              <div className="h-5 flex-1 overflow-hidden rounded bg-muted/30">
                <div
                  className="h-full rounded transition-all duration-300"
                  style={{ width: `${barPct}%`, background: color }}
                />
              </div>
              <span className="w-12 shrink-0 text-right text-xs font-bold tabular-nums text-foreground">
                {stage.revenueShare.toFixed(1)}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ClassificationSection({ result }: { result: ItemAnalyticsResult }) {
  const stages = [...result.tagDistribution].sort(
    (a, b) => b.revenueShare - a.revenueShare,
  );

  if (stages.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center text-sm text-muted-foreground">
        Sem dados de classificação
      </div>
    );
  }

  return (
    <>
      <RevenueCompositionBar stages={stages} />
      <ClassificationBars stages={stages} />
    </>
  );
}

interface SalesInsightsProps {
  result: ItemAnalyticsResult;
}

export function SalesInsights({ result }: SalesInsightsProps) {
  const hasDistribution = result.tagDistribution.length > 0;
  const insights = result.insights;

  if (!insights && !hasDistribution) return null;

  return (
    <Card>
      {insights ? (
        <>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Insights do período
            </CardTitle>
          </CardHeader>
          <CardContent
            className={
              hasDistribution
                ? "grid grid-cols-2 items-stretch gap-3 pt-1 pb-5 lg:grid-cols-4"
                : "grid grid-cols-2 items-stretch gap-3 pt-1 lg:grid-cols-4"
            }
          >
            <InsightMetric
              icon={Activity}
              value={formatNumber(insights.activeListings)}
              label="anúncios ativos"
              tone="bg-sky-500/10 text-sky-600 dark:text-sky-400"
            />
            <InsightMetric
              icon={BarChart3}
              value={formatNumber(insights.soldListings)}
              label="anúncios geraram venda no período"
              tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            />
            <InsightMetric
              icon={Target}
              value={formatNumber(insights.highPerformanceListings)}
              label="anúncios são de alta performance"
              tone="bg-violet-500/10 text-violet-600 dark:text-violet-400"
            />
            <InsightMetric
              icon={CircleDollarSign}
              value={formatPercent(insights.highPerformanceRevenueShare)}
              label="do faturamento vem desses anúncios"
              tone="bg-amber-500/10 text-amber-600 dark:text-amber-400"
            />
          </CardContent>
        </>
      ) : null}

      {hasDistribution ? (
        <>
          {insights ? <div className="border-t border-border/60" /> : null}
          <CardHeader className={insights ? "pb-2 pt-5" : "pb-2"}>
            <ClassificationGuideShell>
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Classificação dos produtos vendidos
              </CardTitle>
            </ClassificationGuideShell>
          </CardHeader>
          <CardContent className={insights ? "pt-1 pb-5" : "pt-1"}>
            <ClassificationSection result={result} />
          </CardContent>
        </>
      ) : null}
    </Card>
  );
}
