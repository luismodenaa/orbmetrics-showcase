import { ITEM_TAG_CONFIG } from "@/app/dashboard/vendas/analise/_components/item-tag-badge";
import { formatCurrency } from "@/lib/date.utils";
import { cn } from "@/lib/utils";

// Exemplos no mesmo período fechado, com todos os custos. O kit cresceu 40%
// em faturamento ante o período anterior, compatível com a classificação.
const PRODUCTS = [
  { name: "Kit de potes", orders: 40, units: 50, revenue: 6000, profit: 1200, margin: 20, tag: "campiao" as const },
  { name: "Caixa organizadora", orders: 50, units: 60, revenue: 7500, profit: -300, margin: -4, tag: "vendendo_prejuizo" as const },
];

export function SalesAnalysisPreview() {
  return (
    <figure className="rounded-xl border border-border bg-card p-5 sm:p-7" aria-label="Demonstração de Análise de Vendas">
      <figcaption className="border-b border-border pb-4">
        <p className="text-sm font-semibold text-foreground">Análise de Vendas</p>
        <p className="mt-1 text-xs text-muted-foreground">Exemplo ilustrativo · todos os custos incluídos</p>
      </figcaption>
      <div className="mt-4 flex justify-between gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span>Produto / faturamento</span>
        <span>Lucro / margem</span>
      </div>
      <ul aria-label="Resultado por produto" className="divide-y divide-border">
        {PRODUCTS.map((product) => (
          <li key={product.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 text-sm">
            <p className="font-medium text-foreground">{product.name}</p>
            <p className={cn("max-w-36 text-right text-xs", product.profit < 0 ? "text-destructive" : "text-success")}>
              {ITEM_TAG_CONFIG[product.tag].label}
            </p>
            <p className="tabular-nums text-foreground">
              <span className="sr-only">Faturamento do produto: </span>{formatCurrency(product.revenue)}
            </p>
            <p className={cn("text-right font-semibold tabular-nums", product.profit < 0 ? "text-destructive" : "text-success")}>
              {formatCurrency(product.profit)}
              <span className="sr-only"> de resultado após custos</span>
            </p>
            <p className="text-xs tabular-nums text-muted-foreground">{product.orders} pedidos · {product.units} unidades</p>
            <p className="text-right text-xs tabular-nums text-muted-foreground">{product.margin}% de margem</p>
          </li>
        ))}
      </ul>
      <p className="border-t border-border pt-4 text-sm leading-5 text-muted-foreground">
        Na caixa organizadora, Ads consumiu <span className="font-medium text-foreground">27% do faturamento.</span>
      </p>
    </figure>
  );
}
