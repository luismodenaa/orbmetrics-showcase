import type { MetricTooltipProps } from "@/components/ui/metric-tooltip";
import type { DashboardTopItem } from "@/lib/types/dashboard";
import { METRIC_TOOLTIPS } from "@/lib/metric-tooltips";
import { ProductCell } from "@/app/dashboard/_components/cells/product-cell";
import { MarginCell } from "@/app/dashboard/_components/cells/margin-cell";

export interface TableColumn<T> {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  /** Largura mínima em px — garante que a coluna não quebre */
  minWidth?: number;
  tooltip?: MetricTooltipProps;
  render: (row: T) => React.ReactNode;
}

function formatBRL(v: number | undefined | null) {
  return (v ?? 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export const TOP_ITEMS_COLUMNS: TableColumn<DashboardTopItem>[] = [
  {
    key: "product",
    label: "Produto",
    align: "left",
    minWidth: 240,
    render: (row) => <ProductCell item={row} />,
  },
  {
    key: "revenue",
    label: "Faturamento",
    align: "right",
    minWidth: 140,
    tooltip: METRIC_TOOLTIPS.itemRevenue,
    render: (row) => (
      <span className="tabular-nums">{formatBRL(row.revenue)}</span>
    ),
  },
  {
    key: "margin",
    label: "Margem",
    align: "right",
    minWidth: 140,
    tooltip: METRIC_TOOLTIPS.itemMargin,
    render: (row) => <MarginCell margin={row.profitMargin} />,
  },
  {
    key: "profit",
    label: "Lucro Total",
    align: "right",
    minWidth: 140,
    render: (row) => (
      <span className="tabular-nums font-semibold text-emerald-600">
        {formatBRL(row.profit)}
      </span>
    ),
  },
  // Futuras colunas — descomentar quando os dados estiverem disponíveis:
  // {
  //   key:      'visits',
  //   label:    'Visitas',
  //   align:    'right',
  //   minWidth: 100,
  //   tooltip:  METRIC_TOOLTIPS.itemVisits,
  //   render:   (row) => row.visits.toLocaleString('pt-BR'),
  // },
  // {
  //   key:      'conversion',
  //   label:    'Conversão',
  //   align:    'right',
  //   minWidth: 110,
  //   render:   (row) => `${row.conversionRate.toFixed(1)}%`,
  // },
  // {
  //   key:      'adSpend',
  //   label:    'Ads',
  //   align:    'right',
  //   minWidth: 120,
  //   tooltip:  METRIC_TOOLTIPS.itemAdSpend,
  //   render:   (row) => formatBRL(row.adSpend),
  // },
  // {
  //   key:      'roas',
  //   label:    'ROAS',
  //   align:    'right',
  //   minWidth: 90,
  //   tooltip:  METRIC_TOOLTIPS.itemRoas,
  //   render:   (row) => row.roas.toFixed(1) + 'x',
  // },
];
