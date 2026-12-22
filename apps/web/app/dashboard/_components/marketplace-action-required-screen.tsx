import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import type { SyncStatusRow } from "@/lib/types/dashboard";
import { Button } from "@/components/ui/button";

export function MarketplaceActionRequiredScreen({
  accounts,
}: {
  accounts: SyncStatusRow[];
}) {
  return (
    <div className="rounded-2xl border border-amber-500/20 bg-card p-6 shadow-sm">
      <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10">
          <AlertTriangle className="h-7 w-7 text-amber-600 dark:text-amber-400" />
        </div>
        <h2 className="text-xl font-bold text-foreground">
          A Shopee precisa liberar o acesso da sua loja
        </h2>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Sua conta continua conectada. Finalize o Cadastro do Vendedor na
          Central do Vendedor da Shopee e depois valide a liberação na
          OrbMetrics.
        </p>

        <div className="mt-6 w-full rounded-xl border border-border/60 bg-muted/20 p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {accounts.length === 1
              ? "Conta aguardando liberação"
              : "Contas aguardando liberação"}
          </p>
          <div className="mt-3 space-y-2">
            {accounts.map((account) => (
              <div
                key={account.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {account.sellerName ?? account.externalId}
                  </p>
                  <p className="text-xs text-muted-foreground">Shopee</p>
                </div>
                <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Ação necessária
                </span>
              </div>
            ))}
          </div>
        </div>

        <Link href="/dashboard/marketplaces">
          <Button className="mt-6 gap-2">
            Resolver agora
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>

        <p className="mt-3 text-xs text-muted-foreground">
          Depois da validação, a conta volta automaticamente às rotinas normais
          de sincronização.
        </p>
      </div>
    </div>
  );
}
