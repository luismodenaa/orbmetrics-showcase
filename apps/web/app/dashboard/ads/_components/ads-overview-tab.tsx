"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalysisWorkspace } from "../../_components/analysis-workspace";
import { AttentionStrip } from "../../_components/attention-strip";
import { MetricStrip, type MetricStripItem } from "../../_components/metric-strip";
import type { AdsChartPoint, AdsOverviewResponse } from "@/lib/types/ads";

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatBRLShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)} mi`;
  if (Math.abs(value) >= 1_000) return `R$ ${(value / 1_000).toFixed(1)} mil`;
  return `R$ ${value.toFixed(0)}`;
}

function formatPercent(value: number | null, digits = 1): string {
  return value === null ? "Indisponível" : `${value.toFixed(digits)}%`;
}

function formatNumber(value: number | null): string {
  return value === null ? "Indisponível" : value.toLocaleString("pt-BR");
}

function formatDate(value: string): string {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

interface AdsOverviewTabProps {
  data: AdsOverviewResponse;
}

export function AdsOverviewTab({ data }: AdsOverviewTabProps) {
  const searchParams = useSearchParams();
  const { kpis, tacosGoal, chartData, alerts, salesBreakdown } = data;
  const adsRevenueShare =
    kpis.grossRevenue > 0 ? (kpis.totalAmount / kpis.grossRevenue) * 100 : null;
  const primaryMetrics: MetricStripItem[] = [
    {
      label: "Investimento em Ads",
      value: formatBRL(kpis.adSpend),
      supporting: `${formatNumber(kpis.clicks)} cliques no período`,
      state: "attention",
    },
    {
      label: "Receita por Ads",
      value: formatBRL(kpis.totalAmount),
      supporting:
        adsRevenueShare === null
          ? "Sem faturamento para comparar"
          : `${formatPercent(adsRevenueShare)} do faturamento`,
      state: "positive",
    },
    {
      label: "ROAS",
      value: `${kpis.roas.toFixed(2)}x`,
      supporting: "Retorno por real investido",
    },
    {
      label: "ACOS",
      value: formatPercent(kpis.acos),
      supporting: "Investimento sobre receita Ads",
      state: kpis.acos > 40 ? "attention" : "default",
    },
    {
      label: "TACOS",
      value: formatPercent(kpis.tacos),
      supporting: tacosSupportingText(data),
      state: tacosMetricState(tacosGoal.status),
    },
  ];
  const supportMetrics: MetricStripItem[] = [
    {
      label: "Faturamento total",
      value: formatBRL(kpis.grossRevenue),
      supporting: "Ads e orgânico",
    },
    {
      label: "Conversão",
      value: formatPercent(kpis.conversionRate, 2),
      supporting: `${formatNumber(kpis.unitsAds)} vendas atribuídas`,
    },
    {
      label: "Tráfego",
      value: formatNumber(kpis.prints),
      supporting: `${formatNumber(kpis.clicks)} cliques · CTR ${formatPercent(kpis.ctr * 100, 2)}`,
    },
    {
      label: "Custo de aquisição",
      value: kpis.cacAds === null ? "Indisponível" : formatBRL(kpis.cacAds),
      supporting: `CPC médio ${formatBRL(kpis.cpc)}`,
      state: "attention",
    },
  ];
  const criticalAlerts = alerts.filter((alert) => alert.type === "critical");
  const totalAlertCount = alerts.reduce((sum, alert) => sum + alert.count, 0);
  const primaryAlert = criticalAlerts[0] ?? alerts[0];
  const campaignParams = new URLSearchParams(searchParams.toString());
  campaignParams.set("bucket", "outside_goal");
  const reviewCampaignsHref = `/dashboard/ads/campanhas?${campaignParams.toString()}`;

  return (
    <div className="space-y-5">
      {alerts.length > 0 ? (
        <AttentionStrip
          tone={criticalAlerts.length > 0 ? "danger" : "warning"}
          title={primaryAlert.message}
          description={`${totalAlertCount.toLocaleString("pt-BR")} ocorrência(s) em ${alerts.length.toLocaleString("pt-BR")} sinal(is) exigem revisão no período.`}
          action={
            <Link
              href={reviewCampaignsHref}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Revisar campanhas
            </Link>
          }
        />
      ) : null}

      <MetricStrip items={primaryMetrics} />

      <AnalysisWorkspace
        title="Análise do investimento"
        description="Alterne a leitura sem perder o escopo ou o período selecionado."
        defaultTab="result"
        tabs={[
          {
            id: "result",
            label: "Resultado",
            content: (
              <ResultAnalysis
                data={chartData}
                adsRevenueShare={adsRevenueShare}
                kpis={kpis}
              />
            ),
          },
          {
            id: "efficiency",
            label: "Eficiência",
            content: <EfficiencyAnalysis data={chartData} kpis={kpis} />,
          },
          {
            id: "attribution",
            label: "Origem da receita",
            content: <RevenueAttribution breakdown={salesBreakdown} />,
          },
        ]}
      />

      <div>
        <h2 className="mb-3 text-base font-semibold text-foreground">
          Eficiência do tráfego
        </h2>
        <MetricStrip items={supportMetrics} />
      </div>
    </div>
  );
}

function tacosSupportingText(data: AdsOverviewResponse): string {
  const { tacosGoal, kpis } = data;
  if (tacosGoal.marketplaceAccountId === null) return "Consolidado de várias contas";
  if (tacosGoal.target === null) return "Meta ainda não configurada";
  if (kpis.tacos === null) return `Meta ${formatPercent(tacosGoal.target)}`;
  const status = {
    inside: "Dentro da meta",
    near_limit: "Próximo da meta",
    outside: "Fora da meta",
    no_goal: "Sem meta",
  }[tacosGoal.status];
  return `${status} · meta ${formatPercent(tacosGoal.target)}`;
}

function tacosMetricState(
  status: AdsOverviewResponse["tacosGoal"]["status"],
): MetricStripItem["state"] {
  if (status === "inside") return "positive";
  if (status === "outside") return "danger";
  if (status === "near_limit") return "attention";
  return "default";
}

function ResultAnalysis({
  data,
  adsRevenueShare,
  kpis,
}: {
  data: AdsChartPoint[];
  adsRevenueShare: number | null;
  kpis: AdsOverviewResponse["kpis"];
}) {
  if (data.length === 0) return <ChartEmpty message="Sem dados para o período selecionado." />;

  return (
    <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0" role="img" aria-label="Evolução diária do investimento e da receita">
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={formatDate}
              interval="preserveStartEnd"
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={formatBRLShort}
              width={70}
            />
            <RechartsTooltip
              formatter={(value, name) => [
                formatBRL(Number(value)),
                {
                  adSpend: "Investimento",
                  totalAmount: "Receita por Ads",
                  organicUnitsAmount: "Receita orgânica influenciada",
                }[String(name)] ?? String(name),
              ]}
              labelFormatter={(value) => formatDate(String(value))}
              contentStyle={{
                background: "var(--card)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Legend
              formatter={(value: string) =>
                ({
                  adSpend: "Investimento",
                  totalAmount: "Receita por Ads",
                  organicUnitsAmount: "Receita orgânica influenciada",
                })[value] ?? value
              }
            />
            <Line
              type="monotone"
              dataKey="totalAmount"
              stroke="var(--chart-primary)"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4 }}
            />
            <Line
              type="monotone"
              dataKey="adSpend"
              stroke="var(--chart-attention)"
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="organicUnitsAmount"
              stroke="var(--chart-positive)"
              strokeWidth={2}
              strokeDasharray="2 4"
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <aside className="border-t border-border pt-5 xl:border-t-0 xl:border-l xl:pl-6 xl:pt-0">
        <h3 className="text-sm font-semibold text-foreground">Leitura do período</h3>
        <dl className="mt-4 space-y-4">
          <AnalysisFact
            label="Participação de Ads"
            value={adsRevenueShare === null ? "Indisponível" : formatPercent(adsRevenueShare)}
            detail="da receita total"
          />
          <AnalysisFact
            label="Retorno"
            value={`${kpis.roas.toFixed(2)}x`}
            detail="por real investido"
          />
          <AnalysisFact
            label="Vendas atribuídas"
            value={formatNumber(kpis.unitsAds)}
            detail={`${formatNumber(kpis.unitsOrganic)} vendas orgânicas associadas`}
          />
        </dl>
      </aside>
    </div>
  );
}

function EfficiencyAnalysis({
  data,
  kpis,
}: {
  data: AdsChartPoint[];
  kpis: AdsOverviewResponse["kpis"];
}) {
  const roasData = data
    .filter((point) => point.adSpend > 0)
    .map((point) => ({
      date: point.date,
      roas: point.totalAmount / point.adSpend,
    }));
  const averageRoas =
    roasData.length > 0
      ? roasData.reduce((sum, point) => sum + point.roas, 0) / roasData.length
      : 0;

  return (
    <div className="grid min-w-0 gap-6 xl:grid-cols-2 xl:divide-x xl:divide-border">
      <section className="min-w-0 xl:pr-6">
        <h3 className="text-sm font-semibold text-foreground">ROAS por dia</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Mostra se a eficiência acompanhou a variação do investimento.
        </p>
        {roasData.length < 2 ? (
          <ChartEmpty message="Dados insuficientes para mostrar a tendência." compact />
        ) : (
          <div className="mt-4" role="img" aria-label="Tendência diária do ROAS">
            <ResponsiveContainer width="100%" height={230}>
              <LineChart data={roasData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  tickFormatter={formatDate}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  tickFormatter={(value: number) => `${value.toFixed(1)}x`}
                  width={44}
                />
                <RechartsTooltip
                  formatter={(value) => [`${Number(value).toFixed(2)}x`, "ROAS"]}
                  labelFormatter={(value) => formatDate(String(value))}
                  contentStyle={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <ReferenceLine
                  y={averageRoas}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="roas"
                  stroke="var(--chart-primary)"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="xl:pl-6">
        <h3 className="text-sm font-semibold text-foreground">Funil de conversão</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Acompanhe o avanço de impressão até venda atribuída.
        </p>
        <ConversionFunnel kpis={kpis} />
      </section>
    </div>
  );
}

function ConversionFunnel({ kpis }: { kpis: AdsOverviewResponse["kpis"] }) {
  const stages = [
    { label: "Impressões", value: kpis.prints, context: "100% da base" },
    {
      label: "Cliques",
      value: kpis.clicks,
      context: `CTR ${formatPercent(kpis.ctr * 100, 2)}`,
    },
    {
      label: "Vendas por Ads",
      value: kpis.unitsAds,
      context: `Conversão ${formatPercent(kpis.conversionRate, 2)}`,
    },
  ];
  const maximum = Math.max(kpis.prints, 1);

  return (
    <ol className="mt-5 space-y-4">
      {stages.map((stage, index) => {
        const width = Math.max((stage.value / maximum) * 100, stage.value > 0 ? 2 : 0);
        return (
          <li key={stage.label}>
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">{stage.label}</p>
                <p className="text-xs text-muted-foreground">{stage.context}</p>
              </div>
              <span className="text-base font-semibold tabular-nums text-foreground">
                {formatNumber(stage.value)}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${width}%`, opacity: 1 - index * 0.18 }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RevenueAttribution({
  breakdown,
}: {
  breakdown: AdsOverviewResponse["salesBreakdown"];
}) {
  const rows = [
    { label: "Receita por Ads", value: breakdown.adsAmount, tone: "bg-primary" },
    {
      label: "Orgânico influenciado por Ads",
      value: breakdown.organicWithAds,
      tone: "bg-success",
    },
    {
      label: "Orgânico sem influência identificada",
      value: breakdown.organicWithoutAds,
      tone: "bg-muted-foreground",
    },
  ];
  const availableRows = rows.filter(
    (row): row is (typeof rows)[number] & { value: number } => row.value !== null,
  );
  const total = availableRows.reduce((sum, row) => sum + row.value, 0);

  if (total <= 0) return <ChartEmpty message="Sem receita para decompor neste período." />;

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <section>
        <h3 className="text-sm font-semibold text-foreground">Composição da receita</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          A comparação em barras preserva a diferença real entre as três origens.
        </p>
        <div className="mt-6 space-y-5">
          {rows.map((row) => {
            if (row.value === null) {
              return (
                <div key={row.label} className="border-b border-border pb-4 last:border-0">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm font-medium text-foreground">{row.label}</p>
                    <span className="text-sm text-muted-foreground">Indisponível</span>
                  </div>
                </div>
              );
            }
            const share = (row.value / total) * 100;
            return (
              <div key={row.label}>
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-foreground">{row.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatPercent(share)} do total analisado
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {formatBRL(row.value)}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${row.tone}`}
                    style={{ width: `${Math.max(share, row.value > 0 ? 2 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <aside className="border-t border-border pt-5 xl:border-t-0 xl:border-l xl:pl-6 xl:pt-0">
        <p className="text-sm font-medium text-muted-foreground">Receita analisada</p>
        <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {formatBRL(total)}
        </p>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Atribuição não implica causalidade. A leitura segue a classificação fornecida pelos snapshots de Publicidade.
        </p>
      </aside>
    </div>
  );
}

function AnalysisFact({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-foreground">
        {value}
      </dd>
      <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function ChartEmpty({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center rounded-lg border border-dashed border-border text-center text-sm text-muted-foreground ${compact ? "mt-4 h-48" : "h-72"}`}
    >
      {message}
    </div>
  );
}
