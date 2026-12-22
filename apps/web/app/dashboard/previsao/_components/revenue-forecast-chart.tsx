"use client";

import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { RevenueForecastResult } from "@/lib/types/dashboard";

const formatBRL = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const formatShort = (value: number) =>
  new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value);
const formatDay = (key: string) => key.slice(8, 10);

export function RevenueForecastChart({ data, showProjection = true }: {
  data: RevenueForecastResult["chart"];
  showProjection?: boolean;
}) {
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-foreground" aria-label="Legenda do gráfico">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="w-6 border-t-2 border-[var(--color-chart-primary)]" />
          Vendido
        </span>
        {showProjection ? <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="w-6 border-t-2 border-dashed border-[var(--color-chart-primary)]" />
          Estimado
        </span> : null}
      </div>
      <div
        role="img"
        aria-label={showProjection
          ? "Faturamento acumulado no mês, com vendas registradas em linha contínua e fechamento estimado em linha tracejada"
          : "Faturamento acumulado registrado no mês em linha contínua"}
        className="h-72 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis dataKey="date" tickFormatter={formatDay} axisLine={false} tickLine={false}
              minTickGap={24} tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} />
            <YAxis tickFormatter={formatShort} axisLine={false} tickLine={false}
              width={58} tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} />
            <Tooltip
              contentStyle={{ background: "var(--color-surface-raised)", border: "1px solid var(--color-border)", borderRadius: 10, color: "var(--color-foreground)", fontSize: 12 }}
              formatter={(value, name) => [formatBRL(Number(value)), name === "actual" ? "Realizado" : "Estimado"]}
              labelFormatter={(label) => `${String(label).slice(8, 10)}/${String(label).slice(5, 7)}`}
            />
            <Line type="monotone" dataKey="actual" name="actual" stroke="var(--color-chart-primary)"
              strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
            {showProjection ? <Line type="monotone" dataKey="projected" name="projected" stroke="var(--color-chart-primary)"
              strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={{ r: 4 }}
              isAnimationActive={false} /> : null}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
