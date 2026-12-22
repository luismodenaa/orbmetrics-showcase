import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { MetricStrip } from "../../../_components/metric-strip";
import { formatMoneyFromCents } from "../_lib/shipping-cost-monitoring-format";
import type { ShippingCostMonitoringSummary } from "@/lib/types/shipping-cost-monitoring";

const KPI_TOOLTIPS = {
  monitored: {
    title: "Anúncios monitorados",
    description:
      "Quantidade de anúncios com pelo menos um contexto logístico que já possui uma referência estável de custo.",
    source: "Observações elegíveis de vendas com custo real de frete",
  },
  increases: {
    title: "Aumentos confirmados",
    description:
      "Mudanças para um custo maior confirmadas por vendas distintas no período selecionado.",
    source: "Eventos confirmados pelo monitoramento de frete",
  },
  decreases: {
    title: "Reduções confirmadas",
    description:
      "Mudanças para um custo menor confirmadas por vendas distintas no período selecionado.",
    source: "Eventos confirmados pelo monitoramento de frete",
  },
  impact: {
    title: "Impacto mensal estimado",
    description:
      "Estimativa do efeito dos aumentos confirmados usando o volume recente de vendas fechadas.",
    formula: "Diferença de frete × volume mensal estimado",
    source: "Eventos confirmados e snapshots analíticos de produtos",
    tip: "É uma estimativa operacional, não uma cobrança futura garantida.",
  },
} as const;

interface ShippingCostMonitoringKpisProps {
  summary?: ShippingCostMonitoringSummary;
  loading: boolean;
}

export function ShippingCostMonitoringKpis({
  summary,
  loading,
}: ShippingCostMonitoringKpisProps) {
  if (loading) {
    return (
      <div
        role="status"
        aria-label="Carregando resumo de frete"
        className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="space-y-3">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-8 w-24" />
          </div>
        ))}
      </div>
    );
  }
  if (!summary) return null;
  return (
    <MetricStrip
      items={[
        {
          label: "Anúncios monitorados",
          value: summary.monitoredCount.toLocaleString("pt-BR"),
          supporting: "Com referência de frete estável",
          action: <MetricTooltip {...KPI_TOOLTIPS.monitored} />,
        },
        {
          label: "Aumentos confirmados",
          value: summary.confirmedIncreases.toLocaleString("pt-BR"),
          supporting: "No período selecionado",
          state: "danger",
          action: <MetricTooltip {...KPI_TOOLTIPS.increases} />,
        },
        {
          label: "Reduções confirmadas",
          value: summary.confirmedDecreases.toLocaleString("pt-BR"),
          supporting: "No período selecionado",
          state: "positive",
          action: <MetricTooltip {...KPI_TOOLTIPS.decreases} />,
        },
        {
          label: "Impacto mensal estimado",
          value: formatMoneyFromCents(summary.estimatedMonthlyImpactCents),
          supporting: "Aumentos confirmados",
          state: summary.estimatedMonthlyImpactCents > 0 ? "danger" : "default",
          action: <MetricTooltip {...KPI_TOOLTIPS.impact} />,
        },
      ]}
    />
  );
}
