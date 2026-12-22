import { MetricStrip } from "../../_components/metric-strip";
import type { OrderListStats } from "@/lib/types/orders";

const BRL = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function OrdersStats({ stats }: { stats: OrderListStats }) {
  return (
    <MetricStrip
      items={[
        {
          label: "Confirmados",
          value: stats.confirmedOrders.toLocaleString("pt-BR"),
        },
        {
          label: "Cancelados",
          value: stats.cancelledOrders.toLocaleString("pt-BR"),
          state: stats.cancelledOrders > 0 ? "danger" : "default",
        },
        {
          label: "Devolvidos",
          value: (stats.returnedOrders ?? stats.refundedOrders).toLocaleString("pt-BR"),
          state:
            (stats.returnedOrders ?? stats.refundedOrders) > 0
              ? "attention"
              : "default",
        },
        {
          label: "Faturamento bruto",
          value: BRL(stats.grossRevenue),
        },
        {
          label: "Contribuição",
          value: BRL(stats.contributionProfit),
          supporting: `${stats.contributionMarginPercent.toLocaleString("pt-BR", {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          })}% de margem`,
          state: stats.contributionProfit < 0 ? "danger" : "positive",
        },
      ]}
    />
  );
}
