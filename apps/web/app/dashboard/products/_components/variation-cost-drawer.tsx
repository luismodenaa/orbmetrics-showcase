"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  ProductItem,
  ProductSkuEditor,
  ProductVariationEditor,
} from "@/lib/types/products";

const COST_FORMATTER = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCost(value: number | null): string {
  return value == null ? "" : COST_FORMATTER.format(value);
}

function parseCost(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function variationName(variation: ProductVariationEditor): string {
  return (
    variation.attributeCombinations
      .map((attribute) => attribute.valueName || attribute.name)
      .filter(Boolean)
      .join(" / ") || `Variação ${variation.externalVariationId}`
  );
}

function VariationDrawerLoading() {
  return (
    <div className="space-y-5" aria-label="Carregando custos das variações">
      <Skeleton className="h-20 w-full rounded-xl" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center justify-between gap-4 border-b border-border/70 py-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-11 w-36 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function VariationCostDrawer({
  item,
  open,
  canWrite,
  onOpenChange,
  onItemUpdated,
}: {
  item: ProductItem | null;
  open: boolean;
  canWrite: boolean;
  onOpenChange: (open: boolean) => void;
  onItemUpdated: (updated: ProductItem) => void;
}) {
  const [editor, setEditor] = useState<ProductSkuEditor | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    let cancelled = false;
    setLoading(true);
    setEditor(null);
    setDrafts({});
    setError(null);
    setSaved(false);

    void fetch(`/api/items/${item.id}/sku-editor`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Não foi possível carregar as variações.");
        return (await response.json()) as ProductSkuEditor;
      })
      .then((data) => {
        if (cancelled) return;
        setEditor(data);
        setDrafts(
          Object.fromEntries(
            data.variations.map((variation) => [
              variation.externalVariationId,
              formatCost(variation.cost),
            ]),
          ),
        );
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Não foi possível carregar as variações.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item, open]);

  const invalidVariationId = useMemo(() => {
    if (!editor) return null;
    return (
      editor.variations.find((variation) => {
        const value = drafts[variation.externalVariationId] ?? "";
        return value.trim() !== "" && parseCost(value) === null;
      })?.externalVariationId ?? null
    );
  }, [drafts, editor]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item || !editor || !canWrite || invalidVariationId) return;

    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const variations = editor.variations.map((variation) => ({
        externalVariationId: variation.externalVariationId,
        cost: parseCost(drafts[variation.externalVariationId] ?? ""),
      }));
      const response = await fetch(`/api/items/${item.id}/variation-costs`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variations }),
      });
      if (!response.ok) throw new Error("Não foi possível salvar os custos.");

      const updated = (await response.json()) as ProductItem;
      onItemUpdated(updated);
      setEditor((current) =>
        current
          ? {
              ...current,
              variations: current.variations.map((variation) => ({
                ...variation,
                cost: parseCost(drafts[variation.externalVariationId] ?? ""),
              })),
            }
          : current,
      );
      setSaved(true);
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Não foi possível salvar os custos.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      {item ? (
        <DrawerContent
          title="Custos por variação"
          description={item.title}
          className="max-w-2xl"
        >
          {loading ? <VariationDrawerLoading /> : null}

          {!loading && error && !editor ? (
            <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive" role="alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          {!loading && editor ? (
            <form onSubmit={handleSubmit} className="flex min-h-full flex-col">
              <p className="text-sm leading-5 text-muted-foreground">
                Cadastre o custo unitário de cada variação. Campos vazios deixam o CMV das vendas correspondentes incompleto.
              </p>

              <div className="mt-5">
                <h3 className="text-sm font-semibold text-foreground">
                  {editor.variations.length} {editor.variations.length === 1 ? "variação" : "variações"}
                </h3>
                <div className="mt-2 divide-y divide-border/70 border-y border-border/70">
                  {editor.variations.map((variation) => {
                    const name = variationName(variation);
                    const fieldId = `variation-cost-${variation.externalVariationId}`;
                    const invalid = invalidVariationId === variation.externalVariationId;
                    return (
                      <div
                        key={variation.externalVariationId}
                        className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">{name}</p>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {variation.sku ? `SKU ${variation.sku}` : `ID ${variation.externalVariationId}`}
                            {variation.price != null
                              ? ` · Preço R$ ${formatCost(variation.price)}`
                              : ""}
                          </p>
                        </div>
                        <div>
                          <Label htmlFor={fieldId} className="sr-only">
                            Custo unitário de {name}
                          </Label>
                          <div className="flex items-center gap-2">
                            <span className="text-sm text-muted-foreground">R$</span>
                            <Input
                              id={fieldId}
                              inputMode="decimal"
                              value={drafts[variation.externalVariationId] ?? ""}
                              placeholder="Não cadastrado"
                              disabled={!canWrite || saving}
                              aria-invalid={invalid || undefined}
                              onChange={(event) => {
                                setSaved(false);
                                setDrafts((current) => ({
                                  ...current,
                                  [variation.externalVariationId]: event.target.value,
                                }));
                              }}
                              className="h-11 text-right tabular-nums"
                            />
                          </div>
                          {invalid ? (
                            <p className="mt-1.5 text-xs text-destructive" role="alert">
                              Informe um valor válido.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {error ? <p className="mt-4 text-sm text-destructive" role="alert">{error}</p> : null}
              {saved ? <p className="mt-4 text-sm text-success" role="status">Custos salvos.</p> : null}

              <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={saving}>
                  Fechar
                </Button>
                {canWrite ? (
                  <Button type="submit" className="h-11" disabled={saving || Boolean(invalidVariationId)}>
                    {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                    Salvar custos
                  </Button>
                ) : null}
              </div>
            </form>
          ) : null}
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}
