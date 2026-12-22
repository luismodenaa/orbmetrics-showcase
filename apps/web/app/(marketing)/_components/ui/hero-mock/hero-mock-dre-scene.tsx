import { cn } from "@/lib/utils";
import { HERO_DRE, formatHeroBRL } from "../../../_lib/hero-demo-data";
import { HeroMockKpi } from "./hero-mock-kpi";

export function HeroMockDreScene() {
  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="grid shrink-0 grid-cols-2 gap-2">
        <HeroMockKpi
          label="Faturamento Bruto"
          value={formatHeroBRL(HERO_DRE.grossRevenue)}
          tone="blue"
          compact
        />
        <HeroMockKpi
          label="Margem de Contribuição"
          value={formatHeroBRL(HERO_DRE.contributionMargin)}
          subValue={`${HERO_DRE.contributionMarginPct.toFixed(1)}%`}
          tone="emerald"
          compact
        />
        <HeroMockKpi
          label="Despesas Operacionais"
          value={formatHeroBRL(HERO_DRE.operationalExpenses)}
          tone="violet"
          compact
        />
        <HeroMockKpi
          label="Lucro Líquido"
          value={formatHeroBRL(HERO_DRE.netProfit)}
          tone="emerald"
          compact
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border/60">
        <p className="shrink-0 border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold text-foreground">
          DRE Detalhado
        </p>
        <div className="min-h-0 flex-1 overflow-hidden">
          <table className="w-full text-[10px]">
            <thead>
              <tr className="border-b border-border/50 text-left text-[9px] uppercase text-muted-foreground">
                <th className="px-2 py-1.5 font-medium">Descrição</th>
                <th className="px-2 py-1.5 text-right font-medium">Total</th>
                <th className="px-2 py-1.5 text-right font-medium">%</th>
              </tr>
            </thead>
            <tbody>
              {HERO_DRE.lines.map((line) => (
                <tr
                  key={line.label}
                  className={cn(
                    "border-b border-border/40 last:border-0",
                    line.kind === "total" && "bg-muted/40 font-semibold",
                    line.kind === "section" && "bg-muted/20 font-medium",
                  )}
                >
                  <td className="px-2 py-1.5 text-foreground">{line.label}</td>
                  <td
                    className={cn(
                      "px-2 py-1.5 text-right tabular-nums",
                      line.amount < 0 && "text-destructive",
                      line.amount > 0 &&
                        line.kind !== "line" &&
                        "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {formatHeroBRL(line.amount)}
                  </td>
                  <td className="px-2 py-1.5 text-right text-muted-foreground tabular-nums">
                    {line.percentOfRevenue.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
