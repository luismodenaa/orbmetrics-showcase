"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  ExternalLink,
  Loader2,
  Package,
} from "lucide-react";
import { MarketplaceLogo } from "@/app/dashboard/_components/marketplace-logo";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { userHasScreenPermission } from "@/lib/permissions";
import { useAuthStore } from "@/store/auth.store";
import type { Order, OrderItem } from "@/lib/types/orders";

const BRL = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const DECIMAL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("pt-BR");
}

function contributionMargin(order: Order): number | null {
  return order.totalAmount === 0 ? null : (order.resultado / order.totalAmount) * 100;
}

const STATUS_MAP: Record<string, { label: string; tone: string; dot: string }> = {
  confirmed: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  paid: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  delivered: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  partially_paid: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  payment_required: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  in_process: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  payment_in_process: {
    label: "Confirmado",
    tone: "border-success/25 bg-success/10 text-success",
    dot: "bg-success",
  },
  cancelled: {
    label: "Cancelado",
    tone: "border-destructive/25 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
  },
  pending_cancel: {
    label: "Cancelado",
    tone: "border-destructive/25 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
  },
  invalid: {
    label: "Cancelado",
    tone: "border-destructive/25 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
  },
  refunded: {
    label: "Reembolsado",
    tone: "border-warning/25 bg-warning/10 text-warning",
    dot: "bg-warning",
  },
  partially_refunded: {
    label: "Reembolsado",
    tone: "border-warning/25 bg-warning/10 text-warning",
    dot: "bg-warning",
  },
};

function StatusBadge({ status }: { status: string }) {
  const resolved = STATUS_MAP[status] ?? {
    label: status,
    tone: "border-border bg-muted text-muted-foreground",
    dot: "bg-muted-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs font-medium whitespace-nowrap",
        resolved.tone,
      )}
    >
      <span className={cn("size-1.5 rounded-full", resolved.dot)} aria-hidden="true" />
      {resolved.label}
    </span>
  );
}

function OrderIdentity({ order, compact = false }: { order: Order; compact?: boolean }) {
  const firstItem = order.items[0];
  const remaining = Math.max(order.items.length - 1, 0);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ProductThumbnail
        src={firstItem?.thumbnail}
        alt={firstItem?.title ?? "Produto"}
        size={compact ? 40 : 44}
        className={compact ? "size-10 rounded-lg" : "size-11 rounded-lg"}
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">
          {firstItem?.title ?? "Produto não identificado"}
        </p>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <MarketplaceLogo marketplace={order.marketplace} size={18} className="shrink-0" />
          <span className="truncate font-mono">#{order.externalId}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{order.totalQty} un.</span>
          {remaining > 0 ? <span className="shrink-0">+{remaining} itens</span> : null}
        </div>
      </div>
    </div>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";

function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <span className="flex size-4 items-center justify-center" role="status" aria-live="polite">
      {state === "saving" ? (
        <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Salvando custo" />
      ) : state === "saved" ? (
        <Check className="size-3.5 text-success" aria-label="Custo salvo" />
      ) : state === "error" ? (
        <AlertCircle className="size-3.5 text-destructive" aria-label="Erro ao salvar custo" />
      ) : null}
    </span>
  );
}

function formatCostInput(value: number | null): string {
  return value == null ? "" : DECIMAL_FORMATTER.format(value);
}

function formatCurrencyDigits(digits: string): string {
  return digits ? DECIMAL_FORMATTER.format(Number(digits) / 100) : "";
}

function parseCurrencyInput(rawValue: string): number | null {
  if (!rawValue.trim()) return null;
  const value = Number.parseFloat(rawValue.trim().replace(/\./g, "").replace(",", "."));
  return Number.isNaN(value) ? null : value;
}

function FinancialValue({
  label,
  value,
  supporting,
  emphasis,
  negative,
}: {
  label: string;
  value: string;
  supporting?: string;
  emphasis?: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/70 py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="text-right">
        <p
          className={cn(
            "text-sm text-foreground tabular-nums",
            emphasis && "font-semibold",
            negative && "text-destructive",
          )}
        >
          {value}
        </p>
        {supporting ? <p className="mt-0.5 text-xs text-muted-foreground">{supporting}</p> : null}
      </div>
    </div>
  );
}

interface Props {
  orders: Order[];
  onOrdersChanged: () => Promise<void>;
}

