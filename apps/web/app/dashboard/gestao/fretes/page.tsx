"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Truck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "../../_components/page-header";
import { DashboardPagination } from "../../_components/dashboard-pagination";
import { getDashboardPresetRange } from "../../_components/dashboard-date-filter";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { userHasScreenPermission } from "@/lib/permissions";
import type {
  ShippingCostChangeEvent,
  ShippingCostDirection,
  ShippingCostMonitoringFilters,
  ShippingCostMonitoringResponse,
  ShippingCostMonitoringSummary,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
} from "@/lib/types/shipping-cost-monitoring";
import { useAuthStore } from "@/store/auth.store";
import { ShippingCostEventDrawer } from "./_components/shipping-cost-event-drawer";
import { ShippingCostMonitoringChart } from "./_components/shipping-cost-monitoring-chart";
import {
  ShippingCostEventFilters,
  ShippingCostMonitoringFiltersBar,
} from "./_components/shipping-cost-monitoring-filters";
import { ShippingCostMonitoringKpis } from "./_components/shipping-cost-monitoring-kpis";
import { ShippingCostMonitoringList } from "./_components/shipping-cost-monitoring-list";
import {
  ShippingCostMonitoringEmptyState,
  ShippingCostMonitoringErrorState,
  ShippingCostMonitoringUnsupportedState,
  ShippingCostMonitoringWarmingState,
} from "./_components/shipping-cost-monitoring-state";

const PAGE_SIZE = 25;
const SYSTEM_STATUSES: ShippingCostSystemStatus[] = [
  "SUSPECTED",
  "CONFIRMED",
  "DISMISSED",
];
const REVIEW_STATUSES: ShippingCostReviewStatus[] = [
  "PENDING",
  "VERIFIED",
  "IGNORED",
];
const DIRECTIONS: ShippingCostDirection[] = ["INCREASE", "DECREASE"];

function readEnum<T extends string>(
  value: string | null,
  values: readonly T[],
): T | undefined {
  return value && values.includes(value as T) ? (value as T) : undefined;
}

function readInitialFilters(searchParams: URLSearchParams) {
  const defaultRange = getDashboardPresetRange("30d");
  return {
    companyId: searchParams.get("companyId") || undefined,
    marketplace: searchParams.get("marketplace") || undefined,
    marketplaceAccountId:
      searchParams.get("marketplaceAccountId") || undefined,
    dateFrom: searchParams.get("dateFrom") || defaultRange.dateFrom,
    dateTo: searchParams.get("dateTo") || defaultRange.dateTo,
    systemStatus: readEnum(
      searchParams.get("systemStatus"),
      SYSTEM_STATUSES,
    ),
    direction: readEnum(searchParams.get("direction"), DIRECTIONS),
    reviewStatus: readEnum(
      searchParams.get("reviewStatus"),
      REVIEW_STATUSES,
    ),
    search: searchParams.get("search") || undefined,
    page: Math.max(1, Number(searchParams.get("page")) || 1),
    pageSize: PAGE_SIZE,
  } satisfies ShippingCostMonitoringFilters;
}

function buildQuery(filters: ShippingCostMonitoringFilters) {
  const params = new URLSearchParams({
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    page: String(filters.page),
    pageSize: String(filters.pageSize),
  });

  if (filters.companyId) params.set("companyId", filters.companyId);
  if (filters.marketplace) params.set("marketplace", filters.marketplace);
  if (filters.marketplaceAccountId) {
    params.set("marketplaceAccountId", filters.marketplaceAccountId);
  }
  if (filters.systemStatus) {
    params.set("systemStatus", filters.systemStatus);
  }
  if (filters.direction) params.set("direction", filters.direction);
  if (filters.reviewStatus) {
    params.set("reviewStatus", filters.reviewStatus);
  }
  if (filters.search) params.set("search", filters.search);

  return params;
}

function buildSummaryQuery(filters: ShippingCostMonitoringFilters) {
  const params = new URLSearchParams({
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });
  if (filters.companyId) params.set("companyId", filters.companyId);
  if (filters.marketplace) params.set("marketplace", filters.marketplace);
  if (filters.marketplaceAccountId) {
    params.set("marketplaceAccountId", filters.marketplaceAccountId);
  }
  return params;
}

