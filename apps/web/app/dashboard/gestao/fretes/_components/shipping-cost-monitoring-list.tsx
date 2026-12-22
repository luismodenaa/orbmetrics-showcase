"use client";

import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  Eye,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProductThumbnail } from "../../../_components/product-thumbnail";
import { cn } from "@/lib/utils";
import type {
  ShippingCostChangeEvent,
  ShippingCostSystemStatus,
} from "@/lib/types/shipping-cost-monitoring";
import {
  formatDateTime,
  formatMoneyFromCents,
  SYSTEM_STATUS_LABELS,
} from "../_lib/shipping-cost-monitoring-format";

interface ShippingCostMonitoringListProps {
  items: ShippingCostChangeEvent[];
  loading: boolean;
  onOpen: (event: ShippingCostChangeEvent) => void;
}

const SYSTEM_STATUS_CLASSES: Record<ShippingCostSystemStatus, string> = {
  SUSPECTED: "border-warning/30 bg-warning/10 text-warning",
  CONFIRMED: "border-success/30 bg-success/10 text-success",
  DISMISSED: "border-border bg-muted text-muted-foreground",
};

function Detection({ event }: { event: ShippingCostChangeEvent }) {
  return (
    <div className="space-y-1.5">
      <Badge
        variant="outline"
        className={SYSTEM_STATUS_CLASSES[event.systemStatus]}
      >
        {SYSTEM_STATUS_LABELS[event.systemStatus]}
      </Badge>
      <p className="text-xs text-muted-foreground">
        {event.systemStatus === "SUSPECTED"
          ? "Aguarda outro envio"
          : `${event.evidenceCount.toLocaleString("pt-BR")} evidências`}
      </p>
    </div>
  );
}

function FreightValue({ event }: { event: ShippingCostChangeEvent }) {
  const increase = event.differenceCents > 0;
  const decrease = event.differenceCents < 0;
  const Icon = increase ? ArrowUpRight : decrease ? ArrowDownRight : ArrowRight;
  return (
    <div className="space-y-1.5 tabular-nums">
      <p className="flex flex-wrap items-center justify-end gap-1.5">
        <span className="text-xs text-muted-foreground">
          {formatMoneyFromCents(event.previousCostCents)}
        </span>
        <ArrowRight
          className="size-4 text-muted-foreground"
          aria-label="para"
        />
        <span className="font-semibold text-foreground">
          {formatMoneyFromCents(event.currentCostCents)}
        </span>
      </p>
      <p
        className={cn(
          "flex flex-wrap items-center justify-end gap-1 text-xs font-medium",
          increase
            ? "text-destructive"
            : decrease
              ? "text-success"
              : "text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        <span className="sr-only">
          {increase
            ? "Aumento de "
            : decrease
              ? "Redução de "
              : "Sem variação "}
        </span>
        {increase ? "+" : ""}
        {formatMoneyFromCents(event.differenceCents)}
        {typeof event.differencePercent === "number"
          ? ` (${event.differencePercent.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)`
          : ""}
      </p>
    </div>
  );
}

function ProductIdentity({ event }: { event: ShippingCostChangeEvent }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ProductThumbnail
        src={event.itemThumbnail}
        alt=""
        size={44}
        className="size-11 shrink-0 rounded-lg border border-border"
      />
      <div className="min-w-0">
        <p
          className="truncate text-sm font-medium text-foreground"
          title={event.itemTitle}
        >
          {event.itemTitle}
        </p>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {event.itemSku ? `SKU ${event.itemSku} · ` : ""}
          {event.externalItemId}
          {event.variationKey ? ` · ${event.variationKey}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Detectada em {formatDateTime(event.detectedAt)}
        </p>
      </div>
    </div>
  );
}

function ReviewAction({
  event,
  onOpen,
}: {
  event: ShippingCostChangeEvent;
  onOpen: (event: ShippingCostChangeEvent) => void;
}) {
  const pending = event.reviewStatus === "PENDING";
  return (
    <div className="flex items-center justify-between gap-2 @4xl:flex-col @4xl:items-end">
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        {event.reviewStatus === "VERIFIED" ? (
          <Check className="size-4" aria-hidden="true" />
        ) : null}
        {pending
          ? "A revisar"
          : event.reviewStatus === "VERIFIED"
            ? "Verificada"
            : "Ignorada"}
      </span>
      <Button
        type="button"
        variant={pending ? "outline" : "ghost"}
        className="min-h-11 px-3"
        onClick={() => onOpen(event)}
        aria-label={`${pending ? "Analisar" : "Ver análise de"} ${event.itemTitle}`}
      >
        <Eye className="size-4" aria-hidden="true" />
        {pending ? "Analisar" : "Ver análise"}
      </Button>
    </div>
  );
}

export function ShippingCostMonitoringList({
  items,
  loading,
  onOpen,
}: ShippingCostMonitoringListProps) {
  if (loading) return <ShippingCostMonitoringListSkeleton />;
  return (
    <div className="@container">
      <div className="hidden @4xl:block">
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">
            Alterações de frete, detecção automática e revisão do vendedor
          </caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="w-[36%] px-3 py-3 font-medium">
                Anúncio
              </th>
              <th scope="col" className="w-[19%] px-3 py-3 font-medium">
                Detecção OrbMetrics
              </th>
              <th scope="col" className="px-3 py-3 text-right font-medium">
                Custo de frete
              </th>
              <th
                scope="col"
                className="hidden w-[15%] px-3 py-3 text-right font-medium @6xl:table-cell"
              >
                Impacto mensal estimado
              </th>
              <th scope="col" className="w-36 px-3 py-3 text-right font-medium">
                Sua revisão
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((event) => (
              <tr
                key={event.id}
                className="border-b border-border transition-colors last:border-0 hover:bg-muted/30"
              >
                <td className="px-3 py-4">
                  <ProductIdentity event={event} />
                </td>
                <td className="px-3 py-4">
                  <Detection event={event} />
                </td>
                <td className="px-3 py-4">
                  <FreightValue event={event} />
                </td>
                <td className="hidden px-3 py-4 text-right font-medium tabular-nums @6xl:table-cell">
                  {formatMoneyFromCents(event.estimatedMonthlyImpactCents)}
                </td>
                <td className="px-3 py-4">
                  <ReviewAction event={event} onOpen={onOpen} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul
        className="divide-y divide-border @4xl:hidden"
        aria-label="Alterações de frete"
      >
        {items.map((event) => (
          <li key={event.id} className="space-y-4 py-4 first:pt-0 last:pb-0">
            <ProductIdentity event={event} />
            <div className="flex items-start justify-between gap-3 text-sm">
              <Detection event={event} />
              <FreightValue event={event} />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">
                Impacto mensal estimado
              </span>
              <span className="font-medium tabular-nums text-foreground">
                {formatMoneyFromCents(event.estimatedMonthlyImpactCents)}
              </span>
            </div>
            <ReviewAction event={event} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ShippingCostMonitoringListSkeleton() {
  return (
    <div
      className="divide-y divide-border"
      role="status"
      aria-label="Carregando alterações de frete"
    >
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 py-4">
          <Skeleton className="size-11 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="hidden h-7 w-24 md:block" />
        </div>
      ))}
    </div>
  );
}
