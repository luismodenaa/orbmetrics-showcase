"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BarChart3, Eye, Pencil, Plus, ReceiptText, Trash2 } from "lucide-react";
import { AttentionStrip } from "../../_components/attention-strip";
import { DashboardLoadingState, DashboardRowsLoading } from "../../_components/dashboard-loading-state";
import { FilterToolbar } from "../../_components/filter-toolbar";
import { getDashboardPresetRange } from "../../_components/dashboard-date-filter";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { ListFiltersRow } from "../../_components/list-filters-row";
import { MetricStrip } from "../../_components/metric-strip";
import { PageHeader } from "../../_components/page-header";
import { RowActionsMenu } from "../../_components/row-actions-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { deleteFinancialEntry } from "@/lib/api/financial";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableNumericCellClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { readLastDateFilter, resolveDateFilterRange } from "@/lib/last-date-filter";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import type {
  FinancialEntry,
  FinancialEntryFilters,
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
  FinancialDreGroup,
} from "@/lib/types/financial";
import { FinancialConfirmDialog } from "../_components/financial-confirm-dialog";
import { FinancialEntryDetailDrawer } from "../_components/financial-entry-detail-drawer";
import { FinancialPagination } from "../_components/financial-pagination";
import {
  ENTRY_ORIGIN_LABELS,
  ENTRY_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  DRE_GROUP_LABELS,
  StatusBadge,
  TypeBadge,
  currentMonthRangeForTimezone,
  formatBRL,
  formatDate,
  monthKeyFromPeriodStart,
  periodRangeTouchesCurrentMonth,
} from "../_components/financial-format";
import { NewEntryDrawer } from "../_components/new-entry-drawer";
import { useFinancialCategories } from "../_hooks/use-financial-categories";
import { useFinancialEntries } from "../_hooks/use-financial-entries";

const PAGE_SIZE = 20;

export default function FinancialEntriesPage() {
  return (
    <Suspense fallback={<DashboardLoadingState variant="financial-list" />}>
      <FinancialEntriesContent />
    </Suspense>
  );
}

