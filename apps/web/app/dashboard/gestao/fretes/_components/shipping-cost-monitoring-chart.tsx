"use client";

import { useReducedMotion } from "framer-motion";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartFrame } from "@/app/dashboard/_components/chart-frame";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ShippingCostMonitoringSummary } from "@/lib/types/shipping-cost-monitoring";

interface IShippingCostMonitoringChartProps {
  summary?: ShippingCostMonitoringSummary | null;
  loading?: boolean;
  onRetry?: () => void;
}

const SERIES = [
  {
    key: "confirmedIncreases",
    label: "Aumentos confirmados",
    color: "var(--color-destructive)",
    dash: "0",
  },
  {
    key: "confirmedDecreases",
    label: "Reduções confirmadas",
    color: "var(--color-chart-positive)",
    dash: "6 4",
  },
  {
    key: "suspectedCount",
    label: "Em confirmação",
    color: "var(--color-chart-attention)",
    dash: "2 4",
  },
] as const;

function shortDate(date: string): string {
  return date.slice(5).split("-").reverse().join("/");
}

function fullDate(date: string): string {
  return date.split("-").reverse().join("/");
}

export function ShippingCostMonitoringChart({
  summary,
  loading = false,
  onRetry,
}: IShippingCostMonitoringChartProps) {
  const reduceMotion = useReducedMotion();
  const history = summary?.history;
  const hasChanges = history?.some(
    (point) =>
      point.confirmedIncreases +
        point.confirmedDecreases +
        point.suspectedCount >
      0,
  );

  return (
    <ChartFrame
      title="Alterações ao longo do tempo"
      description="Situação atual das alterações, por dia de detecção. Considera o período e as contas selecionadas, sem os filtros da lista."
    >
      {loading ? (
        <div
          role="status"
          aria-label="Carregando histórico de alterações de frete"
        >
          <Skeleton className="h-64 w-full motion-reduce:animate-none" />
          <span className="sr-only">
            Carregando histórico de alterações de frete
          </span>
        </div>
      ) : !history ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
          <p className="text-sm text-muted-foreground" role="status">
            Histórico de alterações indisponível neste momento.
          </p>
          {onRetry ? (
            <Button variant="outline" className="min-h-11" onClick={onRetry}>
              Tentar novamente
            </Button>
          ) : null}
        </div>
      ) : !hasChanges ? (
        <div
          className="flex min-h-64 items-center justify-center text-center text-sm text-muted-foreground"
          role="status"
        >
          Nenhuma alteração detectada no período selecionado.
        </div>
      ) : (
        <div>
          <ul
            className="mb-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground"
            aria-label="Legenda do gráfico de frete"
          >
            {SERIES.map((series) => (
              <li key={series.key} className="flex items-center gap-2">
                <svg
                  width="24"
                  height="16"
                  viewBox="0 0 24 16"
                  aria-hidden="true"
                >
                  <line
                    x1="0"
                    y1="8"
                    x2="24"
                    y2="8"
                    stroke={series.color}
                    strokeWidth="2"
                    strokeDasharray={series.dash}
                  />
                </svg>
                <span>{series.label}</span>
              </li>
            ))}
          </ul>
          <div
            role="group"
            aria-label="Quantidade diária de alterações de frete por situação atual"
            className="h-64 min-w-0 w-full sm:h-72"
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={history}
                margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                accessibilityLayer
              >
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={32}
                  tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                />
                <YAxis
                  allowDecimals={false}
                  domain={[0, "auto"]}
                  width={36}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                />
                <Tooltip
                  labelFormatter={(date) => fullDate(String(date))}
                  formatter={(value) => Number(value).toLocaleString("pt-BR")}
                  contentStyle={{
                    background: "var(--color-surface-raised)",
                    border: "1px solid var(--color-border)",
                    borderRadius: "var(--radius-md)",
                    color: "var(--color-foreground)",
                    fontSize: 12,
                  }}
                />
                {SERIES.map((series) => (
                  <Line
                    key={series.key}
                    type="linear"
                    dataKey={series.key}
                    name={series.label}
                    stroke={series.color}
                    strokeWidth={2}
                    strokeDasharray={series.dash}
                    dot={history.length === 1}
                    activeDot={{ r: 4 }}
                    isAnimationActive={!reduceMotion}
                    animationDuration={200}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            No período:{" "}
            {history
              .reduce((total, point) => total + point.confirmedIncreases, 0)
              .toLocaleString("pt-BR")}{" "}
            aumentos confirmados,{" "}
            {history
              .reduce((total, point) => total + point.confirmedDecreases, 0)
              .toLocaleString("pt-BR")}{" "}
            reduções confirmadas e{" "}
            {history
              .reduce((total, point) => total + point.suspectedCount, 0)
              .toLocaleString("pt-BR")}{" "}
            em confirmação.
          </p>
          <details className="mt-3 border-t border-border text-sm">
            <summary className="min-h-11 cursor-pointer content-center rounded-md py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Ver dados por dia
            </summary>
            <table className="w-full table-fixed text-sm tabular-nums">
              <caption className="sr-only">
                Alterações de frete por data de detecção e situação atual
              </caption>
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-3 pr-2 text-left font-medium">
                    Data
                  </th>
                  <th scope="col" className="px-1 py-3 text-right font-medium">
                    Aumentos confirmados
                  </th>
                  <th scope="col" className="px-1 py-3 text-right font-medium">
                    Reduções confirmadas
                  </th>
                  <th scope="col" className="py-3 pl-1 text-right font-medium">
                    Em confirmação
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.map((point) => (
                  <tr
                    key={point.date}
                    className="border-b border-border/60 text-foreground last:border-0"
                  >
                    <th scope="row" className="py-3 pr-2 text-left font-normal">
                      <time dateTime={point.date}>{fullDate(point.date)}</time>
                    </th>
                    <td className="px-1 py-3 text-right">
                      {point.confirmedIncreases.toLocaleString("pt-BR")}
                    </td>
                    <td className="px-1 py-3 text-right">
                      {point.confirmedDecreases.toLocaleString("pt-BR")}
                    </td>
                    <td className="py-3 pl-1 text-right">
                      {point.suspectedCount.toLocaleString("pt-BR")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
    </ChartFrame>
  );
}
