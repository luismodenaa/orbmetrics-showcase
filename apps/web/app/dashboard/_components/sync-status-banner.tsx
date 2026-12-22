"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  CheckCircle2,
  ShoppingCart,
  Tag,
  Layers,
  Database,
  BarChart2,
  Truck,
  Percent,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import type { SyncStatusRow } from "@/lib/types/dashboard";

interface Props {
  initialSyncStatus: SyncStatusRow[];
}

function marketplaceLabel(mp: string): string {
  const labels: Record<string, string> = {
    MERCADO_LIVRE: "Mercado Livre",
    SHOPEE: "Shopee",
    AMAZON: "Amazon",
    MAGALU: "Magalu",
  };
  return labels[mp] ?? mp;
}

const POLL_INTERVAL_MS = 8000;

const PHASES = [
  { key: "orders", label: "Pedidos", icon: ShoppingCart },
  { key: "items_search", label: "Anúncios", icon: Tag },
  { key: "items_multiget", label: "Detalhes", icon: Layers },
  { key: "snapshots", label: "Dashboard", icon: Database },
  { key: "shipments_history", label: "Fretes", icon: Truck },
  { key: "ads_history", label: "Ads", icon: BarChart2 },
] as const;

const PHASE_MESSAGES: Record<string, string> = {
  orders: "Importando pedidos do histórico",
  items_search: "Descobrindo anúncios da conta",
  items_multiget: "Buscando detalhes dos anúncios",
  snapshots: "Montando indicadores iniciais do dashboard",
  shipments_history: "Enriquecendo histórico de fretes",
  ads_history: "Processando histórico de Ads",
};

export function SyncStatusBanner({ initialSyncStatus }: Props) {
  const router = useRouter();
  const [syncStatus, setSyncStatus] =
    useState<SyncStatusRow[]>(initialSyncStatus);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const justCompletedRef = useRef(false);

  const pendingTaxAccounts = syncStatus.filter(
    (s) => s.isActive !== false && s.requiresTaxConfiguration,
  );
  const actionRequiredAccounts = syncStatus.filter(
    (s) => s.isActive !== false && Boolean(s.actionRequiredReason),
  );

  const activeSyncing = syncStatus.find(
    (s) =>
      s.isActive !== false &&
      !s.requiresTaxConfiguration &&
      !s.actionRequiredReason &&
      (s.syncStatus === "syncing" ||
        s.syncStatus === "pending" ||
        s.onboardingState === "history_in_progress"),
  );

  useEffect(() => {
    if (!activeSyncing) return;

    async function poll() {
      try {
        const res = await fetch("/api/marketplace-accounts/sync-status");
        if (!res.ok) return;

        const fresh: SyncStatusRow[] = await res.json();
        setSyncStatus(fresh);

        const stillSyncing = fresh.find(
          (s) =>
            !s.requiresTaxConfiguration &&
            !s.actionRequiredReason &&
            (
              s.syncStatus === "syncing" ||
              s.syncStatus === "pending" ||
              s.onboardingState === "history_in_progress"
            ),
        );

        if (!stillSyncing && !justCompletedRef.current) {
          justCompletedRef.current = true;
          if (intervalRef.current) clearInterval(intervalRef.current);
          router.refresh();
        }
      } catch {
        // silencia erros de rede temporários
      }
    }

    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [activeSyncing?.marketplace, router]);

  if (
    !activeSyncing &&
    pendingTaxAccounts.length === 0 &&
    actionRequiredAccounts.length === 0
  ) {
    return null;
  }

  const isPending = activeSyncing?.syncStatus === "pending";
  const progress = activeSyncing?.syncProgress;
  const isHistoryProcessing =
    activeSyncing?.onboardingState === "history_in_progress";
  const currentPhase = activeSyncing?.onboardingPhase ?? "";
  const currentPhaseIndex = PHASES.findIndex((p) => p.key === currentPhase);

  const statusMessage = isPending
    ? "Aguardando na fila…"
    : PHASE_MESSAGES[currentPhase] ?? "Processando dados em segundo plano";

  return (
    <div className="space-y-3">
      {actionRequiredAccounts.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/10">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">
                A Shopee precisa liberar o acesso da sua loja
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Finalize o Cadastro do Vendedor e valide a liberação na página de marketplaces.
              </p>
            </div>
            <Link
              href="/dashboard/marketplaces"
              className="flex shrink-0 items-center gap-1 text-xs font-medium text-amber-600 hover:underline dark:text-amber-400"
            >
              Resolver
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      )}

      {/* Tax configuration pending notice */}
      {pendingTaxAccounts.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 w-7 h-7 rounded-full bg-amber-500/10 flex items-center justify-center shrink-0">
              <Percent className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">
                {pendingTaxAccounts.length === 1
                  ? `Configure os impostos de ${marketplaceLabel(pendingTaxAccounts[0].marketplace)}`
                  : `${pendingTaxAccounts.length} contas aguardando configuração de impostos`}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                A importação de dados só inicia após a configuração fiscal.
              </p>
            </div>
            <Link
              href="/dashboard/marketplaces"
              className="shrink-0 flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
            >
              Configurar
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}

      {/* Active sync progress banner */}
      {activeSyncing && (
      <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <p className="text-sm font-medium text-foreground">
              Sincronizando {marketplaceLabel(activeSyncing.marketplace)}
            </p>
            {!isPending && !isHistoryProcessing && (
              <span className="text-xs font-semibold text-primary tabular-nums shrink-0">
                {progress}%
              </span>
            )}
          </div>

          <p className="text-xs text-muted-foreground mb-3">{statusMessage}</p>

          {/* Phase steps */}
          {!isPending && (
            <div className="flex items-center gap-0 mb-3">
              {PHASES.map((phase, idx) => {
                const isDone = currentPhaseIndex > idx;
                const isCurrent = currentPhaseIndex === idx;
                const Icon = phase.icon;

                return (
                  <div key={phase.key} className="flex items-center">
                    {idx > 0 && (
                      <div
                        className={`h-px w-6 ${
                          isDone ? "bg-primary/40" : "bg-border"
                        }`}
                      />
                    )}
                    <div
                      className={`flex items-center gap-1 ${
                        isDone
                          ? "text-primary"
                          : isCurrent
                            ? "text-primary"
                            : "text-muted-foreground/30"
                      }`}
                      title={phase.label}
                    >
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center ${
                          isDone
                            ? "bg-primary/15"
                            : isCurrent
                              ? "bg-primary"
                              : "bg-muted"
                        }`}
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-3 h-3 text-primary" />
                        ) : isCurrent ? (
                          <Icon className="w-2.5 h-2.5 text-primary-foreground" />
                        ) : (
                          <Icon className="w-2.5 h-2.5 text-muted-foreground/40" />
                        )}
                      </div>
                      <span className="text-[10px] hidden md:block leading-none">
                        {phase.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Progress bar */}
          {!isPending && !isHistoryProcessing && (
            <div className="w-full bg-primary/10 rounded-full h-1 overflow-hidden">
              <div
                className="h-1 bg-primary rounded-full transition-all duration-700 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {isHistoryProcessing && (
            <p className="text-xs text-muted-foreground">
              Enriquecimento histórico em segundo plano — a conta já está disponível para uso.
            </p>
          )}
        </div>
      </div>
      </div>
      )}
    </div>
  );
}
