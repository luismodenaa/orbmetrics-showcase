"use client";

import { useCallback, useState } from "react";
import { AlertCircle, Check, ChevronRight, ExternalLink, Loader2, Package } from "lucide-react";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { Button } from "@/components/ui/button";
import { VariationCostDrawer } from "./variation-cost-drawer";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableNumericCellClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { cn } from "@/lib/utils";
import type { ProductItem } from "@/lib/types/products";

interface IProductsTableProps {
  items: ProductItem[];
  onItemUpdated: (updated: ProductItem) => void;
  canWrite: boolean;
}

type SaveState = "idle" | "saving" | "saved" | "error";
type FieldStates = Record<string, SaveState>;

const DECIMAL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

function formatCostInput(value: number | null): string {
  return value == null ? "" : DECIMAL_FORMATTER.format(value);
}

function formatCurrencyDigits(digits: string): string {
  return digits ? DECIMAL_FORMATTER.format(Number(digits) / 100) : "";
}

function parseCurrencyInput(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed.replace(/\./g, "").replace(",", "."));
  return Number.isNaN(parsed) ? null : parsed;
}

function formatPrice(item: ProductItem): string {
  return item.price.toLocaleString("pt-BR", {
    style: "currency",
    currency: item.currencyId || "BRL",
  });
}

function readOnlySku(item: ProductItem): string {
  if (item.hasVariations) {
    return item.variationSkusPreview?.length
      ? item.variationSkusPreview.join(", ")
      : `${item.variationCount ?? 0} variações sem SKU informado`;
  }
  return item.sku || "Não informado";
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium",
        status === "active"
          ? "bg-success/10 text-success"
          : status === "paused"
            ? "bg-warning/10 text-warning"
            : "bg-muted text-muted-foreground",
      )}
    >
      {status === "active" ? "Ativo" : status === "paused" ? "Pausado" : status}
    </span>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-5 items-center gap-1.5 text-xs",
        state === "saved" && "text-success",
        state === "error" && "text-destructive",
        (state === "idle" || state === "saving") && "text-muted-foreground",
      )}
      role="status"
      aria-live="polite"
    >
      {state === "saving" ? (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Salvando
        </>
      ) : null}
      {state === "saved" ? (
        <>
          <Check className="size-3.5" aria-hidden="true" /> Salvo
        </>
      ) : null}
      {state === "error" ? (
        <>
          <AlertCircle className="size-3.5" aria-hidden="true" /> Tente novamente
        </>
      ) : null}
    </span>
  );
}

interface ICostInputProps {
  item: ProductItem;
  value: string;
  canWrite: boolean;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

function CostInput({
  item,
  value,
  canWrite,
  onChange,
  onCommit,
  onCancel,
}: ICostInputProps) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-xs text-muted-foreground">R$</span>
      <input
        aria-label={`Custo de ${item.title}`}
        type="text"
        inputMode="decimal"
        value={value}
        placeholder="Não cadastrado"
        readOnly={!canWrite}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            onCancel();
            event.currentTarget.blur();
          }
        }}
        className={cn(
          "h-9 min-w-0 flex-1 rounded-lg border bg-background px-2.5 text-sm tabular-nums outline-none transition-colors",
          item.cost == null ? "border-warning/40" : "border-border",
          canWrite
            ? "hover:border-foreground/30 focus:border-primary focus:ring-2 focus:ring-primary/15"
            : "cursor-default text-muted-foreground",
        )}
      />
    </div>
  );
}

