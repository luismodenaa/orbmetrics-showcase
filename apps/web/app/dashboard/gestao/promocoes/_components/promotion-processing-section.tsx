"use client";

import { useEffect, useState } from "react";
import { formatDistanceToNow, isValid } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgePercent,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  Loader2,
  Plus,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type {
  PromotionMutationOperation,
  PromotionMutationStatus,
  PromotionMutationSummary,
} from "@/lib/types/promotions";
import { cn } from "@/lib/utils";

interface PromotionProcessingSectionProps {
  active: PromotionMutationSummary[];
  recent: PromotionMutationSummary[];
  loading: boolean;
  refreshError: boolean;
  highlightedRequestId?: string | null;
  onOpen: (requestId: string) => void;
}

const OPERATION_LABELS: Record<PromotionMutationOperation, string> = {
  CREATE: "Criação",
  DUPLICATE: "Duplicação",
  PARTICIPATE: "Participação",
};

const STATUS_LABELS: Record<PromotionMutationStatus, string> = {
  QUEUED: "Aguardando processamento",
  CREATING_CAMPAIGN: "Criando campanha no marketplace",
  APPLYING_ITEMS: "Adicionando itens à campanha",
  SYNCING: "Conferindo a campanha criada",
  COMPLETED: "Concluída",
  PARTIAL: "Concluída com pendências",
  FAILED: "Não concluída",
};

function operationIcon(operation: PromotionMutationOperation) {
  if (operation === "CREATE") return Plus;
  if (operation === "DUPLICATE") return Copy;
  return BadgePercent;
}

function statusIcon(status: PromotionMutationStatus) {
  if (status === "QUEUED") return Clock3;
  if (status === "COMPLETED") return CheckCircle2;
  if (status === "PARTIAL") return AlertTriangle;
  if (status === "FAILED") return XCircle;
  return Loader2;
}

function statusTone(status: PromotionMutationStatus) {
  if (status === "COMPLETED") {
    return {
      icon: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      text: "text-emerald-700 dark:text-emerald-300",
      bar: "bg-emerald-500",
    };
  }
  if (status === "PARTIAL") {
    return {
      icon: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      text: "text-amber-700 dark:text-amber-300",
      bar: "bg-amber-500",
    };
  }
  if (status === "FAILED") {
    return {
      icon: "bg-destructive/10 text-destructive",
      text: "text-destructive",
      bar: "bg-destructive",
    };
  }
  if (status === "QUEUED") {
    return {
      icon: "bg-muted text-muted-foreground",
      text: "text-muted-foreground",
      bar: "bg-muted-foreground/40",
    };
  }
  return {
    icon: "bg-primary/10 text-primary",
    text: "text-primary",
    bar: "bg-primary",
  };
}

function timeAgo(value: string) {
  const parsed = new Date(value);
  return isValid(parsed)
    ? formatDistanceToNow(parsed, { addSuffix: true, locale: ptBR })
    : "agora";
}

