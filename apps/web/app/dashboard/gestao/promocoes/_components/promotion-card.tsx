"use client";

import Link from "next/link";
import {
  BadgePercent,
  Calendar,
  Copy,
  ChevronRight,
  Clock,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PromotionTypeBadge } from "./promotion-type-badge";
import {
  canDuplicatePromotion,
  canParticipatePromotion,
  getPromotionMissingPeriodLabel,
} from "../_lib/promotion-business-rules";
import type { Promotion } from "@/lib/types/promotions";
import { cn } from "@/lib/utils";

function formatDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
}

function formatDateFull(iso?: string | null) {
  if (!iso) return "Período não informado";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getProgress(start?: string | null, finish?: string | null): number {
  if (!start || !finish) return 0;
  const now = Date.now();
  const s = new Date(start).getTime();
  const f = new Date(finish).getTime();
  if (now <= s) return 0;
  if (now >= f) return 100;
  return Math.round(((now - s) / (f - s)) * 100);
}

function getDaysRemaining(finish?: string | null): number | null {
  if (!finish) return null;
  const diff = new Date(finish).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

function getDaysUntilDeadline(deadline: string): number {
  const diff = new Date(deadline).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

interface PromotionCardProps {
  promotion: Promotion;
  accountId: string;
  canWrite: boolean;
  onDuplicate?: (promotion: Promotion) => void;
  onParticipate?: (promotion: Promotion) => void;
}

export function PromotionCard({
  promotion,
  accountId,
  canWrite,
  onDuplicate,
  onParticipate,
}: PromotionCardProps) {
  const {
    id,
    type,
    status,
    start_date,
    finish_date,
    deadline_date,
    name,
    benefits,
  } = promotion;

  const isActive = status === "started";
  const isPending = status === "pending";
  const isCandidate = status === "candidate";
  const isFinished = status === "finished";
  const hasDateRange = Boolean(start_date && finish_date);
  const missingPeriodLabel = getPromotionMissingPeriodLabel(promotion);

  const progress = getProgress(start_date, finish_date);
  const daysRemaining = getDaysRemaining(finish_date);
  const deadlineDays =
    deadline_date ? getDaysUntilDeadline(deadline_date) : null;

  const statusDot = isActive
    ? "bg-emerald-500"
    : isPending
      ? "bg-amber-400 animate-pulse"
      : isCandidate
        ? "bg-blue-400 animate-pulse"
        : "bg-muted-foreground/30";

  const statusLabel = isActive
    ? "Em andamento"
    : isPending
      ? "Aguardando início"
      : isCandidate
        ? "Convite pendente"
        : "Encerrada";

  const progressColor = isFinished
    ? "bg-muted-foreground/30"
    : progress > 80
      ? "bg-amber-500"
      : "bg-primary";

  const canDuplicate = canWrite && canDuplicatePromotion(promotion);
  const canParticipate = canWrite && canParticipatePromotion(promotion);

  return (
    <Card className="flex flex-col">
      <CardContent className="p-4 flex flex-col gap-3 flex-1">
        {/* Top row: badge + status */}
        <div className="flex items-center justify-between gap-2">
          <PromotionTypeBadge type={type} promotionId={id} />
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={cn("w-1.5 h-1.5 rounded-full", statusDot)} />
            <span className="text-[10px] text-muted-foreground">
              {statusLabel}
            </span>
          </div>
        </div>

        {/* Name */}
        <p className="text-sm font-semibold text-foreground line-clamp-2 leading-snug min-h-[2.5rem]">
          {name}
        </p>

        {/* Deadline urgency (candidate only) */}
        {isCandidate && deadline_date && deadlineDays !== null && (
          <div
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs",
              deadlineDays <= 1
                ? "bg-destructive/10 text-destructive"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
            )}
          >
            <AlertCircle className="w-3 h-3 shrink-0" />
            {deadlineDays === 0
              ? "Prazo: hoje!"
              : `Prazo: ${deadlineDays}d restante${deadlineDays !== 1 ? "s" : ""}`}
          </div>
        )}

        {/* Date range */}
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span>
            {hasDateRange
              ? `${formatDateFull(start_date)} → ${formatDateFull(finish_date)}`
              : missingPeriodLabel}
          </span>
        </div>

        {/* Temporal progress bar */}
        {!isCandidate && hasDateRange && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>{formatDate(start_date)}</span>
              {isActive && daysRemaining !== null && (
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {daysRemaining}d restante{daysRemaining !== 1 ? "s" : ""}
                </span>
              )}
              <span>{formatDate(finish_date)}</span>
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  progressColor,
                )}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Benefits */}
        {benefits && (
          <div className="flex items-center gap-2 flex-wrap text-xs">
            {benefits.seller_percent != null && (
              <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5 font-medium">
                Sua parte: {benefits.seller_percent}%
              </span>
            )}
            {benefits.meli_percent != null && (
              <span className="bg-muted text-muted-foreground rounded px-1.5 py-0.5">
                Marketplace: {benefits.meli_percent}%
              </span>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 mt-auto pt-2 border-t border-border/60">
          <Link
            href={`/dashboard/gestao/promocoes/${id}?accountId=${accountId}`}
            className="flex-1"
          >
            <Button
              variant="outline"
              size="sm"
              className="w-full h-8 text-xs gap-1.5"
            >
              Ver itens
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </Link>

          {canParticipate && onParticipate ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => onParticipate(promotion)}
            >
              <BadgePercent className="w-3.5 h-3.5" />
              Participar
            </Button>
          ) : canDuplicate && onDuplicate ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => onDuplicate(promotion)}
            >
              <Copy className="w-3.5 h-3.5" />
              Duplicar
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
