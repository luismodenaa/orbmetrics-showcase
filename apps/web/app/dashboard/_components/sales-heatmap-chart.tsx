"use client";

import { Info } from "lucide-react";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { SalesHeatmapResult } from "@/lib/types/dashboard";

// ── Constantes ────────────────────────────────────────────────────────────────

const DAYS_FULL = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const DAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const HOUR_BUCKETS = [
  { label: "0–3h", start: 0, end: 4 },
  { label: "4–7h", start: 4, end: 8 },
  { label: "8–11h", start: 8, end: 12 },
  { label: "12–15h", start: 12, end: 16 },
  { label: "16–19h", start: 16, end: 20 },
  { label: "20–23h", start: 20, end: 24 },
] as const;

// ── Escala de intensidade ─────────────────────────────────────────────────────

type Intensity = "none" | "low" | "medium" | "high";

function getIntensity(value: number, maxVal: number): Intensity {
  if (value === 0 || maxVal === 0) return "none";
  const pct = value / maxVal;
  if (pct <= 0.33) return "low";
  if (pct <= 0.66) return "medium";
  return "high";
}

const BUBBLE_SIZE: Record<Intensity, number> = {
  none: 6,
  low: 10,
  medium: 15,
  high: 20,
};

// Cores em inline style para garantir que o Tailwind não purgue as classes dinâmicas
const BUBBLE_COLOR: Record<Intensity, string> = {
  none: "var(--color-muted-foreground)",
  low: "var(--color-chart-primary)",
  medium: "var(--color-chart-primary)",
  high: "var(--color-chart-primary)",
};

const BUBBLE_OPACITY: Record<Intensity, number> = {
  none: 0.2,
  low: 0.7,
  medium: 0.85,
  high: 1,
};

// ── Formatters ────────────────────────────────────────────────────────────────

function padHour(h: number) {
  return String(h).padStart(2, "0");
}

function formatHourRange(start: number, end: number) {
  return `Das ${padHour(start)}:00 às ${padHour(end)}:00`;
}

// ── Componente de bolha ───────────────────────────────────────────────────────

function Bubble({
  value,
  maxVal,
  title,
}: {
  value: number;
  maxVal: number;
  title: string;
}) {
  const intensity = getIntensity(value, maxVal);
  const size = BUBBLE_SIZE[intensity];

  return (
    <div
      className="flex h-full w-full items-center justify-center"
      title={`${title}: ${value} venda${value !== 1 ? "s" : ""}`}
      aria-label={`${title}: ${value} venda${value !== 1 ? "s" : ""}`}
      role="img"
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          backgroundColor: BUBBLE_COLOR[intensity],
          opacity: BUBBLE_OPACITY[intensity],
          transition: "transform 0.15s ease, opacity 0.15s ease",
          flexShrink: 0,
        }}
      />
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────

interface SalesHeatmapChartProps {
  data: SalesHeatmapResult | null;
}

