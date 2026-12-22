import { MetricStrip } from "../../../_components/metric-strip";
import type { ItemAnalyticsSummary } from "@/lib/types/products";

function formatBRL(v?: number | null) {
  const amount = typeof v === "number" && Number.isFinite(v) ? v : 0;
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

interface SalesAnalysisKpisProps {
  summary: ItemAnalyticsSummary | undefined;
  totalProducts: number;
  loading: boolean;
}

export function SalesAnalysisKpis({
  summary,
  totalProducts,
  loading,
}: SalesAnalysisKpisProps) {
  const cards = [
    {
      label: "Unidades vendidas",
      value: summary ? summary.totalUnits.toLocaleString("pt-BR") : "0",
      delta: summary?.unitsDelta,
      supporting: `${totalProducts.toLocaleString("pt-BR")} produtos vendidos`,
    },
    {
      label: "Faturamento",
      value: summary ? formatBRL(summary.revenue) : "R$ 0,00",
      delta: summary?.revenueDelta,
    },
    {
      label: "Margem média de contribuição",
      value: summary ? `${summary.contributionMargin.toFixed(1)}%` : "0,0%",
      delta: summary?.contributionMarginDelta,
      deltaSuffix: "pp",
      state: "positive" as const,
    },
    {
      label: "Margem média após Ads",
      value: summary ? `${summary.avgMargin.toFixed(1)}%` : "0,0%",
      delta: summary?.avgMarginDelta,
      deltaSuffix: "pp",
      state: "positive" as const,
    },
    {
      label: "Lucro após Ads",
      value: summary ? formatBRL(summary.profit) : "R$ 0,00",
      delta: summary?.profitDelta,
      state:
        (summary?.profit ?? 0) < 0
          ? ("danger" as const)
          : ("positive" as const),
    },
  ];

  if (loading) return null;
  return <MetricStrip items={cards} />;
}
