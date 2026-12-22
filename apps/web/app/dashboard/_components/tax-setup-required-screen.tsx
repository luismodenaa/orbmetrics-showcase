import Link from "next/link";
import { Percent, ArrowRight } from "lucide-react";
import type { SyncStatusRow } from "@/lib/types/dashboard";
import { Button } from "@/components/ui/button";

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

export function TaxSetupRequiredScreen({
  accounts,
}: {
  accounts: SyncStatusRow[];
}) {
  const firstAccount = accounts[0];
  const setupHref =
    accounts.length === 1
      ? `/dashboard/marketplaces?setupTax=${firstAccount.id}`
      : "/dashboard/marketplaces";

  return (
    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
          <Percent className="h-7 w-7 text-primary" />
        </div>
        <h2 className="text-xl font-bold text-foreground">
          Configure o imposto da conta antes da importação
        </h2>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          A importação inicial começa depois da configuração fiscal. Isso ajuda
          o OrbMetrics a calcular lucro líquido corretamente desde o início.
        </p>

        <div className="mt-6 w-full rounded-xl border border-border/60 bg-muted/20 p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Contas aguardando configuração
          </p>
          <div className="mt-3 space-y-2">
            {accounts.map((account) => (
              <div
                key={account.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {account.sellerName ?? account.externalId}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {MARKETPLACE_LABELS[account.marketplace] ?? account.marketplace}
                  </p>
                </div>
                <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Imposto pendente
                </span>
              </div>
            ))}
          </div>
        </div>

        <Link href={setupHref}>
          <Button className="mt-6 gap-2">
            Configurar agora
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>

        <p className="mt-3 text-xs text-muted-foreground">
          Você poderá alterar essa configuração depois. Novas alterações valem
          apenas para pedidos com data posterior à mudança.
        </p>
      </div>
    </div>
  );
}