export function ProductsTable({ items, onItemUpdated, canWrite }: IProductsTableProps) {
  const [fieldStates, setFieldStates] = useState<FieldStates>({});
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [selectedVariationItemId, setSelectedVariationItemId] = useState<string | null>(null);

  const setFieldState = useCallback((itemId: string, state: SaveState) => {
    setFieldStates((current) => ({ ...current, [itemId]: state }));
    if (state === "saved" || state === "error") {
      window.setTimeout(() => {
        setFieldStates((current) => {
          if (current[itemId] !== state) return current;
          const next = { ...current };
          delete next[itemId];
          return next;
        });
      }, 2500);
    }
  }, []);

  function handleCostChange(itemId: string, rawValue: string) {
    const digits = rawValue.replace(/\D/g, "");
    setCostDrafts((current) => ({
      ...current,
      [itemId]: formatCurrencyDigits(digits),
    }));
  }

  async function handleCostCommit(item: ProductItem, rawValue: string) {
    if (!canWrite) return;
    const parsed = parseCurrencyInput(rawValue);
    if (rawValue.trim() !== "" && parsed === null) {
      setFieldState(item.id, "error");
      return;
    }
    if (parsed === item.cost) return;

    setFieldState(item.id, "saving");
    try {
      const response = await fetch(`/api/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cost: parsed }),
      });
      if (!response.ok) throw new Error("Falha ao salvar custo");

      const updated: ProductItem = await response.json();
      onItemUpdated(updated);
      setCostDrafts((current) => ({
        ...current,
        [item.id]: formatCostInput(updated.cost),
      }));
      setFieldState(item.id, "saved");
    } catch {
      setCostDrafts((current) => ({
        ...current,
        [item.id]: formatCostInput(item.cost),
      }));
      setFieldState(item.id, "error");
    }
  }

  function resetCostDraft(item: ProductItem) {
    setCostDrafts((current) => ({
      ...current,
      [item.id]: formatCostInput(item.cost),
    }));
  }

  const selectedVariationItem =
    items.find((item) => item.id === selectedVariationItemId) ?? null;

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted-foreground">
        <div className="flex size-12 items-center justify-center rounded-xl bg-muted/60">
          <Package className="size-6 opacity-50" />
        </div>
        <div>
          <p className="text-sm font-medium text-foreground">Nenhum produto encontrado</p>
          <p className="mt-1 text-xs">Ajuste os filtros para ampliar o catálogo.</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={cn("hidden xl:block", dashboardTableSurfaceClassName)}>
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-44 2xl:w-48" />
            <col className="w-28" />
            <col className="w-24" />
            <col className="w-64" />
          </colgroup>
          <thead>
            <tr className={dashboardTableHeaderRowClassName}>
              <th className="px-4 py-3 text-left font-medium">Produto</th>
              <th className="px-4 py-3 text-left font-medium">SKU</th>
              <th className="px-4 py-3 text-right font-medium">Preço</th>
              <th className="px-4 py-3 text-right font-medium">Vendidos</th>
              <th className="px-4 py-3 text-left font-medium">Custo</th>
            </tr>
          </thead>
          <tbody className={dashboardTableBodyClassName}>
            {items.map((item) => {
              const costValue = costDrafts[item.id] ?? formatCostInput(item.cost);
              return (
                <tr key={item.id} className={dashboardTableRowClassName}>
                  <td className="overflow-hidden px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProductThumbnail src={item.thumbnail} alt={item.title} size={40} className="size-10 rounded-lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <p className="truncate font-medium text-foreground" title={item.title}>{item.title}</p>
                          {item.permalink ? (
                            <a href={item.permalink} target="_blank" rel="noopener noreferrer" aria-label="Abrir produto no marketplace" className="shrink-0 text-muted-foreground hover:text-foreground">
                              <ExternalLink className="size-3.5" />
                            </a>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="text-xs text-muted-foreground">{MARKETPLACE_LABELS[item.marketplace] ?? item.marketplace}</span>
                          <span className="text-muted-foreground/40">·</span>
                          <StatusBadge status={item.status} />
                          {!item.hasVariations && item.cost == null ? <span className="text-[10px] font-medium text-warning">sem custo</span> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="max-w-48 px-4 py-3">
                    <span className="block truncate font-mono text-xs text-muted-foreground" title={readOnlySku(item)}>{readOnlySku(item)}</span>
                  </td>
                  <td className={cn("px-4 py-3 text-muted-foreground", dashboardTableNumericCellClassName)}>{formatPrice(item)}</td>
                  <td className={cn("px-4 py-3 text-muted-foreground", dashboardTableNumericCellClassName)}>{item.soldQty.toLocaleString("pt-BR")}</td>
                  <td className="px-4 py-3">
                    {item.hasVariations ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-9 w-full justify-between px-2"
                        onClick={() => setSelectedVariationItemId(item.id)}
                      >
                        <span>{item.variationCount ?? 0} variações</span>
                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                      </Button>
                    ) : (
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <CostInput item={item} value={costValue} canWrite={canWrite} onChange={(value) => handleCostChange(item.id, value)} onCommit={(value) => handleCostCommit(item, value)} onCancel={() => resetCostDraft(item)} />
                        </div>
                        <div className="w-[4.75rem] shrink-0">
                          <SaveIndicator state={fieldStates[item.id] ?? "idle"} />
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 xl:hidden">
        {items.map((item) => {
          const costValue = costDrafts[item.id] ?? formatCostInput(item.cost);
          return (
            <article key={item.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex min-w-0 items-start gap-3">
                <ProductThumbnail src={item.thumbnail} alt={item.title} size={44} className="size-11 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <p className="line-clamp-2 flex-1 text-sm font-semibold text-foreground">{item.title}</p>
                    {item.permalink ? (
                      <a href={item.permalink} target="_blank" rel="noopener noreferrer" aria-label="Abrir produto no marketplace" className="shrink-0 text-muted-foreground"><ExternalLink className="size-3.5" /></a>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">{MARKETPLACE_LABELS[item.marketplace] ?? item.marketplace}</span>
                    <StatusBadge status={item.status} />
                  </div>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                  <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Preço</dt>
                  <dd className="mt-1 text-sm font-semibold tabular-nums text-foreground">{formatPrice(item)}</dd>
                </div>
                <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                  <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Vendidos</dt>
                  <dd className="mt-1 text-sm font-semibold tabular-nums text-foreground">{item.soldQty.toLocaleString("pt-BR")}</dd>
                </div>
              </dl>

              <div className="mt-3 rounded-lg border border-border/60 bg-muted/20 p-3">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">SKU · somente leitura</p>
                <p className="mt-1 truncate font-mono text-xs text-foreground" title={readOnlySku(item)}>{readOnlySku(item)}</p>
              </div>

              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-foreground">Custo</p>
                  {!item.hasVariations ? <SaveIndicator state={fieldStates[item.id] ?? "idle"} /> : null}
                </div>
                {item.hasVariations ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full justify-between px-3"
                    onClick={() => setSelectedVariationItemId(item.id)}
                  >
                    <span className="truncate">{item.variationCount ?? 0} variações</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Button>
                ) : (
                  <CostInput item={item} value={costValue} canWrite={canWrite} onChange={(value) => handleCostChange(item.id, value)} onCommit={(value) => handleCostCommit(item, value)} onCancel={() => resetCostDraft(item)} />
                )}
              </div>
            </article>
          );
        })}
      </div>

      <VariationCostDrawer
        item={selectedVariationItem}
        open={Boolean(selectedVariationItem)}
        canWrite={canWrite}
        onOpenChange={(open) => {
          if (!open) setSelectedVariationItemId(null);
        }}
        onItemUpdated={onItemUpdated}
      />
    </>
  );
}
