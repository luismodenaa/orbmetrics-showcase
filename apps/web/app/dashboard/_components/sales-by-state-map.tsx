"use client";

import { useMemo, useState } from "react";
import brazilMap from "@svg-maps/brazil";
import { Info, MapPin } from "lucide-react";
import { ChartFrame } from "./chart-frame";
import type {
  SalesByStateEntry,
  SalesByStateResult,
} from "@/lib/types/dashboard";

type SalesMapMetric = "revenue" | "orders" | "totalUnits";

const METRICS: Array<{ key: SalesMapMetric; label: string }> = [
  { key: "revenue", label: "Faturamento" },
  { key: "orders", label: "Pedidos" },
  { key: "totalUnits", label: "Unidades" },
];

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

function marketplaceLabel(marketplace: string): string {
  return MARKETPLACE_LABELS[marketplace] ?? marketplace.replaceAll("_", " ");
}

function formatUnidentifiedOrders(data: SalesByStateResult): string {
  const marketplaces = data.unidentifiedOrders.map(({ marketplace, orders }) =>
    `${marketplaceLabel(marketplace)} (${orders.toLocaleString("pt-BR")} ${orders === 1 ? "pedido" : "pedidos"})`,
  );

  return `Localização não informada no período: ${marketplaces.join(", ")}. O mapa considera somente vendas com UF identificada.`;
}

function UnidentifiedOrdersNotice({ data }: { data: SalesByStateResult }) {
  if (data.unidentifiedOrders.length === 0) return null;

  return (
    <div
      className="flex items-start gap-2.5 border-b border-border pb-4 text-sm leading-5 text-muted-foreground"
      role="status"
    >
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <p>{formatUnidentifiedOrders(data)}</p>
    </div>
  );
}

function metricValue(state: SalesByStateEntry, metric: SalesMapMetric): number {
  return state[metric];
}

function formatMetric(value: number, metric: SalesMapMetric): string {
  if (metric === "revenue") {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    });
  }
  return value.toLocaleString("pt-BR");
}

function opacityFor(value: number, maxValue: number): number {
  if (value <= 0 || maxValue <= 0) return 0.08;
  return 0.22 + 0.78 * Math.sqrt(value / maxValue);
}

export function SalesByStateMap({ data }: { data: SalesByStateResult | null }) {
  const [metric, setMetric] = useState<SalesMapMetric>("revenue");
  const [selectedStateCode, setSelectedStateCode] = useState<string | null>(
    null,
  );

  const stateByCode = useMemo(
    () =>
      new Map(
        (data?.states ?? []).map((state) => [
          state.stateCode.toUpperCase(),
          state,
        ]),
      ),
    [data],
  );
  const rankedStates = useMemo(
    () =>
      [...(data?.states ?? [])].sort(
        (left, right) =>
          metricValue(right, metric) - metricValue(left, metric),
      ),
    [data, metric],
  );
  const maxValue = rankedStates[0]
    ? metricValue(rankedStates[0], metric)
    : 0;
  const selectedState = selectedStateCode
    ? stateByCode.get(selectedStateCode)
    : rankedStates[0];

  if (!data || data.states.length === 0) {
    return (
      <ChartFrame
        title="Vendas por estado"
        description="Distribuição das vendas com UF de destino identificada."
        contentClassName="space-y-4"
      >
        {data ? <UnidentifiedOrdersNotice data={data} /> : null}
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
          <MapPin className="size-8 text-muted-foreground/45" aria-hidden />
          <div className="max-w-md">
            <p className="text-sm font-medium text-foreground">
              Ainda não há vendas com UF identificada
            </p>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">
              Novas vendas aparecerão aqui quando o marketplace informar o
              estado de destino.
            </p>
          </div>
        </div>
      </ChartFrame>
    );
  }

  return (
    <ChartFrame
      title="Vendas por estado"
      description="Distribuição das vendas com UF de destino identificada no período."
      action={
        <div
          className="grid grid-cols-3 rounded-lg border border-border bg-surface-interactive p-1"
          aria-label="Métrica do mapa"
        >
          {METRICS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={metric === item.key}
              onClick={() => setMetric(item.key)}
              className="min-h-9 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-primary"
            >
              {item.label}
            </button>
          ))}
        </div>
      }
      contentClassName="space-y-5"
    >
      <UnidentifiedOrdersNotice data={data} />
      <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(17rem,0.75fr)]">
        <div>
          <svg
            viewBox={brazilMap.viewBox}
            className="mx-auto block h-auto w-full max-w-[34rem]"
            role="img"
            aria-label={`Mapa do Brasil por ${METRICS.find((item) => item.key === metric)?.label.toLowerCase()}`}
          >
            {brazilMap.locations.map((location) => {
              const stateCode = location.id.toUpperCase();
              const state = stateByCode.get(stateCode);
              const value = state ? metricValue(state, metric) : 0;
              const selected = selectedState?.stateCode === stateCode;
              return (
                <path
                  key={location.id}
                  d={location.path}
                  tabIndex={state ? 0 : -1}
                  aria-label={`${location.name}: ${formatMetric(value, metric)}`}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => state && setSelectedStateCode(stateCode)}
                  onFocus={() => state && setSelectedStateCode(stateCode)}
                  onKeyDown={(event) => {
                    if (state && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      setSelectedStateCode(stateCode);
                    }
                  }}
                  fill={state ? "var(--color-chart-primary)" : "var(--color-muted)"}
                  fillOpacity={state ? opacityFor(value, maxValue) : 0.5}
                  stroke="var(--color-card)"
                  strokeWidth={selected ? 2.5 : 1.25}
                  className="outline-none transition-[fill-opacity,stroke-width] duration-150 focus-visible:stroke-ring"
                >
                  <title>{`${location.name}: ${formatMetric(value, metric)}`}</title>
                </path>
              );
            })}
          </svg>

          <div className="mt-3 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <span>Menor</span>
            {[0.22, 0.44, 0.7, 1].map((opacity) => (
              <span
                key={opacity}
                className="size-3 rounded-sm bg-chart-primary"
                style={{ opacity }}
                aria-hidden
              />
            ))}
            <span>Maior</span>
          </div>
        </div>

        <div className="border-t border-border pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          {selectedState ? (
            <div className="border-b border-border pb-4">
              <p className="text-sm text-muted-foreground">
                Estado selecionado
              </p>
              <div className="mt-1 flex items-baseline justify-between gap-3">
                <p className="text-xl font-semibold text-foreground">
                  {selectedState.stateCode}
                </p>
                <p className="text-lg font-semibold tabular-nums text-foreground">
                  {formatMetric(metricValue(selectedState, metric), metric)}
                </p>
              </div>
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                {selectedState.orders.toLocaleString("pt-BR")} pedidos,{" "}
                {selectedState.totalUnits.toLocaleString("pt-BR")} unidades
              </p>
            </div>
          ) : null}

          <ol className="divide-y divide-border/70" aria-label="Estados com mais vendas">
            {rankedStates.slice(0, 5).map((state, index) => (
              <li key={state.stateCode}>
                <button
                  type="button"
                  onClick={() => setSelectedStateCode(state.stateCode)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-4 text-xs tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      {state.stateCode}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {formatMetric(metricValue(state, metric), metric)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Limites estaduais do mapa por{" "}
        <a
          href="https://github.com/VictorCazanave/svg-maps/tree/master/packages/brazil"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          SVG Maps
        </a>
        , licença CC BY 4.0.
      </p>
    </ChartFrame>
  );
}
