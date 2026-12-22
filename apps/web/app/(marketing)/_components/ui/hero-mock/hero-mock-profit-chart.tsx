"use client";

import { useRef } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import type { HeroProfitPoint } from "../../../_lib/hero-demo-data";
import { formatHeroBRLShort } from "../../../_lib/hero-demo-data";
import { useContainerReady } from "./use-container-ready";

type HeroMockProfitChartProps = {
  data: HeroProfitPoint[];
  title?: string;
  className?: string;
};

export function HeroMockProfitChart({
  data,
  title = "Lucro por Dia",
  className,
}: HeroMockProfitChartProps) {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartReady = useContainerReady(chartRef);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <p className="mb-1.5 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <div ref={chartRef} className="min-h-[100px] w-full min-w-0 flex-1">
        {chartReady ? (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 2, right: 4, left: -18, bottom: 0 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--color-border)"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 8, fill: "var(--color-muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              tickFormatter={formatHeroBRLShort}
              tick={{ fontSize: 8, fill: "var(--color-muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <Bar dataKey="profit" radius={[2, 2, 0, 0]} maxBarSize={14}>
              {data.map((entry, i) => (
                <Cell
                  key={i}
                  fill={entry.profit >= 0 ? "#22c55e" : "#ef4444"}
                  fillOpacity={0.9}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        ) : null}
      </div>
    </div>
  );
}