export function SalesHeatmapChart({ data }: SalesHeatmapChartProps) {
  // ── Estado vazio ───────────────────────────────────────────────────────────
  if (!data || data.cells.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Concentração de vendas por dia e horário
          </span>
          <MetricTooltip
            title="Concentração de vendas"
            description="Mostra em quais dias e horários há mais pedidos. Útil para programar campanhas e gestão de equipe."
          />
        </div>
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-muted-foreground">
          <p className="text-sm">Nenhum dado disponível</p>
        </div>
      </div>
    );
  }

  // ── Montagem da matriz ─────────────────────────────────────────────────────
  // matrix[dow][hour] = orders
  const matrix: number[][] = Array.from({ length: 7 }, () =>
    new Array(24).fill(0),
  );
  for (const cell of data.cells) {
    matrix[cell.dayOfWeek][cell.hour] = cell.orders;
  }

  const maxVal = Math.max(...data.cells.map((c) => c.orders));
  const rowTotals = matrix.map((row) => row.reduce((s, v) => s + v, 0));
  const bucketMatrix = matrix.map((row) =>
    HOUR_BUCKETS.map((bucket) =>
      row
        .slice(bucket.start, bucket.end)
        .reduce((sum, value) => sum + value, 0),
    ),
  );
  const bucketMax = Math.max(...bucketMatrix.flat());

  return (
    <div className="rounded-xl border border-border bg-card">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold text-foreground">
              Concentração de vendas por dia e horário
            </span>
            <MetricTooltip
              title="Concentração de vendas"
              description="Mostra em quais dias e horários há mais pedidos. Útil para programar campanhas e gestão de equipe."
            />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Intensidade média dos pedidos no recorte selecionado.
          </p>
        </div>
        <span className="w-fit shrink-0 rounded-full border border-primary/20 bg-primary/8 px-2.5 py-1 text-xs font-medium text-primary">
          Pico · {DAYS_SHORT[data.bestDay]}, {padHour(data.bestHourStart)}h–
          {padHour(data.bestHourEnd)}h
        </span>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        {/* Banner de média */}
        {data.isAveraged && (
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/15 bg-primary/6 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            <Info className="w-4 h-4 mt-0.5 shrink-0" />
            <p>
              Como o período abrange mais de uma semana, cada dia representa a
              média das ocorrências daquele dia da semana.
            </p>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border sm:grid-cols-4">
          <div className="border-b border-r border-border p-3 sm:border-b-0">
            <p className="text-xs text-muted-foreground">Pedidos no período</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {data.totalOrders.toLocaleString("pt-BR")}
            </p>
          </div>
          <div className="border-b border-border p-3 sm:border-b-0 sm:border-r">
            <p className="text-xs text-muted-foreground">Média diária</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {data.avgDailyOrders.toLocaleString("pt-BR")}
            </p>
          </div>
          <div className="border-r border-border p-3">
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              Dia com mais vendas
              <MetricTooltip
                title="Dia com mais vendas"
                description="Dia da semana com o maior volume acumulado de pedidos no período."
              />
            </p>
            <p className="mt-1 truncate text-base font-semibold text-foreground">
              {DAYS_FULL[data.bestDay]}
            </p>
          </div>
          <div className="p-3">
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              Melhor intervalo
              <MetricTooltip
                title="Intervalo com mais vendas"
                description="Janela de 6 horas consecutivas com maior concentração de pedidos."
              />
            </p>
            <p className="mt-1 truncate text-base font-semibold text-foreground">
              {formatHourRange(data.bestHourStart, data.bestHourEnd)}
            </p>
          </div>
        </div>

        {/* Mobile: quatro horas por faixa para preservar comparação sem scroll. */}
        <div
          className="md:hidden"
          aria-label="Concentração de vendas agrupada em faixas de quatro horas"
        >
          <div className="grid grid-cols-[3.5rem_repeat(6,minmax(0,1fr))] gap-1">
            <span />
            {HOUR_BUCKETS.map((bucket) => (
              <span
                key={bucket.label}
                className="pb-1 text-center text-[10px] font-medium text-muted-foreground"
              >
                {bucket.label}
              </span>
            ))}
            {bucketMatrix.map((row, dayIndex) => (
              <div key={DAYS_SHORT[dayIndex]} className="contents">
                <span className="flex items-center text-xs text-muted-foreground">
                  {DAYS_SHORT[dayIndex]}
                </span>
                {row.map((value, bucketIndex) => (
                  <span key={HOUR_BUCKETS[bucketIndex].label} className="h-9">
                    <Bubble
                      value={value}
                      maxVal={bucketMax}
                      title={`${DAYS_FULL[dayIndex]}, ${HOUR_BUCKETS[bucketIndex].label}`}
                    />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Tablet e desktop: leitura horária completa. */}
        <div className="-mx-1 hidden md:block">
          {/* A largura mínima cabe a partir do breakpoint md. */}
          <div style={{ minWidth: 640 }} className="px-1">
            {/* Cabeçalho de horas */}
            <div className="flex items-center">
              {/* Espaço da coluna de dia */}
              <div className="w-28 shrink-0" />
              {HOURS.map((h) => (
                <div
                  key={h}
                  className="flex-1 text-center text-[10px] text-muted-foreground font-medium"
                  style={{ minWidth: 22 }}
                >
                  {padHour(h)}
                </div>
              ))}
              {/* Espaço "Total" */}
              <div className="w-10 shrink-0 text-right text-[10px] text-muted-foreground font-medium pr-1">
                Total
              </div>
            </div>

            {/* Linhas de dias */}
            {Array.from({ length: 7 }, (_, dow) => (
              <div
                key={dow}
                className="flex items-center"
                style={{ height: 32 }}
              >
                {/* Nome do dia */}
                <div className="w-28 shrink-0 text-xs text-muted-foreground pr-2 text-right">
                  <span className="hidden sm:inline">{DAYS_FULL[dow]}</span>
                  <span className="sm:hidden">{DAYS_SHORT[dow]}</span>
                </div>

                {/* Bolhas */}
                {HOURS.map((hr) => (
                  <div
                    key={hr}
                    className="flex-1"
                    style={{ minWidth: 22, height: 32 }}
                  >
                    <Bubble
                      value={matrix[dow][hr]}
                      maxVal={maxVal}
                      title={`${DAYS_FULL[dow]} ${padHour(hr)}:00`}
                    />
                  </div>
                ))}

                {/* Total da linha */}
                <div className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums pr-1">
                  {Math.round(rowTotals[dow])}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Legenda */}
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1">
          {(
            [
              { intensity: "none" as Intensity, label: "Sem vendas" },
              { intensity: "low" as Intensity, label: "Baixa" },
              { intensity: "medium" as Intensity, label: "Média" },
              { intensity: "high" as Intensity, label: "Alta" },
            ] as const
          ).map(({ intensity, label }) => (
            <div key={label} className="flex items-center gap-1.5">
              <div
                style={{
                  width: BUBBLE_SIZE[intensity],
                  height: BUBBLE_SIZE[intensity],
                  borderRadius: "50%",
                  backgroundColor: BUBBLE_COLOR[intensity],
                  opacity: BUBBLE_OPACITY[intensity],
                  flexShrink: 0,
                }}
              />
              <span className="text-xs text-muted-foreground">
                {label}
                {intensity === "low" && maxVal > 0
                  ? ` · até ${Math.ceil(maxVal * 0.33)}`
                  : intensity === "medium" && maxVal > 0
                    ? ` · até ${Math.ceil(maxVal * 0.66)}`
                    : intensity === "high" && maxVal > 0
                      ? ` · até ${maxVal}`
                      : ""}
              </span>
            </div>
          ))}
        </div>

        <details className="group rounded-lg border border-border bg-background/40">
          <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            Ver dados do mapa
          </summary>
          <div className="border-t border-border p-3">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-xs">
                <caption className="sr-only">
                  Pedidos por dia da semana e faixa de quatro horas
                </caption>
                <thead>
                  <tr className="text-muted-foreground">
                    <th className="pb-2 text-left font-medium">Dia</th>
                    {HOUR_BUCKETS.map((bucket) => (
                      <th
                        key={bucket.label}
                        className="pb-2 text-right font-medium"
                      >
                        {bucket.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {bucketMatrix.map((row, dayIndex) => (
                    <tr key={DAYS_FULL[dayIndex]}>
                      <th className="py-2 text-left font-medium text-foreground">
                        {DAYS_FULL[dayIndex]}
                      </th>
                      {row.map((value, bucketIndex) => (
                        <td
                          key={HOUR_BUCKETS[bucketIndex].label}
                          className="py-2 text-right tabular-nums text-muted-foreground"
                        >
                          {value.toLocaleString("pt-BR")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
