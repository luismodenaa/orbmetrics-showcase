"use client";

import { useReducedMotion } from "framer-motion";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBRL } from "./financial-format";
import type { FinancialOverviewResponse } from "@/lib/types/financial";

function formatShort(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)} mi`;
  if (abs >= 1_000) return `R$ ${(value / 1_000).toFixed(0)} mil`;
  return `R$ ${value.toFixed(0)}`;
}

function dateLabel(start: string, end: string): string {
  const from = start.slice(5, 10).split("-").reverse().join("/");
  const to = end.slice(5, 10).split("-").reverse().join("/");
  return from === to ? from : `${from}–${to}`;
}

const labels: Record<string, string> = {
  netRevenue: "Receita líquida",
  expenses: "Custos e despesas",
  netProfit: "Lucro líquido",
};

export function FinancialResultsChart({
  data,
}: {
  data: FinancialOverviewResponse["series"];
}) {
  const reduceMotion = useReducedMotion();
  const points = data.map((point) => ({
    ...point,
    label: dateLabel(point.periodStart, point.periodEnd),
  }));

  if (points.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
        Sem dados financeiros consolidados para o período.
      </div>
    );
  }

  return (
    <div>
      <div
        role="img"
        aria-label="Evolução da receita líquida, custos e despesas e lucro líquido"
        className="h-72 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={24}
              tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={68}
              tickFormatter={formatShort}
              tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            />
            <Tooltip
              contentStyle={{
                background: "var(--color-surface-raised)",
                border: "1px solid var(--color-border)",
                borderRadius: 10,
                color: "var(--color-foreground)",
                fontSize: 12,
              }}
              formatter={(value, name) => [formatBRL(Number(value)), labels[String(name)] ?? String(name)]}
            />
            <Legend
              verticalAlign="top"
              align="right"
              height={32}
              formatter={(value) => labels[value] ?? value}
              wrapperStyle={{ fontSize: 12, color: "var(--color-muted-foreground)" }}
            />
            <Line type="monotone" dataKey="netRevenue" stroke="var(--color-chart-primary)" strokeWidth={2.5} dot={false} isAnimationActive={!reduceMotion} />
            <Line type="monotone" dataKey="expenses" stroke="var(--color-chart-attention)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={!reduceMotion} />
            <Line type="monotone" dataKey="netProfit" stroke="var(--color-chart-positive)" strokeWidth={2.5} dot={false} isAnimationActive={!reduceMotion} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 rounded-lg border border-border bg-background px-3 py-2 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Ver dados do gráfico</summary>
        <div className="mt-3 space-y-2">
          {points.map((point) => (
            <div key={`${point.periodStart}-${point.periodEnd}`} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b border-border/60 pb-2 last:border-0">
              <span className="text-foreground">{point.label}</span>
              <span className="text-right tabular-nums text-success">{formatBRL(point.netProfit)}</span>
              <span className="text-xs text-muted-foreground">Receita {formatBRL(point.netRevenue)}</span>
              <span className="text-right text-xs tabular-nums text-muted-foreground">Despesas {formatBRL(point.expenses)}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
