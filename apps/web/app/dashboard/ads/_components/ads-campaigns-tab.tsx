import { DecisionSummary } from "../../_components/decision-summary";
import { MetricStrip, type MetricStripItem } from "../../_components/metric-strip";
import { AdsCampaignListSection } from "./ads-campaign-list-section";
import type { AdsCampaignsResponse } from "@/lib/types/ads";

interface AdsCampaignsTabProps {
  data: AdsCampaignsResponse;
  period?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  bucket?: string;
  sort?: string;
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function AdsCampaignsTab({
  data,
  period,
  dateFrom,
  dateTo,
  status = "all",
  bucket = "all",
  sort = "orb",
}: AdsCampaignsTabProps) {
  if (data.campaigns.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
        Nenhuma campanha encontrada para o período selecionado.
      </div>
    );
  }

  const { summary } = data;
  const primaryMetrics: MetricStripItem[] = [
    {
      label: "Campanhas ativas",
      value: summary.activeCampaigns.toLocaleString("pt-BR"),
      supporting: `${summary.criticalCampaigns.toLocaleString("pt-BR")} críticas`,
      state: summary.criticalCampaigns > 0 ? "danger" : "positive",
    },
    {
      label: "Investimento",
      value: formatBRL(summary.totalAdSpend),
      supporting: "Total do período",
      state: "attention",
    },
    {
      label: "ROAS médio",
      value: `${summary.avgRoas.toFixed(2)}x`,
      supporting: `ACOS médio ${summary.avgAcos.toFixed(1)}%`,
    },
    {
      label: "Economia potencial",
      value: formatBRL(summary.potentialSavings.amount),
      supporting: `${summary.potentialSavings.campaignsCount.toLocaleString("pt-BR")} campanha(s)`,
      state: summary.potentialSavings.amount > 0 ? "positive" : "default",
    },
    {
      label: "ORB Score",
      value: `${summary.orbScore.score}/100`,
      supporting: summary.orbScore.level,
      state:
        summary.orbScore.level === "Crítico"
          ? "danger"
          : summary.orbScore.level === "Atenção"
            ? "attention"
            : "positive",
    },
  ];

  return (
    <div className="space-y-5">
      <MetricStrip items={primaryMetrics} />

      <DecisionSummary
        title="Decisões do período"
        description="Use os blocos como atalhos para a lista de campanhas."
        items={[
          {
            label: "Prontas para escalar",
            value: summary.readyToScale.count.toLocaleString("pt-BR"),
            detail: `${formatBRL(summary.readyToScale.totalAmount)} em receita`,
            href: "?bucket=ready_to_scale",
            tone: "positive",
          },
          {
            label: "Fora da meta",
            value: summary.outsideGoal.count.toLocaleString("pt-BR"),
            detail: `${formatBRL(summary.outsideGoal.adSpend)} investidos`,
            href: "?bucket=outside_goal",
            tone: "danger",
          },
          {
            label: "Economia possível",
            value: formatBRL(summary.potentialSavings.amount),
            detail: `${summary.potentialSavings.campaignsCount.toLocaleString("pt-BR")} campanha(s) para revisar`,
            href: "?bucket=outside_goal&sort=worst",
            tone: "attention",
          },
          {
            label: "Subinvestidas",
            value: summary.subinvested.count.toLocaleString("pt-BR"),
            detail: `${formatBRL(summary.subinvested.estimatedGrowth)} de potencial estimado`,
            href: "?bucket=subinvested",
            tone: "default",
          },
        ]}
      />

      {summary.diagnostics.length > 0 ? (
        <details className="rounded-xl border border-border bg-card">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">
            Ler diagnóstico ORB ({summary.diagnostics.length})
          </summary>
          <ul className="grid gap-2 border-t border-border p-4 md:grid-cols-2 sm:p-5">
            {summary.diagnostics.map((diagnostic, index) => (
              <li
                key={`${diagnostic.type}-${index}`}
                className="rounded-lg bg-surface-interactive px-3 py-2 text-sm leading-5 text-foreground"
              >
                {diagnostic.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <AdsCampaignListSection
        campaigns={data.campaigns}
        period={period}
        dateFrom={dateFrom}
        dateTo={dateTo}
        status={status}
        bucket={bucket}
        sort={sort}
      />
    </div>
  );
}
