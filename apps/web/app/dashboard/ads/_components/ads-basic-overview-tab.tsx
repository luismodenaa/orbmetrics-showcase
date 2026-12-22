"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricStrip } from "../../_components/metric-strip";
import type { AdsBasicOverviewResponse } from "@/lib/types/ads";

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatBRLShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(1)} mi`;
  }
  if (Math.abs(value) >= 1_000) {
    return `R$ ${(value / 1_000).toFixed(1)} mil`;
  }
  return `R$ ${value.toFixed(0)}`;
}

function formatDate(value: string): string {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

export function AdsBasicOverviewTab({
  data,
}: {
  data: AdsBasicOverviewResponse;
}) {
  return (
    <div className="space-y-5">
      <MetricStrip
        items={[
          {
            label: "Investimento em Ads",
            value: formatBRL(data.kpis.adSpend),
            state: "attention",
          },
          {
            label: "Receita por Ads",
            value: formatBRL(data.kpis.totalAmount),
            state: "positive",
          },
        ]}
      />

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Evolução de investimento e receita</CardTitle>
          <p className="text-sm text-muted-foreground">
            Valores consolidados por dia no período selecionado.
          </p>
        </CardHeader>
        <CardContent>
          {data.chartData.length === 0 ? (
            <div className="flex min-h-72 items-center justify-center text-sm text-muted-foreground">
              Sem dados para o período selecionado.
            </div>
          ) : (
            <div
              className="min-w-0"
              role="img"
              aria-label="Evolução diária do investimento e da receita por anúncios"
            >
              <ResponsiveContainer width="100%" height={300}>
                <LineChart
                  data={data.chartData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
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
                      name === "adSpend" ? "Investimento" : "Receita por Ads",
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
                      value === "adSpend" ? "Investimento" : "Receita por Ads"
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
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
