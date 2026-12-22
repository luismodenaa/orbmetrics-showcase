"use client";

import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AdsCampaignRow, CampaignHealth } from "@/lib/types/ads";

// ─── Config ───────────────────────────────────────────────────────────────────

const HEALTH_COLORS: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "#10b981",
  good: "#0ea5e9",
  warning: "#f59e0b",
  critical: "#ef4444",
};

const HEALTH_LABELS: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
};

const INVESTMENT_COLORS = [
  "#6366f1", "#8b5cf6", "#a78bfa", "#7c3aed",
  "#4f46e5", "#818cf8", "#a5b4fc", "#c4b5fd",
];

// ─── Formatters ───────────────────────────────────────────────────────────────

function formatBRL(v: number): string {
  return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatBRLShort(v: number): string {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(1)}k`;
  return `R$ ${v.toFixed(0)}`;
}

function shortenName(name: string): string {
  const safe = typeof name === "string" && name.trim() ? name : "Campanha";
  return safe.length > 18 ? `${safe.slice(0, 18)}…` : safe;
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface AdsCampaignsChartsProps {
  campaigns: AdsCampaignRow[];
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AdsCampaignsCharts({ campaigns }: AdsCampaignsChartsProps) {
  // Investment donut — top 8 by spend
  const topCampaigns = [...campaigns]
    .sort((a, b) => b.adSpend - a.adSpend)
    .slice(0, 8);

  const investmentData = topCampaigns
    .filter((c) => c.adSpend > 0)
    .map((c) => ({
      name: shortenName(c.campaignName),
      value: c.adSpend,
    }));

  const totalInvestment = topCampaigns.reduce((s, c) => s + c.adSpend, 0);

  // Health distribution
  const healthCount: Record<string, number> = { excellent: 0, good: 0, warning: 0, critical: 0 };
  for (const c of campaigns) {
    if (c.health) healthCount[c.health]++;
  }
  const healthData = (["critical", "warning", "good", "excellent"] as NonNullable<CampaignHealth>[])
    .filter((h) => healthCount[h] > 0)
    .map((h) => ({
      name: HEALTH_LABELS[h],
      value: healthCount[h],
      color: HEALTH_COLORS[h],
    }));

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* ── Investment donut ── */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            Distribuição do Investimento
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {investmentData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
              Sem dados de investimento
            </div>
          ) : (
            <>
              <div className="relative" style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={investmentData}
                      cx="50%"
                      cy="50%"
                      innerRadius={72}
                      outerRadius={100}
                      dataKey="value"
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {investmentData.map((_, i) => (
                        <Cell key={i} fill={INVESTMENT_COLORS[i % INVESTMENT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      formatter={(v: any) => [formatBRL(Number(v)), "Investimento"]}
                      contentStyle={{
                        background: "var(--color-card)",
                        border: "1px solid var(--color-border)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                {/* Center label overlay — evita problemas com SVG do Recharts */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="text-center">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Total
                    </p>
                    <p className="text-sm font-bold text-foreground">
                      {formatBRLShort(totalInvestment)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Custom legend — grid below chart */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-1 px-2">
                {investmentData.map((entry, i) => {
                  const pct = totalInvestment > 0 ? (entry.value / totalInvestment) * 100 : 0;
                  return (
                    <div key={i} className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ background: INVESTMENT_COLORS[i % INVESTMENT_COLORS.length] }}
                      />
                      <span className="text-[11px] text-muted-foreground truncate flex-1">
                        {entry.name}
                      </span>
                      <span className="text-[11px] font-medium text-foreground shrink-0">
                        {pct.toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Health distribution ── */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            Saúde das Campanhas
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {healthData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
              Sem dados de saúde
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={healthData}
                  layout="vertical"
                  margin={{ top: 8, right: 32, left: 0, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke="var(--color-border)"
                  />
                  <XAxis
                    type="number"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                    allowDecimals={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                    width={72}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "var(--color-card)",
                      border: "1px solid var(--color-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    formatter={(v: any) => [
                      `${Number(v)} campanha${Number(v) !== 1 ? "s" : ""}`,
                      "Quantidade",
                    ]}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={24}>
                    {healthData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>

              {/* Summary counts */}
              <div className="flex items-center justify-center gap-6 mt-1">
                {healthData.map((entry) => (
                  <div key={entry.name} className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: entry.color }} />
                    <span className="text-[11px] text-muted-foreground">{entry.name}</span>
                    <span className="text-[11px] font-semibold text-foreground">{entry.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
