"use client";

import { useRef } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { HERO_CHANNELS, formatHeroBRL, formatHeroBRLShort } from "../../../_lib/hero-demo-data";
import { useContainerReady } from "./use-container-ready";

export function HeroMockChannelScene() {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartReady = useContainerReady(chartRef);
  const total = HERO_CHANNELS.reduce((s, c) => s + c.revenue, 0);

  return (
    <div className="flex h-full flex-col gap-2.5">
      <p className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Vendas por Canal
      </p>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] items-center gap-3">
        <div ref={chartRef} className="relative mx-auto h-[130px] w-full min-w-0 max-w-[150px]">
          {chartReady ? (
          <ResponsiveContainer width="100%" height={130} minWidth={0}>
            <PieChart>
              <Pie
                data={HERO_CHANNELS}
                cx="50%"
                cy="50%"
                innerRadius={44}
                outerRadius={62}
                dataKey="revenue"
                paddingAngle={2}
                strokeWidth={0}
              >
                {HERO_CHANNELS.map((channel) => (
                  <Cell key={channel.name} fill={channel.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          ) : null}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="max-w-[84px] text-center leading-tight">
              <p className="text-[10px] text-muted-foreground">Total</p>
              <p className="text-xs font-bold tabular-nums text-foreground">
                {formatHeroBRLShort(total)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2.5">
          {HERO_CHANNELS.map((channel) => (
            <div key={channel.name} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: channel.color }}
                  />
                  <span className="truncate font-medium text-foreground">
                    {channel.name}
                  </span>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  {formatHeroBRL(channel.revenue)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${channel.share}%`,
                    backgroundColor: channel.color,
                  }}
                />
              </div>
              <p className="text-[9px] text-muted-foreground">
                {channel.share}% do faturamento
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