export function PromotionProcessingSection({
  active,
  recent,
  loading,
  refreshError,
  highlightedRequestId,
  onOpen,
}: PromotionProcessingSectionProps) {
  const [recentOpen, setRecentOpen] = useState(false);
  const hasContent = active.length > 0 || recent.length > 0;

  useEffect(() => {
    if (
      highlightedRequestId &&
      recent.some((mutation) => mutation.requestId === highlightedRequestId)
    ) {
      setRecentOpen(true);
    }
  }, [highlightedRequestId, recent]);

  if (!hasContent && !loading) return null;

  return (
    <section aria-labelledby="promotion-processing-title" className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <h2
              id="promotion-processing-title"
              className="text-sm font-semibold text-foreground"
            >
              Processamentos de campanhas
            </h2>
            {active.length > 0 && (
              <Badge variant="outline" className="border-primary/20 bg-primary/5 text-primary">
                {active.length} {active.length === 1 ? "ativo" : "ativos"}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Acompanhe criações, duplicações e participações enviadas ao marketplace.
          </p>
        </div>
        {refreshError && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300" role="status">
            Atualização temporariamente pausada. Tentaremos novamente.
          </p>
        )}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        {loading && !hasContent ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="h-20 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : (
          <>
            <div className="divide-y divide-border/70" aria-live="polite">
              {active.map((mutation) => (
                <MutationRow
                  key={mutation.requestId}
                  mutation={mutation}
                  highlighted={mutation.requestId === highlightedRequestId}
                  onOpen={onOpen}
                />
              ))}
            </div>

            {recent.length > 0 && (
              <div className={cn(active.length > 0 && "border-t border-border/70")}>
                <button
                  type="button"
                  onClick={() => setRecentOpen((current) => !current)}
                  aria-expanded={recentOpen}
                  className="flex w-full items-center justify-between gap-3 bg-muted/20 px-4 py-2.5 text-left transition-colors hover:bg-muted/40"
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    Finalizados recentemente · {recent.length}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-muted-foreground transition-transform",
                      recentOpen && "rotate-180",
                    )}
                  />
                </button>
                {recentOpen && (
                  <div className="divide-y divide-border/70 border-t border-border/70">
                    {recent.map((mutation) => (
                      <MutationRow
                        key={mutation.requestId}
                        mutation={mutation}
                        highlighted={mutation.requestId === highlightedRequestId}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>
    </section>
  );
}

function MutationRow({
  mutation,
  highlighted,
  onOpen,
}: {
  mutation: PromotionMutationSummary;
  highlighted: boolean;
  onOpen: (requestId: string) => void;
}) {
  const OperationIcon = operationIcon(mutation.operation);
  const StatusIcon = statusIcon(mutation.status);
  const tone = statusTone(mutation.status);
  const isRunning = ["CREATING_CAMPAIGN", "APPLYING_ITEMS", "SYNCING"].includes(
    mutation.status,
  );
  const hasDeterminateProgress =
    mutation.progress.total > 0 &&
    ["APPLYING_ITEMS", "SYNCING", "COMPLETED", "PARTIAL"].includes(
      mutation.status,
    );
  const progressPercent = hasDeterminateProgress
    ? Math.min(
        100,
        Math.round(
          (mutation.progress.processed / mutation.progress.total) * 100,
        ),
      )
    : 0;

  return (
    <button
      type="button"
      onClick={() => onOpen(mutation.requestId)}
      className={cn(
        "group flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        highlighted && "bg-primary/5 ring-1 ring-inset ring-primary/20",
      )}
      aria-label={`Ver processamento de ${mutation.campaignName}`}
    >
      <div
        className={cn(
          "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          tone.icon,
        )}
      >
        <StatusIcon className={cn("h-4 w-4", isRunning && "animate-spin")} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {mutation.campaignName}
          </p>
          <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px]">
            <OperationIcon className="h-2.5 w-2.5" />
            {OPERATION_LABELS[mutation.operation]}
          </Badge>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={cn("font-medium", tone.text)}>
            {STATUS_LABELS[mutation.status]}
          </span>
          <span className="text-border" aria-hidden="true">·</span>
          <span className="truncate text-muted-foreground">
            {mutation.account.label}
          </span>
          {!mutation.requestedByCurrentUser && (
            <>
              <span className="text-border" aria-hidden="true">·</span>
              <span className="text-muted-foreground">solicitado pela equipe</span>
            </>
          )}
          <span className="text-border" aria-hidden="true">·</span>
          <span className="text-muted-foreground">
            {timeAgo(mutation.finishedAt ?? mutation.createdAt)}
          </span>
        </div>

        {mutation.progress.total > 0 && mutation.status !== "QUEUED" && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            {mutation.progress.succeeded} adicionados
            {mutation.progress.failed > 0 && (
              <span className="text-amber-700 dark:text-amber-300">
                {` · ${mutation.progress.failed} com falha`}
              </span>
            )}
            {mutation.progress.pending > 0 &&
              ` · ${mutation.progress.pending} aguardando`}
            {mutation.progress.notProcessed > 0 &&
              ` · ${mutation.progress.notProcessed} não processados`}
          </p>
        )}

        {mutation.failure && (
          <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-destructive">
            {mutation.failure.message}
          </p>
        )}

        {hasDeterminateProgress && (
          <div className="mt-2 flex items-center gap-2">
            <div
              className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={`Progresso de ${mutation.campaignName}`}
              aria-valuemin={0}
              aria-valuemax={mutation.progress.total}
              aria-valuenow={mutation.progress.processed}
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500",
                  tone.bar,
                )}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
              {mutation.progress.processed}/{mutation.progress.total}
            </span>
          </div>
        )}
      </div>

      <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </button>
  );
}
