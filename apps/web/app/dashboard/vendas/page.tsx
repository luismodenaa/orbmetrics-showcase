"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, ShoppingCart } from "lucide-react";
import { OrdersStats } from "./_components/orders-stats";
import { OrdersFilters } from "./_components/orders-filters";
import { OrdersTable } from "./_components/orders-table";
import {
  OrdersStatsSkeleton,
  OrdersTableSkeleton,
} from "./_components/orders-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateOnlyLocal } from "@/lib/date.utils";
import {
  persistLastDateFilter,
  readLastDateFilter,
  resolveDateFilterRange,
} from "@/lib/last-date-filter";
import type {
  OrderFilters,
  OrderListStats,
  PaginatedOrders,
} from "@/lib/types/orders";
import { PageHeader } from "../_components/page-header";
import { DashboardPagination } from "../_components/dashboard-pagination";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

function buildOrderParams(filters: OrderFilters, includeListFilters: boolean) {
  const params = new URLSearchParams();
  if (filters.companyId) params.set("companyId", filters.companyId);
  if (filters.marketplace) params.set("marketplace", filters.marketplace);
  if (filters.marketplaceAccountId) {
    params.set("marketplaceAccountId", filters.marketplaceAccountId);
  }
  if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.set("dateTo", filters.dateTo);
  if (includeListFilters) {
    if (filters.status) params.set("status", filters.status);
    if (filters.search) params.set("search", filters.search);
    if (filters.missingCost) params.set("missingCost", "true");
    params.set("page", String(filters.page ?? 1));
    params.set("limit", String(PAGE_SIZE));
  }
  return params;
}

async function fetchOrders(
  filters: OrderFilters,
  signal?: AbortSignal,
): Promise<PaginatedOrders> {
  const params = buildOrderParams(filters, true);
  const res = await fetch(`/api/orders?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new Error("Falha ao carregar pedidos");
  return res.json();
}

async function fetchOrdersSummary(
  filters: OrderFilters,
  signal?: AbortSignal,
): Promise<OrderListStats> {
  const params = buildOrderParams(filters, false);
  const res = await fetch(`/api/orders/summary?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new Error("Falha ao carregar indicadores dos pedidos");
  return res.json();
}

function orderSummaryKey(filters: OrderFilters): string {
  return buildOrderParams(filters, false).toString();
}

function todayFilters(): OrderFilters {
  const date = formatDateOnlyLocal(new Date());
  return { dateFrom: date, dateTo: date };
}

function defaultFilters(): OrderFilters {
  return todayFilters();
}

export default function PedidosPage() {
  const [filters, setFilters] = useState<OrderFilters>(defaultFilters);
  const [result, setResult] = useState<PaginatedOrders | null>(null);
  const [stats, setStats] = useState<OrderListStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const restoreTargetRef = useRef<{ dateFrom: string; dateTo: string } | null>(
    null,
  );
  const canPersistRef = useRef(false);
  const requestRef = useRef(0);
  const statsKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const stored = readLastDateFilter();
    if (!stored) {
      canPersistRef.current = true;
      return;
    }

    const range = resolveDateFilterRange(stored);
    restoreTargetRef.current = range;

    setFilters((prev) => {
      if (prev.dateFrom === range.dateFrom && prev.dateTo === range.dateTo) {
        canPersistRef.current = true;
        restoreTargetRef.current = null;
        return prev;
      }

      return {
        ...prev,
        dateFrom: range.dateFrom,
        dateTo: range.dateTo,
        page: 1,
      };
    });
  }, []);

  useEffect(() => {
    if (!filters.dateFrom || !filters.dateTo) return;
    if (!canPersistRef.current) {
      const target = restoreTargetRef.current;
      if (!target) return;
      if (
        filters.dateFrom !== target.dateFrom ||
        filters.dateTo !== target.dateTo
      ) {
        return;
      }

      canPersistRef.current = true;
      restoreTargetRef.current = null;
    }

    persistLastDateFilter({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    });
  }, [filters.dateFrom, filters.dateTo]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    const summaryKey = orderSummaryKey(filters);
    const includeSummary = statsKeyRef.current !== summaryKey;
    setLoading(true);
    async function load() {
      try {
        const [list, nextStats] = includeSummary
          ? await Promise.all([
              fetchOrders(filters, controller.signal),
              fetchOrdersSummary(filters, controller.signal),
            ])
          : [await fetchOrders(filters, controller.signal), null];
        if (requestId !== requestRef.current || controller.signal.aborted) return;
        setResult(list);
        if (nextStats) {
          setStats(nextStats);
          statsKeyRef.current = summaryKey;
        }
        setLoadError(false);
      } catch (error: unknown) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) return;
        if (requestId === requestRef.current) setLoadError(true);
      } finally {
        if (requestId === requestRef.current && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [filters]);

  function handleFiltersChange(next: OrderFilters) {
    setFilters({ ...next, page: 1 });
  }

  function handlePage(p: number) {
    setFilters((prev) => ({ ...prev, page: p }));
  }

  const refreshCurrentPage = useCallback(async () => {
    try {
      const data = await fetchOrders(filters);
      if (filters.page && filters.page > Math.max(data.totalPages, 1)) {
        const validPage = Math.max(data.totalPages, 1);
        const validData = await fetchOrders({ ...filters, page: validPage });
        setResult(validData);
        setFilters((previous) => ({ ...previous, page: validPage }));
        setLoadError(false);
        return;
      }
      setResult(data);
      setLoadError(false);
    } catch (error) {
      setLoadError(true);
      throw error;
    }
  }, [filters]);

  const orders = result?.orders ?? [];
  const total = result?.total ?? 0;
  const page = result?.page ?? 1;
  const totalPages = result?.totalPages ?? 1;
  const pageStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={ShoppingCart}
        title="Pedidos"
        description="Confira pedidos, encontre custos pendentes e abra o detalhe financeiro sem perder o contexto da lista."
      />

      <OrdersFilters
        filters={filters}
        onChange={handleFiltersChange}
        loading={loading}
      />

      <div>
        {loading && !result ? (
          <OrdersStatsSkeleton />
        ) : (
          stats && <OrdersStats stats={stats} />
        )}
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold text-foreground">
                Pedidos encontrados
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {loading
                  ? "Atualizando pedidos para os filtros selecionados."
                  : loadError
                    ? "Não foi possível atualizar os pedidos. Tente novamente."
                    : total > 0
                      ? `${total.toLocaleString("pt-BR")} pedido(s) no período e filtros atuais.`
                      : "Nenhum pedido encontrado para os filtros selecionados."}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {loading && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
              {!loading && totalPages > 1 && (
                <DashboardPagination
                  page={page}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={total}
                  itemLabel="pedidos"
                  onPage={handlePage}
                  compact
                />
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-3 sm:p-4">
          {loading && !result ? (
            <OrdersTableSkeleton />
          ) : (
            <div
              aria-busy={loading}
              className={cn(
                "space-y-4 transition-opacity duration-150",
                loading && "pointer-events-none opacity-55",
              )}
            >
              <OrdersTable
                orders={orders}
                onOrdersChanged={refreshCurrentPage}
              />
              {totalPages > 1 && (
                <DashboardPagination
                  page={page}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={total}
                  itemLabel="pedidos"
                  onPage={handlePage}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