export default function ShippingCostMonitoringPage() {
  const searchParams = useSearchParams();
  const initialFiltersRef = useRef<ShippingCostMonitoringFilters | null>(null);
  if (!initialFiltersRef.current) {
    initialFiltersRef.current = readInitialFilters(
      new URLSearchParams(searchParams.toString()),
    );
  }

  const user = useAuthStore((state) => state.user);
  const canWrite =
    user?.authPurpose !== "support_access" &&
    userHasScreenPermission(user, "management.freightMonitoring", "write");
  const [filters, setFilters] = useState<ShippingCostMonitoringFilters>(
    initialFiltersRef.current,
  );
  const [result, setResult] =
    useState<ShippingCostMonitoringResponse | null>(null);
  const [summary, setSummary] =
    useState<ShippingCostMonitoringSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [selectedEvent, setSelectedEvent] =
    useState<ShippingCostChangeEvent | null>(null);

  const unsupportedMarketplace = Boolean(
    filters.marketplace && filters.marketplace !== "MERCADO_LIVRE",
  );
  const queryString = useMemo(
    () => buildQuery(filters).toString(),
    [filters],
  );
  const summaryQueryString = useMemo(
    () => buildSummaryQuery(filters).toString(),
    [filters],
  );

  useEffect(() => {
    const nextUrl = `/dashboard/gestao/fretes?${queryString}`;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [queryString]);

  useEffect(() => {
    if (unsupportedMarketplace) {
      setResult(null);
      setSummary(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [eventsResponse, summaryResponse] = await Promise.all([
          fetch(`/api/shipping-cost-monitoring/events?${queryString}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch(`/api/shipping-cost-monitoring/summary?${summaryQueryString}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        const [eventsPayload, summaryPayload] = await Promise.all([
          eventsResponse.json() as Promise<unknown>,
          summaryResponse.json() as Promise<unknown>,
        ]);
        if (!eventsResponse.ok || !summaryResponse.ok) {
          throw new Error(
            getApiErrorMessage(
              !eventsResponse.ok ? eventsPayload : summaryPayload,
              "Não foi possível carregar o monitoramento de frete.",
            ),
          );
        }
        if (controller.signal.aborted) return;
        setResult(eventsPayload as ShippingCostMonitoringResponse);
        setSummary(summaryPayload as ShippingCostMonitoringSummary);
      } catch (requestError: unknown) {
        if (
          requestError instanceof DOMException &&
          requestError.name === "AbortError"
        ) {
          return;
        }
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Não foi possível carregar o monitoramento de frete.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [queryString, retryKey, summaryQueryString, unsupportedMarketplace]);

  const closeDrawer = useCallback(() => setSelectedEvent(null), []);

  const handleReviewed = useCallback(
    (reviewStatus: ShippingCostReviewStatus) => {
      setSelectedEvent((current) =>
        current ? { ...current, reviewStatus } : current,
      );
      setResult((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === selectedEvent?.id
                  ? { ...item, reviewStatus }
                  : item,
              ),
            }
          : current,
      );
      setRetryKey((current) => current + 1);
    },
    [selectedEvent?.id],
  );

  const items = result?.items ?? [];
  const total = result?.total ?? 0;
  const page = result?.page ?? filters.page;
  const pageSize = result?.pageSize ?? filters.pageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(page * pageSize, total);
  const hasEventFilters = Boolean(
    filters.systemStatus ||
      filters.direction ||
      filters.reviewStatus ||
      filters.search,
  );
  const showWarming =
    !hasEventFilters &&
    total === 0 &&
    (summary?.monitoredCount ?? 0) === 0;

  useEffect(() => {
    if (loading || !result || filters.page <= totalPages) return;
    setFilters((current) => ({ ...current, page: totalPages }));
  }, [filters.page, loading, result, totalPages]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Truck}
        title="Monitoramento de frete"
        description="Acompanhe mudanças detectadas no custo real de frete e confira os casos que exigem sua revisão."
      />

      <ShippingCostMonitoringFiltersBar
        filters={filters}
        loading={loading}
        onChange={setFilters}
      />

      {!unsupportedMarketplace ? (
        <>
          <ShippingCostMonitoringKpis
            summary={summary ?? undefined}
            loading={loading}
          />
          <ShippingCostMonitoringChart
            summary={summary}
            loading={loading}
            onRetry={() => setRetryKey((current) => current + 1)}
          />
        </>
      ) : null}

      <Card>
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold text-foreground">
                Alterações observadas
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {unsupportedMarketplace
                  ? "Selecione uma conta do Mercado Livre para consultar o monitoramento."
                  : loading
                    ? "Atualizando evidências para os filtros selecionados."
                    : total > 0
                      ? `${total.toLocaleString("pt-BR")} alteração(ões) no período e filtros atuais.`
                      : "Nenhuma alteração encontrada para os filtros selecionados."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : null}
              {!loading && totalPages > 1 ? (
                <DashboardPagination
                  page={page}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={total}
                  itemLabel="alterações"
                  onPage={(nextPage) =>
                    setFilters((current) => ({
                      ...current,
                      page: nextPage,
                    }))
                  }
                  compact
                />
              ) : null}
            </div>
          </div>
          {!unsupportedMarketplace ? (
            <div className="mt-4 border-t border-border pt-4">
              <ShippingCostEventFilters
                filters={filters}
                onChange={setFilters}
              />
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="pt-4">
          {unsupportedMarketplace ? (
            <ShippingCostMonitoringUnsupportedState />
          ) : error ? (
            <ShippingCostMonitoringErrorState
              message={error}
              onRetry={() => setRetryKey((current) => current + 1)}
            />
          ) : !loading && items.length === 0 ? (
            showWarming ? (
              <ShippingCostMonitoringWarmingState />
            ) : (
              <ShippingCostMonitoringEmptyState />
            )
          ) : (
            <div className="space-y-4">
              <ShippingCostMonitoringList
                items={items}
                loading={loading}
                onOpen={setSelectedEvent}
              />
              {!loading && totalPages > 1 ? (
                <DashboardPagination
                  page={page}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={total}
                  itemLabel="alterações"
                  onPage={(nextPage) =>
                    setFilters((current) => ({
                      ...current,
                      page: nextPage,
                    }))
                  }
                />
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      {selectedEvent ? (
        <ShippingCostEventDrawer
          event={selectedEvent}
          canWrite={canWrite}
          onClose={closeDrawer}
          onReviewed={handleReviewed}
        />
      ) : null}
    </div>
  );
}
