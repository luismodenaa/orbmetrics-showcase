import { MetricStrip } from "../../_components/metric-strip";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProductStats } from "@/lib/types/products";

interface Props {
  loading?: boolean;
  total?: number;
  stats?: ProductStats;
}

export function ProductsStats({ loading, total = 0, stats }: Props) {
  const safe = stats ?? { withoutSku: 0, withoutCost: 0 };
  const withCost = Math.max(0, total - safe.withoutCost);
  const completeness = total > 0 ? (withCost / total) * 100 : 0;

  if (loading) {
    return (
      <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="space-y-3 bg-card p-5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <MetricStrip
      items={[
        {
          label: "Produtos no recorte",
          value: total.toLocaleString("pt-BR"),
          supporting: "conforme escopo e filtros",
        },
        {
          label: "Com custo cadastrado",
          value: withCost.toLocaleString("pt-BR"),
          supporting: `${completeness.toFixed(1)}% de completude`,
          state: "positive",
        },
        {
          label: "Sem custo",
          value: safe.withoutCost.toLocaleString("pt-BR"),
          supporting: safe.withoutCost > 0 ? "requer atenção" : "cadastro completo",
          state: safe.withoutCost > 0 ? "attention" : "positive",
        },
      ]}
    />
  );
}