function FinancialEntriesContent() {
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const canWrite = userHasScreenPermission(user, "financial.entries", "write");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinancialEntry | null>(null);
  const [detailEntry, setDetailEntry] = useState<FinancialEntry | null>(null);
  const [deleteEntry, setDeleteEntry] = useState<FinancialEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState<FinancialEntryFilters>({
    ...currentMonthRangeForTimezone(timezone),
    page: 1,
    limit: PAGE_SIZE,
  });
  const hydratedRef = useRef(false);
  const { categories, refresh: refreshCategories } = useFinancialCategories();
  const { data, loading, error, refresh } = useFinancialEntries(filters);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const stored = readLastDateFilter();
    const storedRange = stored ? resolveDateFilterRange(stored) : null;
    const status = searchParams.get("status");
    const type = searchParams.get("type");
    setFilters((current) => ({
      ...current,
      ...(storedRange
        ? { periodStart: storedRange.dateFrom, periodEnd: storedRange.dateTo }
        : {}),
      ...(searchParams.get("periodStart") ? { periodStart: searchParams.get("periodStart")! } : {}),
      ...(searchParams.get("periodEnd") ? { periodEnd: searchParams.get("periodEnd")! } : {}),
      ...(searchParams.get("companyId") ? { companyId: searchParams.get("companyId")! } : {}),
      ...(searchParams.get("marketplace") ? { marketplace: searchParams.get("marketplace")! } : {}),
      ...(searchParams.get("marketplaceAccountId")
        ? { marketplaceAccountId: searchParams.get("marketplaceAccountId")! }
        : {}),
      ...(searchParams.get("categoryId") ? { categoryId: searchParams.get("categoryId")! } : {}),
      ...(searchParams.get("dreGroup") && Object.keys(DRE_GROUP_LABELS).includes(searchParams.get("dreGroup")!)
        ? { dreGroup: searchParams.get("dreGroup") as FinancialDreGroup }
        : {}),
      ...(status && Object.keys(ENTRY_STATUS_LABELS).includes(status)
        ? { status: status as FinancialEntryStatus }
        : {}),
      ...(type && Object.keys(ENTRY_TYPE_LABELS).includes(type)
        ? { type: type as FinancialEntryType }
        : {}),
    }));
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => ({
        ...current,
        search: searchInput.trim() || undefined,
        page: 1,
      }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  function updateFilter(next: Partial<FinancialEntryFilters>) {
    setFilters((current) => ({ ...current, ...next, page: 1 }));
  }

  function clearLocalFilters() {
    setSearchInput("");
    setFilters((current) => ({
      ...current,
      type: undefined,
      status: undefined,
      categoryId: undefined,
      dreGroup: undefined,
      origin: undefined,
      search: undefined,
      page: 1,
    }));
  }

  async function confirmDelete() {
    if (!deleteEntry || !canWrite) return;
    setDeleting(true);
    try {
      await deleteFinancialEntry(deleteEntry.id);
      setDeleteEntry(null);
      await refresh();
    } finally {
      setDeleting(false);
    }
  }

  const rows = data?.rows ?? [];
  const summary = data?.summary ?? {
    salesRevenue: 0,
    marketplaceContributionAfterAds: 0,
    manualRevenue: 0,
    totalRevenue: 0,
    totalExpenses: 0,
    balance: 0,
    count: 0,
    pendingCount: 0,
  };
  const pagination = data?.pagination ?? { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 };
  const activePeriod = useMemo(() => {
    const presets: DashboardPeriod[] = ["1d", "yesterday", "7d", "14d", "30d"];
    return presets.find((period) => {
      const range = getDashboardPresetRange(period);
      return range.dateFrom === filters.periodStart && range.dateTo === filters.periodEnd;
    });
  }, [filters.periodEnd, filters.periodStart]);
  const hasLocalFilters = Boolean(filters.type || filters.status || filters.categoryId || filters.dreGroup || filters.origin || filters.search);
  const dreMonth = monthKeyFromPeriodStart(filters.periodStart);
  const dreHref = dreMonth
    ? `/dashboard/financeiro/dre?${new URLSearchParams({
        monthKey: dreMonth,
        ...(filters.companyId ? { companyId: filters.companyId } : {}),
        ...(filters.marketplace ? { marketplace: filters.marketplace } : {}),
        ...(filters.marketplaceAccountId ? { marketplaceAccountId: filters.marketplaceAccountId } : {}),
      })}`
    : "/dashboard/financeiro/dre";

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ReceiptText}
        title="Lançamentos"
        description="Movimentações pontuais e parcelas materializadas, organizadas por competência."
        actions={
          canWrite ? (
            <Button onClick={() => { setEditingEntry(null); setDrawerOpen(true); }}>
              <Plus className="size-4" aria-hidden="true" />
              Novo lançamento
            </Button>
          ) : null
        }
      />

      <GlobalFilterBar
        companyId={filters.companyId}
        marketplace={filters.marketplace}
        marketplaceAccountId={filters.marketplaceAccountId}
        onScopeChange={(marketplaceAccountId, marketplace, companyId) =>
          updateFilter({ marketplaceAccountId, marketplace, companyId })
        }
        period={activePeriod ?? "30d"}
        dateFrom={activePeriod ? undefined : filters.periodStart}
        dateTo={activePeriod ? undefined : filters.periodEnd}
        onPeriodChange={(period) => {
          const range = getDashboardPresetRange(period);
          updateFilter({ periodStart: range.dateFrom, periodEnd: range.dateTo });
        }}
        onCustomRangeApply={(periodStart, periodEnd) => updateFilter({ periodStart, periodEnd })}
        isPending={loading && Boolean(data)}
      />

      <FilterToolbar>
        <ListFiltersRow
          search={{
            value: searchInput,
            placeholder: "Buscar por descrição ou categoria…",
            onChange: setSearchInput,
            onClear: () => setSearchInput(""),
          }}
          selects={[
            {
              ariaLabel: "Filtrar por tipo",
              value: filters.type ?? "",
              onChange: (value) => updateFilter({ type: (value || undefined) as FinancialEntryType | undefined }),
              options: [{ value: "", label: "Todos os tipos" }, ...Object.entries(ENTRY_TYPE_LABELS).map(([value, label]) => ({ value, label }))],
            },
            {
              ariaLabel: "Filtrar por categoria",
              value: filters.categoryId ?? "",
              onChange: (value) => updateFilter({ categoryId: value || undefined }),
              options: [{ value: "", label: "Todas as categorias" }, ...categories.map((category) => ({ value: category.id, label: category.name }))],
            },
            {
              ariaLabel: "Filtrar por status",
              value: filters.status ?? "",
              onChange: (value) => updateFilter({ status: (value || undefined) as FinancialEntryStatus | undefined }),
              options: [{ value: "", label: "Todos os status" }, ...Object.entries(ENTRY_STATUS_LABELS).map(([value, label]) => ({ value, label }))],
            },
            {
              ariaLabel: "Filtrar por origem",
              value: filters.origin ?? "",
              onChange: (value) => updateFilter({ origin: (value || undefined) as FinancialEntryOrigin | undefined }),
              options: [{ value: "", label: "Todas as origens" }, ...Object.entries(ENTRY_ORIGIN_LABELS).map(([value, label]) => ({ value, label }))],
            },
            {
              ariaLabel: "Filtrar por grupo DRE",
              value: filters.dreGroup ?? "",
              onChange: (value) => updateFilter({ dreGroup: (value || undefined) as FinancialDreGroup | undefined }),
              options: [{ value: "", label: "Todos os grupos DRE" }, ...Object.entries(DRE_GROUP_LABELS).map(([value, label]) => ({ value, label }))],
            },
          ]}
          showClearAll={hasLocalFilters}
          onClearAll={clearLocalFilters}
        />
      </FilterToolbar>

      {periodRangeTouchesCurrentMonth(filters.periodStart, filters.periodEnd, timezone) ? (
        <AttentionStrip
          tone="warning"
          title="Competência em andamento"
          description="Os totais podem mudar até o fechamento do mês."
          action={<Link href={dreHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}><BarChart3 className="size-3.5" aria-hidden="true" />Abrir DRE</Link>}
        />
      ) : null}

      <MetricStrip
        items={[
          { label: "Receitas manuais", value: formatBRL(summary.manualRevenue), supporting: "lançamentos de receita" },
          { label: "Despesas lançadas", value: formatBRL(summary.totalExpenses), supporting: "despesas e retiradas", state: summary.totalExpenses > 0 ? "attention" : "default" },
          { label: "Saldo dos lançamentos", value: formatBRL(summary.balance), supporting: "sem vendas do marketplace", state: summary.balance >= 0 ? "positive" : "danger" },
          { label: "Pendentes", value: summary.pendingCount.toLocaleString("pt-BR"), supporting: `${summary.count} lançamento(s) no recorte`, state: summary.pendingCount > 0 ? "attention" : "default" },
        ]}
      />

      {error ? <AttentionStrip tone="danger" title="Erro ao carregar lançamentos" description={error} action={<Button variant="outline" size="sm" onClick={() => void refresh()}>Tentar novamente</Button>} /> : null}
      {!error && loading && !data ? <DashboardRowsLoading /> : null}
      {!error && !loading && rows.length === 0 ? <EmptyState canWrite={canWrite} onNew={() => { setEditingEntry(null); setDrawerOpen(true); }} /> : null}

      {!error && rows.length > 0 ? (
        <>
          <div className={cn("hidden overflow-x-auto lg:block", dashboardTableSurfaceClassName)} aria-busy={loading}>
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className={dashboardTableHeaderRowClassName}>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Competência</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Descrição e categoria</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Vencimento</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase">Valor</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className={dashboardTableBodyClassName}>
                {rows.map((entry) => (
                  <tr key={entry.id} className={dashboardTableRowClassName}>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(entry.competenceDate)}</td>
                    <td className="max-w-sm px-4 py-3">
                      <button type="button" onClick={() => setDetailEntry(entry)} className="max-w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="block truncate font-medium text-foreground">{entry.description ?? entry.category.name}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><TypeBadge type={entry.type} />{entry.category.name}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(entry.dueDate)}</td>
                    <td className="px-4 py-3"><StatusBadge status={entry.status} /></td>
                    <td className={cn("px-4 py-3 font-semibold", dashboardTableNumericCellClassName, entry.type === "REVENUE" ? "text-success" : "text-destructive")}>
                      {entry.type === "REVENUE" ? "+" : "−"} {formatBRL(entry.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <RowActionsMenu actions={entryActions(entry, canWrite, setDetailEntry, (value) => { setEditingEntry(value); setDrawerOpen(true); }, setDeleteEntry)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 lg:hidden" aria-busy={loading}>
            {rows.map((entry) => (
              <article key={entry.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => setDetailEntry(entry)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-semibold text-foreground">{entry.description ?? entry.category.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{entry.category.name} · {formatDate(entry.competenceDate)}</p>
                  </button>
                  <RowActionsMenu actions={entryActions(entry, canWrite, setDetailEntry, (value) => { setEditingEntry(value); setDrawerOpen(true); }, setDeleteEntry)} />
                </div>
                <div className="mt-4 flex items-end justify-between gap-3 border-t border-border/60 pt-3">
                  <div className="flex flex-wrap gap-2"><TypeBadge type={entry.type} /><StatusBadge status={entry.status} /></div>
                  <p className={cn("font-semibold tabular-nums", entry.type === "REVENUE" ? "text-success" : "text-destructive")}>
                    {entry.type === "REVENUE" ? "+" : "−"} {formatBRL(entry.amount)}
                  </p>
                </div>
              </article>
            ))}
          </div>

          <FinancialPagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} limit={pagination.limit} onPage={(page) => setFilters((current) => ({ ...current, page }))} />
        </>
      ) : null}

      <NewEntryDrawer
        open={drawerOpen && canWrite}
        editEntry={editingEntry}
        categories={categories}
        defaultMarketplaceAccountId={filters.marketplaceAccountId}
        onClose={() => { setDrawerOpen(false); setEditingEntry(null); }}
        onSaved={() => void Promise.all([refresh(), refreshCategories()])}
      />
      <FinancialEntryDetailDrawer entry={detailEntry} onClose={() => setDetailEntry(null)} />
      <FinancialConfirmDialog
        open={Boolean(deleteEntry)}
        title="Excluir lançamento?"
        description={`O lançamento “${deleteEntry?.description ?? deleteEntry?.category.name ?? "selecionado"}” será removido definitivamente.`}
        confirmLabel="Excluir"
        busy={deleting}
        onOpenChange={(open) => !open && setDeleteEntry(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function entryActions(
  entry: FinancialEntry,
  canWrite: boolean,
  onView: (entry: FinancialEntry) => void,
  onEdit: (entry: FinancialEntry) => void,
  onDelete: (entry: FinancialEntry) => void,
) {
  return [
    { label: "Ver detalhes", icon: Eye, onSelect: () => onView(entry) },
    { label: "Editar", icon: Pencil, onSelect: () => onEdit(entry), disabled: !canWrite },
    { label: "Excluir", icon: Trash2, onSelect: () => onDelete(entry), tone: "danger" as const, disabled: !canWrite },
  ];
}

function EmptyState({ canWrite, onNew }: { canWrite: boolean; onNew: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
      <ReceiptText className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 text-sm font-semibold text-foreground">Nenhum lançamento encontrado</p>
      <p className="mt-1 text-sm text-muted-foreground">Ajuste os filtros ou registre uma movimentação pontual.</p>
      {canWrite ? <Button className="mt-4" onClick={onNew}><Plus className="size-4" aria-hidden="true" />Novo lançamento</Button> : null}
    </div>
  );
}
