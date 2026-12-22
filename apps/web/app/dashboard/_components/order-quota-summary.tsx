"use client";

import Link from "next/link";
import { Gauge, Loader2, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  orderQuotaState,
  type BillingOrderQuotaView,
  type SubscriptionAccessView,
} from "@/lib/billing-access";

const DEFAULT_TIMEZONE = "America/Sao_Paulo";

export function formatQuotaDate(value: string, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
  }).format(new Date(value));
}

function formatTrialEnd(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

const numberFormat = new Intl.NumberFormat("pt-BR");

/**
 * Pedidos do mês do plano. Medição desconhecida nunca vira zero: enquanto a medição não está pronta mostramos o
 * limite e um aviso transitório, sem números de uso.
 */
export function OrderQuotaSummary({
  subscription,
  timeZone = DEFAULT_TIMEZONE,
  onRetry,
  retrying = false,
}: {
  subscription: SubscriptionAccessView;
  timeZone?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const quota = subscription.orderQuota;
  const state = orderQuotaState(subscription);
  if (!quota || quota.limit === null || state === "unlimited") return null;

  const resets = formatQuotaDate(quota.resetsAt, timeZone);
  const exceeded = state === "exceeded";
  // Medição desconhecida nunca vira zero: na degustação ela pode estar indisponível com o acesso liberado.
  const measuring = state === "preparing" || quota.used === null;
  const trialEnd = quota.trialEndsAt ? formatTrialEnd(quota.trialEndsAt, timeZone) : null;

  return (
    <Card>
      <CardContent className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg",
              exceeded ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
            )}
          >
            {measuring ? (
              <Loader2 className="size-5" aria-hidden="true" />
            ) : (
              <Gauge className="size-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-foreground">Pedidos do mês</h2>
            {measuring ? (
              <p role="status" className="mt-1 text-sm text-muted-foreground">
                Estamos preparando a medição de pedidos do seu plano (limite de{" "}
                {numberFormat.format(quota.limit)} por mês). Seus pedidos continuam sendo coletados
                {state === "preparing" ? " e o acesso volta assim que a medição estiver pronta." : "."}
              </p>
            ) : (
              <QuotaFigures quota={quota} exceeded={exceeded} resets={resets} />
            )}
            {trialEnd ? (
              <p className="mt-3 text-sm font-medium text-foreground">
                +15 dias de degustação: sem bloqueio por limite até {trialEnd}.
              </p>
            ) : null}
          </div>
        </div>

        {state === "preparing" && onRetry ? (
          <Button type="button" variant="outline" className="min-h-11" onClick={onRetry} disabled={retrying}>
            <RefreshCw aria-hidden="true" />
            Verificar novamente
          </Button>
        ) : null}

        {exceeded ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link href="#planos" className={cn(buttonVariants({ size: "lg" }), "min-h-11")}>
              Ver planos
            </Link>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function QuotaFigures({
  quota,
  exceeded,
  resets,
}: {
  quota: BillingOrderQuotaView;
  exceeded: boolean;
  resets: string;
}) {
  const limit = quota.limit ?? 0;
  const used = quota.used ?? 0;
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <>
      <p className="mt-1 text-sm text-foreground">
        <span className="text-2xl font-semibold tabular-nums">{numberFormat.format(used)}</span>
        <span className="tabular-nums text-muted-foreground"> de {numberFormat.format(limit)} pedidos</span>
      </p>
      <div
        role="progressbar"
        aria-label="Pedidos usados no mês"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn("h-full rounded-full", exceeded ? "bg-destructive" : "bg-primary")}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        {exceeded
          ? `Você atingiu o limite do plano. O acesso ao produto volta em ${resets} ou ao mudar de plano; seus pedidos continuam sendo coletados.`
          : `A contagem reinicia em ${resets}. Pedidos cancelados não contam.`}
      </p>
    </>
  );
}
