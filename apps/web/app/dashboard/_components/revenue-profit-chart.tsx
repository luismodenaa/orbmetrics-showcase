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
import type { DashboardChartPoint } from "@/lib/types/dashboard";

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatBRLShort(value: number): string {
  const absolute = Math.abs(value);
  if (absolute >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)} mi`;
  if (absolute >= 1_000) return `R$ ${(value / 1_000).toFixed(0)} mil`;
  return `R$ ${value.toFixed(0)}`;
}

export function RevenueProfitChart({ data }: { data: DashboardChartPoint[] }) {
  const reduceMotion = useReducedMotion();

  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
        Sem dados consolidados para o período selecionado.
      </div>
    );
  }

  const strongestDay = data.reduce((best, current) =>
    current.revenue > best.revenue ? current : best,
  );

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        Maior faturamento em <strong className="font-medium text-foreground">{strongestDay.date}</strong>,
        com <strong className="font-medium text-foreground">{formatBRL(strongestDay.revenue)}</strong>.
      </p>
      <div
        role="img"
        aria-label="Gráfico de linhas comparando faturamento e lucro após Ads por dia"
        className="h-72 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="date"
              axisLine={false}
              tickLine={false}
              minTickGap={28}
              tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={68}
              tickFormatter={formatBRLShort}
              tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            />
            <Tooltip
              cursor={{ stroke: "var(--color-border)" }}
              contentStyle={{
                background: "var(--color-surface-raised)",
                border: "1px solid var(--color-border)",
                borderRadius: 10,
                color: "var(--color-foreground)",
                fontSize: 12,
              }}
              formatter={(value, name) => [
                formatBRL(Number(value)),
                name === "revenue" ? "Faturamento" : "Lucro após Ads",
              ]}
            />
            <Legend
              verticalAlign="top"
              align="right"
              height={32}
              formatter={(value) => (value === "revenue" ? "Faturamento" : "Lucro após Ads")}
              wrapperStyle={{ fontSize: 12, color: "var(--color-muted-foreground)" }}
            />
            <Line
              type="monotone"
              dataKey="revenue"
              stroke="var(--color-chart-primary)"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4, fill: "var(--color-chart-primary)" }}
              isAnimationActive={!reduceMotion}
            />
            <Line
              type="monotone"
              dataKey="profit"
              stroke="var(--color-chart-positive)"
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              activeDot={{ r: 4, fill: "var(--color-chart-positive)" }}
              isAnimationActive={!reduceMotion}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 rounded-lg border border-border bg-background px-3 py-2 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Ver dados do gráfico</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-110 text-sm">
            <thead>
              <tr className="border-b border-border/60 bg-muted/20 text-left text-xs text-muted-foreground">
                <th className="pb-2 font-medium">Data</th>
                <th className="pb-2 text-right font-medium">Faturamento</th>
                <th className="pb-2 text-right font-medium">Lucro após Ads</th>
              </tr>
            </thead>
            <tbody>
              {data.map((point) => (
                <tr key={point.date} className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/20">
                  <td className="py-2 text-foreground">{point.date}</td>
                  <td className="py-2 text-right text-foreground tabular-nums">{formatBRL(point.revenue)}</td>
                  <td className="py-2 text-right text-foreground tabular-nums">{formatBRL(point.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
