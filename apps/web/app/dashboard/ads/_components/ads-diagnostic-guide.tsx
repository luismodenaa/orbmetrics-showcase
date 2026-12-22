"use client";

import type { ReactNode } from "react";
import { SectionGuideShell } from "@/components/dashboard/section-guide-shell";
import { cn } from "@/lib/utils";

const GUIDE_ITEMS = [
  {
    label: "Dentro da meta",
    badgeClass:
      "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    description:
      "ACOS e ROAS dentro dos limites configurados para a campanha no período.",
  },
  {
    label: "Prontas para escalar",
    badgeClass:
      "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    description:
      "Dentro da meta, com volume consistente, lucro positivo e margem após Ads acima de 1% para ampliar orçamento com cautela.",
  },
  {
    label: "Fora da meta",
    badgeClass: "bg-destructive/10 text-destructive border-destructive/20",
    description:
      "ACOS ou ROAS fora do limite, investimento sem receita atribuída, lucro negativo ou margem após Ads igual ou abaixo de 0%.",
  },
  {
    label: "Economia potencial",
    badgeClass:
      "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
    description:
      "Estimativa de budget recuperável em campanhas ineficientes, mantendo as metas definidas.",
  },
  {
    label: "Subinvestidas",
    badgeClass:
      "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    description:
      "Alta eficiência com investimento abaixo da mediana das campanhas ativas no período.",
  },
  {
    label: "Sem meta",
    badgeClass: "bg-muted text-muted-foreground border-border",
    description:
      "Sem ACOS ou ROAS efetivo configurado. Use Configurar metas para habilitar o diagnóstico completo.",
  },
] as const;

interface AdsDiagnosticGuideShellProps {
  children: ReactNode;
}

export function AdsDiagnosticGuideShell({ children }: AdsDiagnosticGuideShellProps) {
  return (
    <SectionGuideShell
      panelId="ads-diagnostic-guide-panel"
      panel={
        <>
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
            O diagnóstico analisa as campanhas ativas no período filtrado com base
            nas metas efetivas de campanha, conta e marketplace quando disponíveis,
            usando dados consolidados até ontem (D-1).
          </p>
          <ul className="space-y-3">
            {GUIDE_ITEMS.map((item) => (
              <li key={item.label} className="flex flex-col gap-1.5 sm:flex-row sm:gap-3">
                <div className="shrink-0 sm:w-44">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium",
                      item.badgeClass,
                    )}
                  >
                    {item.label}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              </li>
            ))}
          </ul>
        </>
      }
    >
      {children}
    </SectionGuideShell>
  );
}
