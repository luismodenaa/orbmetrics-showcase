"use client";

import { useId, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type MaybeNumber = number | null | undefined;

interface ProfitCompositionPopoverProps {
  trigger: ReactNode;
  triggerLabel: string;
  triggerTone: "action" | "cost";
  fees: MaybeNumber;
  shippingCosts: MaybeNumber;
  productCost: MaybeNumber;
  taxes: MaybeNumber;
  contributionProfit: MaybeNumber;
  adSpend: MaybeNumber;
  netProfitAfterAds: MaybeNumber;
  hasPartialProductCost: boolean;
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function Amount({ value, cost = false }: { value: MaybeNumber; cost?: boolean }) {
  const available = typeof value === "number" && Number.isFinite(value);

  if (!available) {
    return (
      <span className="font-normal text-muted-foreground">Não disponível</span>
    );
  }

  return (
    <span>
      {cost ? (
        <>
          <span aria-hidden="true">− </span>
          <span className="sr-only">menos </span>
        </>
      ) : null}
      {formatBRL(cost ? Math.abs(value) : value)}
    </span>
  );
}

function CompositionRow({
  label,
  value,
  cost = false,
  emphasized = false,
  costLabel = false,
  costValue = false,
  result = false,
}: {
  label: string;
  value: MaybeNumber;
  cost?: boolean;
  emphasized?: boolean;
  costLabel?: boolean;
  costValue?: boolean;
  result?: boolean;
}) {
  const resultTone =
    typeof value !== "number" || !Number.isFinite(value)
      ? "text-muted-foreground"
      : value > 0
        ? "text-success"
        : value < 0
          ? "text-destructive"
          : "text-foreground";

  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4",
        emphasized && "font-semibold",
      )}
    >
      <dt
        className={cn(
          "min-w-0",
          !emphasized && !costLabel && "text-muted-foreground",
          costLabel && "text-chart-attention/80",
          result && resultTone,
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "shrink-0 text-right tabular-nums",
          costValue && "text-chart-attention",
          result && resultTone,
        )}
      >
        <Amount value={value} cost={cost} />
      </dd>
    </div>
  );
}

export function ProfitCompositionPopover({
  trigger,
  triggerLabel,
  triggerTone,
  fees,
  shippingCosts,
  productCost,
  taxes,
  contributionProfit,
  adSpend,
  netProfitAfterAds,
  hasPartialProductCost,
}: ProfitCompositionPopoverProps) {
  const titleId = useId();

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={triggerLabel}
        className={cn(
          "relative inline-flex items-center gap-0.5 text-xs font-medium transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          triggerTone === "action" && "text-primary/85 hover:text-primary",
          triggerTone === "cost" &&
            "text-chart-attention/90 hover:text-chart-attention",
        )}
      >
        {trigger}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="end"
          sideOffset={10}
          collisionPadding={16}
          className="z-60"
        >
          <Popover.Popup
            aria-labelledby={titleId}
            className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 text-sm text-foreground shadow-xl outline-none sm:p-5"
          >
            <h3 id={titleId} className="font-semibold">
              Composição do resultado
            </h3>

            <dl className="mt-4 space-y-2.5">
              <CompositionRow
                label="Taxas do marketplace"
                value={fees}
                cost
                costLabel
              />
              <CompositionRow
                label="Frete e logística"
                value={shippingCosts}
                cost
                costLabel
              />
              <CompositionRow
                label={
                  hasPartialProductCost
                    ? "Custo dos produtos (parcial)"
                    : "Custo dos produtos"
                }
                value={productCost}
                cost
                costLabel
              />
              <CompositionRow label="Impostos" value={taxes} cost costLabel />
            </dl>

            <dl className="mt-4 space-y-2.5 border-t border-border pt-4">
              <CompositionRow
                label="Margem de contribuição"
                value={contributionProfit}
                emphasized
                result
              />
              <CompositionRow
                label="Ads / Publicidade"
                value={adSpend}
                cost
                costLabel
                costValue
              />
              <CompositionRow
                label="Margem após Ads"
                value={netProfitAfterAds}
                emphasized
                result
              />
            </dl>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
