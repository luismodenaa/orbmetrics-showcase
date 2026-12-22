"use client";

import Link from "next/link";
import { Loader2, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Estado transitório: medição de pedidos ainda não pronta. Não é cota excedida e não pede upgrade. */
export function OrderQuotaPreparing({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="flex min-h-[55vh] items-center justify-center px-4">
      <div role="status" className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center">
        <div className="mx-auto flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Loader2 className="size-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-foreground">Preparando a medição dos seus pedidos</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Estamos concluindo a medição de pedidos do seu plano. Seus pedidos continuam sendo coletados e o
          acesso volta assim que ela estiver pronta.
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Button type="button" size="lg" className="min-h-11" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            Verificar novamente
          </Button>
          <Link
            href="/dashboard/subscription"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11")}
          >
            Ver assinatura
          </Link>
        </div>
      </div>
    </section>
  );
}
