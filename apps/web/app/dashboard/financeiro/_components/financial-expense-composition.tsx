import type { FinancialOverviewResponse } from "@/lib/types/financial";
import { formatBRL } from "./financial-format";

export function FinancialExpenseComposition({
  data,
}: {
  data: FinancialOverviewResponse["expenseComposition"];
}) {
  if (data.length === 0) {
    return (
      <div className="flex min-h-56 items-center justify-center rounded-lg border border-dashed border-border px-6 text-center text-sm text-muted-foreground">
        Nenhuma despesa classificada no período.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {data.slice(0, 7).map((item) => (
        <div key={item.key}>
          <div className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-muted-foreground">{item.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-foreground">{formatBRL(item.amount)}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${Math.max(2, Math.min(100, item.percent))}%` }}
              aria-hidden="true"
            />
          </div>
          <p className="mt-1 text-right text-[11px] tabular-nums text-muted-foreground">{item.percent.toFixed(1)}%</p>
        </div>
      ))}
    </div>
  );
}
