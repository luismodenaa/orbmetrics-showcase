"use client";

import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Cell,
} from "recharts";
import type { ABCItem, DashboardAbcMetric } from "@/lib/types/dashboard";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { ChartFrame } from "./chart-frame";

// ── Constantes de cor por classe ──────────────────────────────────────────────

const CLASS_COLORS = {
  A: "var(--success)",
  B: "var(--warning)",
  C: "var(--primary)",
} as const;

const CLASS_BG = {
  A: "border-success/20 bg-success/10 text-success",
  B: "border-warning/20 bg-warning/10 text-warning",
  C: "border-primary/20 bg-primary/10 text-primary",
} as const;

const CLASS_DOT = {
  A: "bg-success",
  B: "bg-warning",
  C: "bg-primary",
} as const;

// ── Formatters ────────────────────────────────────────────────────────────────

function formatBRL(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(1)}k`;
  return `R$ ${v.toFixed(0)}`;
}

function formatBRLFull(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatUnits(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return `${Math.round(v)}`;
}

function truncate(text: string, max: number) {
  return text.length > max ? text.slice(0, max).trimEnd() + "…" : text;
}

// ── Tooltip personalizado ─────────────────────────────────────────────────────

interface TooltipPayload {
  payload?: ABCItem & { itemIndex: number };
}

function getCumulativeShare(item: ABCItem) {
  return item.cumulativeSharePercent ?? item.cumulativeRevenuePercent ?? 0;
}

function CustomTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  metric: DashboardAbcMetric;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div
      className="rounded-lg border border-border bg-card p-3 shadow-lg text-xs max-w-56"
      style={{ pointerEvents: "none" }}
    >
      <p className="font-semibold text-foreground mb-1.5 leading-snug">
        {truncate(item.title, 50)}
      </p>

      <div className="space-y-1 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span>Classe</span>
          <span
            className="font-bold text-sm"
            style={{ color: CLASS_COLORS[item.abcClass] }}
          >
            {item.abcClass}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span>{metric === "soldQty" ? "Unidades" : "Faturamento"}</span>
          <span className="font-medium text-foreground tabular-nums">
            {metric === "soldQty"
              ? item.soldQty.toLocaleString("pt-BR")
              : formatBRLFull(item.revenue)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span>{metric === "soldQty" ? "Faturamento" : "Unidades"}</span>
          <span className="font-medium text-foreground tabular-nums">
            {metric === "soldQty"
              ? formatBRLFull(item.revenue)
              : item.soldQty.toLocaleString("pt-BR")}
          </span>
        </div>
        {item.profit !== 0 && (
          <div className="flex items-center justify-between gap-4">
            <span>Margem</span>
            <span className="font-medium text-foreground tabular-nums">
              {item.profitMargin.toFixed(1)}%
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-border">
          <span>Acumulado</span>
          <span className="font-medium text-foreground tabular-nums">
            {getCumulativeShare(item).toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

// ── Summary cards A / B / C ──────────────────────────────────────────────────

interface ClassStats {
  count: number;
  value: number;
  sharePercent: number;
}

function buildStats(
  items: ABCItem[],
  metric: DashboardAbcMetric,
): Record<'A' | 'B' | 'C', ClassStats> {
  const total = items.reduce((s, i) => s + i[metric], 0);
  const stats: Record<'A' | 'B' | 'C', ClassStats> = {
    A: { count: 0, value: 0, sharePercent: 0 },
    B: { count: 0, value: 0, sharePercent: 0 },
    C: { count: 0, value: 0, sharePercent: 0 },
  };
  for (const item of items) {
    stats[item.abcClass].count++;
    stats[item.abcClass].value += item[metric];
  }
  for (const cls of ['A', 'B', 'C'] as const) {
    stats[cls].sharePercent =
      total > 0 ? Math.round((stats[cls].value / total) * 1000) / 10 : 0;
  }
  return stats;
}

const CLASS_LABELS: Record<'A' | 'B' | 'C', { label: string; descRevenue: string; descSoldQty: string }> = {
  A: {
    label: "Classe A",
    descRevenue: "Produtos com maior impacto no faturamento.",
    descSoldQty: "Produtos estrela de giro alto. Merecem atenção máxima.",
  },
  B: {
    label: "Classe B",
    descRevenue: "Produtos intermediários. Complementam o portfólio.",
    descSoldQty: "Produtos de suporte. Podem ser promovidos para A.",
  },
  C: {
    label: "Classe C",
    descRevenue: "Produtos de nicho. Menor impacto no faturamento.",
    descSoldQty: "Cauda longa. Baixo giro e menor impacto operacional.",
  },
};

// ── Componente principal ──────────────────────────────────────────────────────

interface AbcCurveChartProps {
  items: ABCItem[];
  metric?: DashboardAbcMetric;
}

export function AbcCurveChart({ items, metric }: AbcCurveChartProps) {
  const resolvedMetric = metric ?? items[0]?.abcMetric ?? "revenue";

  if (items.length === 0) {
    return (
      <ChartFrame
        title="Curva ABC"
        description="Concentração dos produtos por impacto no resultado do período."
        action={
          <MetricTooltip
            title="Curva ABC"
            description={
              resolvedMetric === "soldQty"
                ? "Classifica produtos pelo impacto no giro total de unidades vendidas. Útil para priorizar estoque, operação e reposição."
                : "Classifica produtos pelo impacto no faturamento total. Classe A = 80% da receita, Classe B = 15%, Classe C = 5%. Útil para priorizar estoque e campanhas."
            }
          />
        }
      >
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-muted-foreground">
          <p className="text-sm">Nenhum dado disponível</p>
        </div>
      </ChartFrame>
    );
  }

  const stats = buildStats(items, resolvedMetric);

  // Limita exibição no gráfico a 60 itens para não poluir
  const chartItems = items.slice(0, 60).map((item, i) => ({
    ...item,
    itemIndex: i + 1,
    cumulativeChartPercent: getCumulativeShare(item),
  }));

  // Encontra índice de transição A→B e B→C para os rótulos da referência
  const abBoundary = chartItems.findLast((i) => i.abcClass === 'A')?.itemIndex;
  const bcBoundary = chartItems.findLast((i) => i.abcClass === 'B')?.itemIndex;

  return (
    <ChartFrame
      title="Curva ABC"
      description="Visual de Pareto para priorizar o portfólio sem tratar a cauda longa como desempenho ruim."
      action={
        <div className="flex items-center gap-2">
          <MetricTooltip
            title="Curva ABC"
            description={
              resolvedMetric === "soldQty"
                ? "Classifica produtos pelo impacto no giro total de unidades vendidas. Útil para priorizar estoque, operação e reposição."
                : "Classifica produtos pelo impacto no faturamento total. Classe A = 80% da receita, Classe B = 15%, Classe C = 5%. Útil para priorizar estoque e campanhas."
            }
          />
          <span className="text-xs text-muted-foreground">
            {items.length} produto{items.length !== 1 ? "s" : ""}
          </span>
        </div>
      }
      contentClassName="p-0"
    >

      {/* Cards de resumo A / B / C */}
      <div className="grid grid-cols-1 gap-3 px-4 pt-4 sm:grid-cols-3 sm:px-5">
        {(["A", "B", "C"] as const).map((cls) => (
          <div
            key={cls}
            className={`rounded-lg border px-3 py-2.5 ${CLASS_BG[cls]}`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <div className={`w-2 h-2 rounded-full ${CLASS_DOT[cls]}`} />
              <span className="text-xs font-semibold">{CLASS_LABELS[cls].label}</span>
            </div>
            <p className="text-base font-bold tabular-nums">
              {resolvedMetric === "soldQty"
                ? `${stats[cls].value.toLocaleString("pt-BR")} un.`
                : formatBRL(stats[cls].value)}
            </p>
            <p className="text-xs opacity-80 tabular-nums mt-0.5">
              {stats[cls].count} produto{stats[cls].count !== 1 ? "s" : ""} · {stats[cls].sharePercent}%
            </p>
            <p className="text-xs opacity-60 mt-1 leading-tight hidden lg:block">
              {resolvedMetric === "soldQty"
                ? CLASS_LABELS[cls].descSoldQty
                : CLASS_LABELS[cls].descRevenue}
            </p>
          </div>
        ))}
      </div>

      {/* Gráfico de Pareto */}
      <div className="px-4 pt-4 pb-4">
        {/* Legenda inline */}
        <div className="flex items-center gap-4 mb-3 px-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <div className="w-3 h-3 rounded-sm bg-success/80" />
            <span>Classe A</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <div className="w-3 h-3 rounded-sm bg-warning/80" />
            <span>Classe B</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <div className="w-3 h-3 rounded-sm bg-primary/80" />
            <span>Classe C</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground ml-2">
            <div className="w-5 h-0 border-t-2 border-dashed border-foreground/40" />
            <span>Acumulado %</span>
          </div>
        </div>

        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart
            data={chartItems}
            margin={{ top: 4, right: 40, left: 0, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />

            <XAxis
              dataKey="itemIndex"
              tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              label={{
                value: resolvedMetric === "soldQty" ? "Produtos (rank por giro)" : "Produtos (rank por faturamento)",
                position: "insideBottom",
                offset: -2,
                style: { fontSize: 10, fill: "var(--color-muted-foreground)" },
              }}
              height={32}
            />

            {/* Y esquerdo: métrica base */}
            <YAxis
              yAxisId="metric"
              tickFormatter={resolvedMetric === "soldQty" ? formatUnits : formatBRL}
              tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              width={56}
            />

            {/* Y direito: % acumulado */}
            <YAxis
              yAxisId="percent"
              orientation="right"
              domain={[0, 100]}
              tickFormatter={(v) => `${v}%`}
              tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              width={36}
            />

            <Tooltip content={<CustomTooltip metric={resolvedMetric} />} />

            {/* Linha de referência 80% (A→B) */}
            <ReferenceLine
              yAxisId="percent"
              y={80}
              stroke="var(--success)"
              strokeDasharray="4 3"
              strokeWidth={1.5}
              label={{
                value: "80%",
                position: "right",
                style: { fontSize: 9, fill: "var(--success)" },
                offset: 4,
              }}
            />

            {/* Linha de referência 95% (B→C) */}
            <ReferenceLine
              yAxisId="percent"
              y={95}
              stroke="var(--warning)"
              strokeDasharray="4 3"
              strokeWidth={1.5}
              label={{
                value: "95%",
                position: "right",
                style: { fontSize: 9, fill: "var(--warning)" },
                offset: 4,
              }}
            />

            {/* Linha vertical A→B */}
            {abBoundary && abBoundary < chartItems.length && (
              <ReferenceLine
                yAxisId="metric"
                x={abBoundary + 0.5}
                stroke="var(--success)"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            )}

            {/* Linha vertical B→C */}
            {bcBoundary && bcBoundary < chartItems.length && (
              <ReferenceLine
                yAxisId="metric"
                x={bcBoundary + 0.5}
                stroke="var(--warning)"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            )}

            {/* Barras coloridas por classe */}
            <Bar yAxisId="metric" dataKey={resolvedMetric} maxBarSize={20} radius={[2, 2, 0, 0]}>
              {chartItems.map((item) => (
                <Cell
                  key={`${item.externalId}:${item.marketplace}`}
                  fill={CLASS_COLORS[item.abcClass]}
                  fillOpacity={0.8}
                />
              ))}
            </Bar>

            {/* Linha de acumulado */}
            <Line
              yAxisId="percent"
              type="monotone"
              dataKey="cumulativeChartPercent"
              stroke="var(--color-foreground)"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 3 }}
              strokeDasharray="5 3"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}
