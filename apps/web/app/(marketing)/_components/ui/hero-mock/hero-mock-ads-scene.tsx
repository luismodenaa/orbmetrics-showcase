"use client";

import { useRef } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { HERO_ADS, formatHeroBRL, formatHeroBRLShort } from "../../../_lib/hero-demo-data";
import { HeroMockKpi } from "./hero-mock-kpi";
import { useContainerReady } from "./use-container-ready";

export function HeroMockAdsScene() {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartReady = useContainerReady(chartRef);
  const donutTotal = HERO_ADS.salesBreakdown.reduce((s, d) => s + d.value, 0);

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="grid shrink-0 grid-cols-3 gap-2">
        <HeroMockKpi
          label="ROAS"
          value={`${HERO_ADS.roas.toFixed(1)}×`}
          tone="indigo"
          compact
        />
        <HeroMockKpi
          label="ACOS"
          value={`${HERO_ADS.acos.toFixed(1)}%`}
          tone="violet"
          compact
        />
        <HeroMockKpi
          label="Invest."
          value={formatHeroBRL(HERO_ADS.spend)}
          tone="cyan"
          compact
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-2.5">
          <div ref={chartRef} className="relative h-[140px] w-full min-w-0">
            {chartReady ? (
              <ResponsiveContainer width="100%" height={140} minWidth={0}>
                <PieChart>
                  <Pie
                    data={HERO_ADS.salesBreakdown}
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={62}
                    dataKey="value"
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {HERO_ADS.salesBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            ) : null}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="max-w-[84px] text-center leading-tight">
                <p className="text-[10px] text-muted-foreground">Vendas</p>
                <p className="text-xs font-bold tabular-nums text-foreground">
                  {formatHeroBRLShort(donutTotal)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-col gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Campanhas
            </p>
            {HERO_ADS.campaigns.map((campaign) => (
              <div
                key={campaign.name}
                className="rounded-md border border-border/50 bg-muted/20 px-2 py-1.5"
              >
                <p className="truncate text-[10px] font-medium text-foreground">
                  {campaign.name}
                </p>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] text-muted-foreground">
                  <span>Gasto {formatHeroBRL(campaign.spend)}</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {campaign.roas.toFixed(1)}× ROAS
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
          {HERO_ADS.salesBreakdown.map((item) => (
            <span
              key={item.name}
              className="inline-flex items-center gap-1 text-[8px] text-muted-foreground"
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.name.replace("Orgânico ", "Org. ")}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