export function OrdersTable({ orders, onOrdersChanged }: Props) {
  const user = useAuthStore((state) => state.user);
  const canEditCosts =
    user?.authPurpose !== "support_access" &&
    userHasScreenPermission(user, "products.catalog", "write");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [fieldStates, setFieldStates] = useState<Record<string, SaveState>>({});
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  const setFieldState = useCallback((itemId: string, state: SaveState) => {
    setFieldStates((previous) => ({ ...previous, [itemId]: state }));
    if (state === "saved" || state === "error") {
      window.setTimeout(() => {
        setFieldStates((previous) => {
          if (previous[itemId] !== state) return previous;
          const next = { ...previous };
          delete next[itemId];
          return next;
        });
      }, 2400);
    }
  }, []);

  const handleCostChange = useCallback((itemId: string, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, "");
    setCostDrafts((previous) => ({
      ...previous,
      [itemId]: formatCurrencyDigits(digits),
    }));
  }, []);

  const handleCostBlur = useCallback(
    async (item: OrderItem, rawValue: string) => {
      if (!canEditCosts || !item.id) return;
      const fieldKey = `${item.id}:${item.variationId ?? "item"}`;
      const parsed = parseCurrencyInput(rawValue);
      if (rawValue.trim() && parsed === null) {
        setFieldState(fieldKey, "error");
        return;
      }
      if (parsed === item.cost) return;

      setFieldState(fieldKey, "saving");
      try {
        const response = await fetch(
          item.variationId
            ? `/api/items/${item.id}/variation-costs`
            : `/api/items/${item.id}`,
          {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            item.variationId
              ? { variations: [{ externalVariationId: item.variationId, cost: parsed }] }
              : { cost: parsed },
          ),
        });
        if (!response.ok) throw new Error("Falha ao salvar custo");
        await onOrdersChanged();
        setCostDrafts((previous) => ({
          ...previous,
          [fieldKey]: formatCostInput(parsed),
        }));
        setFieldState(fieldKey, "saved");
      } catch {
        setFieldState(fieldKey, "error");
      }
    },
    [canEditCosts, onOrdersChanged, setFieldState],
  );

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background py-16 text-center">
        <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-muted">
          <Package className="size-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <p className="font-medium text-foreground">Nenhum pedido encontrado</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          Ajuste o período ou os filtros para localizar pedidos.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-border md:block">
        <table className="w-full table-fixed text-sm">
          <thead className="bg-muted/20">
            <tr className="border-b border-border/60">
              <th className="w-[38%] px-4 py-3 text-left text-xs font-medium text-muted-foreground">Pedido</th>
              <th className="w-[15%] px-3 py-3 text-left text-xs font-medium text-muted-foreground">Status</th>
              <th className="hidden w-[12%] px-3 py-3 text-left text-xs font-medium text-muted-foreground lg:table-cell">Data</th>
              <th className="w-[15%] px-3 py-3 text-right text-xs font-medium text-muted-foreground">Total</th>
              <th className="w-[20%] px-3 py-3 text-right text-xs font-medium text-muted-foreground">Contribuição</th>
              <th className="w-14 px-2 py-3"><span className="sr-only">Detalhes</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {orders.map((order) => {
              const margin = contributionMargin(order);
              return (
                <tr key={order.id} className="bg-card transition-colors hover:bg-muted/20">
                  <td className="px-4 py-3"><OrderIdentity order={order} /></td>
                  <td className="px-3 py-3"><StatusBadge status={order.status} /></td>
                  <td className="hidden px-3 py-3 text-muted-foreground tabular-nums lg:table-cell">{formatDate(order.dateCreated)}</td>
                  <td className="px-3 py-3 text-right font-medium text-foreground tabular-nums">{BRL(order.totalAmount)}</td>
                  <td className="px-3 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {!order.hasAllCostData ? (
                        <AlertCircle className="size-3.5 shrink-0 text-warning" aria-label="Custo pendente; valor aproximado" />
                      ) : null}
                      <span
                        className={cn(
                          "font-semibold tabular-nums",
                          order.resultado > 0 && "text-success",
                          order.resultado < 0 && "text-destructive",
                        )}
                      >
                        {BRL(order.resultado)}
                      </span>
                    </div>
                    <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                      {margin == null ? "—" : `${margin.toFixed(1)}%`}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedOrderId(order.id)}
                      aria-label={`Ver detalhes do pedido ${order.externalId}`}
                      className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border md:hidden">
        {orders.map((order) => {
          const margin = contributionMargin(order);
          return (
            <button
              key={order.id}
              type="button"
              onClick={() => setSelectedOrderId(order.id)}
              className="block w-full bg-card p-4 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1"><OrderIdentity order={order} compact /></div>
                <StatusBadge status={order.status} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border/70 pt-3">
                <div>
                  <p className="text-xs text-muted-foreground">Total</p>
                  <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">{BRL(order.totalAmount)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Contribuição</p>
                  <p
                    className={cn(
                      "mt-1 text-sm font-semibold tabular-nums",
                      order.resultado > 0 ? "text-success" : order.resultado < 0 ? "text-destructive" : "text-foreground",
                    )}
                  >
                    {!order.hasAllCostData ? "~ " : ""}{BRL(order.resultado)}
                    {margin != null ? ` · ${margin.toFixed(1)}%` : ""}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <Drawer
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => {
          if (!open) setSelectedOrderId(null);
        }}
      >
        {selectedOrder ? (
          <DrawerContent
            title={`Pedido #${selectedOrder.externalId}`}
            description={`${formatDate(selectedOrder.dateCreated)} · ${selectedOrder.totalQty} unidade(s)`}
          >
            <OrderDetail
              order={selectedOrder}
              canEditCosts={canEditCosts}
              fieldStates={fieldStates}
              costDrafts={costDrafts}
              onCostChange={handleCostChange}
              onCostBlur={handleCostBlur}
            />
          </DrawerContent>
        ) : null}
      </Drawer>
    </>
  );
}

function OrderDetail({
  order,
  canEditCosts,
  fieldStates,
  costDrafts,
  onCostChange,
  onCostBlur,
}: {
  order: Order;
  canEditCosts: boolean;
  fieldStates: Record<string, SaveState>;
  costDrafts: Record<string, string>;
  onCostChange: (itemId: string, rawValue: string) => void;
  onCostBlur: (item: OrderItem, rawValue: string) => Promise<void>;
}) {
  const margin = contributionMargin(order);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusBadge status={order.status} />
        {order.marketplaceUrl ? (
          <a
            href={order.marketplaceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Abrir no marketplace
            <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        ) : null}
      </div>

      <section aria-labelledby="drawer-products-title">
        <h3 id="drawer-products-title" className="text-sm font-semibold text-foreground">Produtos</h3>
        <div className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border">
          {order.items.map((item) => {
            const fieldKey = `${item.id ?? item.itemId}:${item.variationId ?? "item"}`;
            return (
            <div key={`${item.id ?? item.itemId}-${item.title}`} className="bg-background p-3">
              <div className="flex items-center gap-3">
                <ProductThumbnail src={item.thumbnail} alt={item.title} size={40} className="size-10 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{item.quantity} × {BRL(item.unitPrice)}</p>
                </div>
              </div>
              <div className="mt-3 flex min-h-10 items-center justify-between gap-3 border-t border-border/70 pt-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Custo unitário</p>
                  {item.cost == null ? <p className="mt-0.5 text-xs text-warning">Custo não cadastrado</p> : null}
                </div>
                {item.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">R$</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Custo unitário de ${item.title}`}
                      value={costDrafts[fieldKey] ?? formatCostInput(item.cost)}
                      readOnly={!canEditCosts}
                      onChange={(event) => onCostChange(fieldKey, event.target.value)}
                      onBlur={(event) => void onCostBlur(item, event.target.value)}
                      className="h-10 w-28 rounded-lg border border-input bg-card px-3 text-right text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 read-only:cursor-default read-only:bg-muted read-only:text-muted-foreground"
                    />
                    <SaveIndicator state={fieldStates[fieldKey] ?? "idle"} />
                  </div>
                ) : (
                  <span className="text-sm text-foreground tabular-nums">{item.cost == null ? "—" : BRL(item.cost)}</span>
                )}
              </div>
              {!canEditCosts ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Custo disponível somente para usuários com permissão de escrita no catálogo.
                </p>
              ) : null}
            </div>
          );})}
        </div>
      </section>

      <section aria-labelledby="drawer-financial-title">
        <h3 id="drawer-financial-title" className="text-sm font-semibold text-foreground">Composição financeira</h3>
        <div className="mt-3 rounded-xl border border-border bg-background px-4">
          <FinancialValue label="Total" value={BRL(order.totalAmount)} emphasis />
          <FinancialValue label="Taxas" value={BRL(order.commission)} supporting={`${order.commissionPct.toFixed(1)}% do total`} />
          <FinancialValue label="CMV" value={order.hasAllCostData || order.costTotal > 0 ? BRL(order.costTotal) : "Não informado"} />
          <FinancialValue label="Imposto" value={BRL(order.taxesTotal)} />
          <FinancialValue
            label={order.shippingGroupSize > 1 ? "Frete alocado" : "Frete"}
            value={BRL(order.shippingCost)}
            supporting={order.shippingGroupSize > 1 ? `${BRL(order.shippingTotalCost)} no envio compartilhado` : undefined}
          />
          <FinancialValue label="Desconto" value={order.discount > 0 ? BRL(order.discount) : "—"} supporting={order.discount > 0 ? `${order.discountPct.toFixed(1)}% do total` : undefined} />
          <FinancialValue label="Repasse" value={BRL(order.repasse)} />
          <FinancialValue
            label={order.hasAllCostData ? "Contribuição" : "Contribuição aproximada"}
            value={BRL(order.resultado)}
            supporting={margin == null ? undefined : `${margin.toFixed(1)}% de margem`}
            emphasis
            negative={order.resultado < 0}
          />
        </div>
      </section>

      <div className="rounded-xl border border-border bg-surface-interactive p-4 text-sm text-muted-foreground">
        <p><strong className="font-medium text-foreground">Fórmula:</strong> repasse − CMV − imposto da conta.</p>
        {!order.hasAllCostData ? (
          <p className="mt-2 text-warning">O resultado permanece aproximado enquanto algum produto estiver sem custo.</p>
        ) : null}
        <p className="mt-2">Pagamento: {formatDate(order.dateClosed)}</p>
      </div>
    </div>
  );
}
