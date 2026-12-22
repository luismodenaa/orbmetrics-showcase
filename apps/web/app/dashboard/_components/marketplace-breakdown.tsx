"use client";

import { Store } from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import type {
  MarketplaceRevenueGroup,
  MarketplaceRevenueSummary,
} from "@/lib/types/dashboard";

function formatBRL(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatBRLShort(value: number) {
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })} mi`;
  }
  if (value >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })} mil`;
  }
  return `R$ ${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

const CHANNEL_COLORS = [
  "var(--color-chart-primary)",
  "var(--color-chart-positive)",
  "var(--color-chart-attention)",
  "#4f8df7",
  "#d56fe8",
  "var(--color-muted-foreground)",
];

type ChannelSummary = MarketplaceRevenueSummary & {
  label: string;
  marketplaceLabel: string;
};

interface MarketplaceBreakdownProps {
  data: MarketplaceRevenueGroup[];
}

function getMarketplaceLabel(marketplace: string) {
  return MARKETPLACE_LABELS[marketplace] ?? marketplace.replaceAll("_", " ");
}

function getChannelLabel(account: MarketplaceRevenueSummary) {
  const label = account.sellerName?.trim() || `Conta ${account.externalId}`;
  return (
    label.replace(/^Seller\s+/i, "").trim() || `Conta ${account.externalId}`
  );
}

function collapseChannels(channels: ChannelSummary[]): ChannelSummary[] {
  if (channels.length <= 6) return channels;

  const visible = channels.slice(0, 5);
  const remaining = channels.slice(5);
  const revenue = remaining.reduce((sum, channel) => sum + channel.revenue, 0);
  const orders = remaining.reduce((sum, channel) => sum + channel.orders, 0);
  const cancelledOrders = remaining.reduce(
    (sum, channel) => sum + channel.cancelledOrders,
    0,
  );

  return [
    ...visible,
    {
      marketplaceAccountId: "other-channels",
      sellerName: "Outros canais",
      externalId: "",
      marketplace: "MULTI",
      marketplaceLabel: "Vários marketplaces",
      label: `Outros ${remaining.length} canais`,
      revenue,
      orders,
      avgTicket: orders > 0 ? revenue / orders : 0,
      cancelledOrders,
    },
  ];
}

export function MarketplaceBreakdown({ data }: MarketplaceBreakdownProps) {
  const allChannels = data
    .flatMap((group) =>
      (Array.isArray(group.accounts) ? group.accounts : []).map((account) => ({
        ...account,
        label: getChannelLabel(account),
        marketplaceLabel: getMarketplaceLabel(account.marketplace),
      })),
    )
    .sort((a, b) => b.revenue - a.revenue);

  if (allChannels.length === 0) {
    return (
      <Card className="h-full">
        <CardHeader className="border-b border-border">
          <CardTitle>Vendas por canal</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground">
            <Store className="size-8 opacity-40" />
            <p className="text-sm">Nenhum dado disponível</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const channels = collapseChannels(allChannels);
  const totalRevenue = allChannels.reduce(
    (sum, channel) => sum + channel.revenue,
    0,
  );
  const totalOrders = allChannels.reduce(
    (sum, channel) => sum + channel.orders,
    0,
  );
  const chartData = channels.filter((channel) => channel.revenue > 0);

  return (
    <Card className="h-full gap-0 py-0">
      <CardHeader className="border-b border-border py-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="inline-flex items-center gap-2">
              Vendas por canal
              <MetricTooltip {...METRIC_TOOLTIPS.marketplaceBreakdown} />
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Participação consolidada entre contas e marketplaces.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-border bg-muted/25 px-2.5 py-1 text-xs tabular-nums text-muted-foreground">
            {allChannels.length} {allChannels.length === 1 ? "canal" : "canais"}
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 py-4">
        <div className="relative mx-auto h-52 w-full max-w-xs">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                cx="50%"
                cy="50%"
                innerRadius={61}
                outerRadius={86}
                dataKey="revenue"
                nameKey="label"
                paddingAngle={2}
                strokeWidth={0}
              >
                {chartData.map((channel, index) => (
                  <Cell
                    key={channel.marketplaceAccountId}
                    fill={CHANNEL_COLORS[index % CHANNEL_COLORS.length]}
                  />
                ))}
              </Pie>
              <ChartTooltip
                formatter={(value, _name, item) => [
                  formatBRL(Number(value)),
                  item.payload.label,
                ]}
                contentStyle={{
                  background: "var(--color-card)",
                  border: "1px solid var(--color-border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                itemStyle={{ color: "var(--color-foreground)" }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Faturamento
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {formatBRLShort(totalRevenue)}
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                {totalOrders.toLocaleString("pt-BR")} pedidos
              </p>
            </div>
          </div>
        </div>

        <ol className="divide-y divide-border/70 border-t border-border/70">
          {channels.map((channel, index) => {
            const percentage =
              totalRevenue > 0 ? (channel.revenue / totalRevenue) * 100 : 0;
            const color = CHANNEL_COLORS[index % CHANNEL_COLORS.length];

            return (
              <li key={channel.marketplaceAccountId} className="py-3">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      className="mt-1.5 size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <div className="min-w-0">
                      <p
                        className="truncate text-sm font-medium text-foreground"
                        title={channel.label}
                      >
                        {channel.label}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {channel.marketplaceLabel}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-foreground">
                      {formatBRL(channel.revenue)}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      {percentage.toLocaleString("pt-BR", {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}
                      %
                    </p>
                  </div>
                </div>

                <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${percentage}%`, backgroundColor: color }}
                  />
                </div>

                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-4.5 text-[11px] text-muted-foreground">
                  <span>{channel.orders.toLocaleString("pt-BR")} pedidos</span>
                  <span>Ticket {formatBRL(channel.avgTicket)}</span>
                  {channel.cancelledOrders > 0 ? (
                    <span className="text-destructive">
                      {channel.cancelledOrders.toLocaleString("pt-BR")}{" "}
                      cancelados
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
