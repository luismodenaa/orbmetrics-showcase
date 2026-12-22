import type { AdsCampaignsResponse } from "@/lib/types/ads";

interface AdsCampaignsSummaryBarProps {
  summary: AdsCampaignsResponse["summary"];
}

function fmt(n: number): string {
  return `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function AdsCampaignsSummaryBar({ summary }: AdsCampaignsSummaryBarProps) {
  const items = [
    { label: "Campanhas Ativas", value: summary.activeCampaigns.toLocaleString("pt-BR") },
    { label: "Investimento", value: fmt(summary.totalAdSpend) },
    { label: "ROAS Médio", value: `${summary.avgRoas.toFixed(2)}x` },
    { label: "ACOS Médio", value: `${summary.avgAcos.toFixed(2)}%` },
    { label: "Saudáveis", value: summary.healthyCampaigns.toLocaleString("pt-BR"), positive: true },
    { label: "Críticas", value: summary.criticalCampaigns.toLocaleString("pt-BR"), negative: summary.criticalCampaigns > 0 },
  ];

  return (
    <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
      {items.map(({ label, value, positive, negative }) => (
        <div key={label} className="rounded-xl border border-border bg-card px-4 py-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">{label}</p>
          <p className={[
            "text-lg font-bold",
            positive ? "text-emerald-600 dark:text-emerald-400" : "",
            negative ? "text-destructive" : "",
            !positive && !negative ? "text-foreground" : "",
          ].join(" ")}>
            {value}
          </p>
        </div>
      ))}
    </div>
  );
}
