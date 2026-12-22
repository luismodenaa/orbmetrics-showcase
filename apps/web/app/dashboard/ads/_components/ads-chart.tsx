"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import type { AdsChartPoint } from "@/lib/types/ads";

interface AdsChartProps {
  data: AdsChartPoint[];
}

function formatBRL(v: number): string {
  return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatBRLShort(v: number): string {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(1)}k`;
  return `R$ ${v.toFixed(0)}`;
}

const LEGEND_LABELS: Record<string, string> = {
  adSpend: "Gasto ADS",
  totalAmount: "Receita ADS",
  organicUnitsAmount: "Receita Orgânica",
};

export function AdsChart({ data }: AdsChartProps) {
  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
        Sem dados para o período selecionado
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
          tickFormatter={(v: string) => {
            const [, month, day] = v.split("-");
            return `${day}/${month}`;
          }}
          interval="preserveStartEnd"
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
          tickFormatter={formatBRLShort}
          width={62}
        />
        <Tooltip
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          formatter={(value: any, name: any) => [
            formatBRL(Number(value)),
            LEGEND_LABELS[String(name)] ?? String(name),
          ]}
          contentStyle={{
            background: "var(--color-card)",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            fontSize: 12,
          }}
          labelStyle={{ color: "var(--color-foreground)" }}
        />
        <Legend formatter={(v: string) => LEGEND_LABELS[v] ?? v} />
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
  );
}
