"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  CheckCircle2,
  ShoppingCart,
  Tag,
  Layers,
  Database,
  BarChart2,
  Truck,
} from "lucide-react";
import type { SyncStatusRow } from "@/lib/types/dashboard";

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magazine Luiza",
};

interface Props {
  syncStatus: SyncStatusRow[];
}

const PHASES = [
  { key: "orders", label: "Importando pedidos", icon: ShoppingCart },
  { key: "items_search", label: "Descobrindo anúncios", icon: Tag },
  { key: "items_multiget", label: "Buscando detalhes", icon: Layers },
  { key: "snapshots", label: "Montando dashboard", icon: Database },
  { key: "shipments_history", label: "Histórico de fretes", icon: Truck },
  { key: "ads_history", label: "Histórico de Ads", icon: BarChart2 },
] as const;

export function InitialSyncScreen({ syncStatus }: Props) {
  const router = useRouter();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activeSyncing = syncStatus.find(
    (s) =>
      !s.requiresTaxConfiguration &&
      !s.actionRequiredReason &&
      (
        s.syncStatus === "syncing" ||
        s.syncStatus === "pending" ||
        s.onboardingState === "history_in_progress"
      ),
  );

  const progress = activeSyncing?.syncProgress ?? 0;
  const marketplaceName =
    MARKETPLACE_LABELS[activeSyncing?.marketplace ?? ""] ?? "marketplace";
  const isPending = activeSyncing?.syncStatus === "pending";
  const currentPhase = activeSyncing?.onboardingPhase ?? "";
  const currentPhaseIndex = PHASES.findIndex((p) => p.key === currentPhase);

  useEffect(() => {
    intervalRef.current = setInterval(async () => {
      try {
        const res = await fetch("/api/marketplace-accounts/sync-status");
        const fresh: SyncStatusRow[] = await res.json();
        const stillSyncing = fresh.some(
          (s) =>
            !s.requiresTaxConfiguration &&
            !s.actionRequiredReason &&
            (
              s.syncStatus === "syncing" ||
              s.syncStatus === "pending" ||
              s.onboardingState === "history_in_progress"
            ),
        );
        if (!stillSyncing) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          router.refresh();
        }
      } catch {
        // silencia erros de rede temporários
      }
    }, 8000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [router]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[55vh] px-4">
      <div className="max-w-sm w-full">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Loader2 className="w-7 h-7 text-primary animate-spin" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-1">
            Importando seu histórico
          </h2>
          <p className="text-sm text-muted-foreground">
            {marketplaceName}
            {isPending && (
              <span className="ml-1 text-muted-foreground/60">
                · aguardando na fila…
              </span>
            )}
          </p>
        </div>

        {/* Phase steps */}
        <div className="space-y-1.5 mb-7">
          {PHASES.map((phase, idx) => {
            const isDone = currentPhaseIndex > idx;
            const isCurrent = currentPhaseIndex === idx && !isPending;
            const Icon = phase.icon;

            return (
              <div
                key={phase.key}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-all ${
                  isCurrent
                    ? "bg-primary/8 border border-primary/15"
                    : "border border-transparent"
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isDone
                      ? "bg-primary/15 text-primary"
                      : isCurrent
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground/30"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Icon className="w-3 h-3" />
                  )}
                </div>

                <span
                  className={`text-sm transition-colors ${
                    isCurrent
                      ? "font-medium text-foreground"
                      : isDone
                        ? "text-muted-foreground/50 line-through"
                        : "text-muted-foreground/40"
                  }`}
                >
                  {phase.label}
                </span>

                {isCurrent && (
                  <span className="ml-auto text-[11px] text-primary font-medium animate-pulse">
                    em andamento
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Progress bar */}
        {!isPending && (
          <div>
            <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-primary h-1.5 rounded-full transition-all duration-700 ease-out"
                style={{ width: `${Math.max(progress, 3)}%` }}
              />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-xs text-muted-foreground">
                Processando…
              </span>
              <span className="text-xs font-medium text-foreground tabular-nums">
                {progress}%
              </span>
            </div>
          </div>
        )}

        <p className="text-xs text-center text-muted-foreground mt-8">
          Você pode fechar esta aba e voltar depois. Seus dados ficarão prontos
          em breve.
        </p>
      </div>
    </div>
  );
}
