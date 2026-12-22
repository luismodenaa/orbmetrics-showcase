"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CircleStop,
  Edit2,
  PauseCircle,
  PlayCircle,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fetchFinancialRecurrences, updateFinancialRecurrence } from "@/lib/api/financial";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableNumericCellClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { userHasScreenPermission } from "@/lib/permissions";
import type { FinancialEntryType, FinancialRecurrence } from "@/lib/types/financial";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import { DashboardRowsLoading } from "../../_components/dashboard-loading-state";
import { FilterToolbar } from "../../_components/filter-toolbar";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { ListFiltersRow } from "../../_components/list-filters-row";
import { MetricStrip } from "../../_components/metric-strip";
import { PageHeader } from "../../_components/page-header";
import { RowActionsMenu, type RowAction } from "../../_components/row-actions-menu";
import { FinancialConfirmDialog } from "../_components/financial-confirm-dialog";
import { FinancialRecurrenceDrawer } from "../_components/financial-recurrence-drawer";
import {
  ENTRY_TYPE_LABELS,
  TypeBadge,
  formatBRL,
  formatDate,
  toDateInputValueInTimezone,
} from "../_components/financial-format";
import { useFinancialCategories } from "../_hooks/use-financial-categories";

type RecurrenceStatus = "ACTIVE" | "PAUSED" | "ENDED";
type PendingAction = { recurrence: FinancialRecurrence; kind: "pause" | "end" };

function recurrenceStatus(recurrence: FinancialRecurrence, today: string): RecurrenceStatus {
  if (recurrence.active) return "ACTIVE";
  if (recurrence.endDate && recurrence.endDate.slice(0, 10) <= today) return "ENDED";
  return "PAUSED";
}

export default function FinancialRecurrencesPage() {
  const user = useAuthStore((state) => state.user);
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const today = toDateInputValueInTimezone(new Date(), timezone);
  const canWrite = userHasScreenPermission(user, "financial.entries", "write");
  const [marketplaceAccountId, setMarketplaceAccountId] = useState<string>();
  const [rows, setRows] = useState<FinancialRecurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<"" | FinancialEntryType>("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState<"" | RecurrenceStatus>("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialRecurrence | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const requestId = useRef(0);
  const { categories } = useFinancialCategories();

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchFinancialRecurrences({
        marketplaceAccountId,
        type: type || undefined,
        categoryId: categoryId || undefined,
        search: search.trim() || undefined,
      });
      if (currentRequest === requestId.current) setRows(result);
    } catch (reason) {
      if (currentRequest === requestId.current) {
        setError(reason instanceof Error ? reason.message : "Erro ao carregar recorrências");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [categoryId, marketplaceAccountId, search, type]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void refresh(), 250);
    return () => window.clearTimeout(timeout);
  }, [refresh]);

  const visibleRows = useMemo(
    () => rows.filter((recurrence) => !status || recurrenceStatus(recurrence, today) === status),
    [rows, status, today],
  );
  const metrics = useMemo(() => {
    const active = rows.filter((recurrence) => recurrence.active);
    return {
      active: active.length,
      revenue: active.filter((item) => item.type === "REVENUE").reduce((sum, item) => sum + item.amount, 0),
      expenses: active.filter((item) => item.type !== "REVENUE").reduce((sum, item) => sum + item.amount, 0),
      paused: rows.filter((recurrence) => recurrenceStatus(recurrence, today) === "PAUSED").length,
    };
  }, [rows, today]);
  const hasLocalFilters = Boolean(search || type || categoryId || status);

  async function resume(recurrence: FinancialRecurrence) {
    setActionBusy(true);
    try {
      await updateFinancialRecurrence(recurrence.id, { active: true });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao retomar recorrência");
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmAction() {
    if (!pendingAction) return;
    setActionBusy(true);
    try {
      const body = pendingAction.kind === "pause"
        ? { active: false }
        : {
            active: false,
            ...(pendingAction.recurrence.startDate.slice(0, 10) > today ? { startDate: today } : {}),
            endDate: today,
          };
      await updateFinancialRecurrence(pendingAction.recurrence.id, body);
      setPendingAction(null);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao atualizar recorrência");
    } finally {
      setActionBusy(false);
    }
  }

  function actionsFor(recurrence: FinancialRecurrence): RowAction[] {
    const currentStatus = recurrenceStatus(recurrence, today);
    const actions: RowAction[] = [
      { label: "Editar regra", icon: Edit2, onSelect: () => { setEditing(recurrence); setDrawerOpen(true); } },
    ];
    if (currentStatus === "ACTIVE") {
      actions.push({ label: "Pausar", icon: PauseCircle, onSelect: () => setPendingAction({ recurrence, kind: "pause" }) });
    }
    if (currentStatus === "PAUSED") {
      actions.push({ label: "Retomar", icon: PlayCircle, onSelect: () => void resume(recurrence), disabled: actionBusy });
    }
    if (currentStatus !== "ENDED") {
      actions.push({ label: "Encerrar", icon: CircleStop, onSelect: () => setPendingAction({ recurrence, kind: "end" }), tone: "danger" });
    }
    return actions;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarClock}
        title="Recorrências"
        description="Regras mensais que geram lançamentos sem alterar ocorrências já consolidadas."
        actions={canWrite ? (
          <Button onClick={() => { setEditing(null); setDrawerOpen(true); }}>
            <Plus className="size-4" aria-hidden="true" />Nova recorrência
          </Button>
        ) : null}
      />

      <GlobalFilterBar
        showDateFilter={false}
        scopeMode="account"
        marketplaceAccountId={marketplaceAccountId}
        allowAllAccounts
        emptyAccountLabel="Geral e todas as contas"
        onScopeChange={(accountId) => setMarketplaceAccountId(accountId)}
        isPending={loading}
      />

      <MetricStrip items={[
        { label: "Ativas", value: metrics.active.toLocaleString("pt-BR"), supporting: "regras em execução" },
        { label: "Receitas previstas", value: formatBRL(metrics.revenue), supporting: "por mês", state: "positive" },
        { label: "Despesas previstas", value: formatBRL(metrics.expenses), supporting: "por mês", state: "danger" },
        { label: "Pausadas", value: metrics.paused.toLocaleString("pt-BR"), supporting: "sem novos lançamentos", state: metrics.paused ? "attention" : "default" },
      ]} />

      <FilterToolbar>
        <ListFiltersRow
          search={{ value: search, placeholder: "Buscar descrição…", onChange: setSearch, onClear: () => setSearch("") }}
          selects={[
            { ariaLabel: "Filtrar por status", value: status, onChange: (value) => setStatus(value as "" | RecurrenceStatus), options: [{ value: "", label: "Todos os status" }, { value: "ACTIVE", label: "Ativas" }, { value: "PAUSED", label: "Pausadas" }, { value: "ENDED", label: "Encerradas" }] },
            { ariaLabel: "Filtrar por tipo", value: type, onChange: (value) => setType(value as "" | FinancialEntryType), options: [{ value: "", label: "Todos os tipos" }, ...(["REVENUE", "EXPENSE", "WITHDRAWAL", "ADJUSTMENT"] as FinancialEntryType[]).map((value) => ({ value, label: ENTRY_TYPE_LABELS[value] }))] },
            { ariaLabel: "Filtrar por categoria", value: categoryId, onChange: setCategoryId, options: [{ value: "", label: "Todas as categorias" }, ...categories.filter((category) => category.active).map((category) => ({ value: category.id, label: category.name }))] },
          ]}
          showClearAll={hasLocalFilters}
          onClearAll={() => { setSearch(""); setType(""); setCategoryId(""); setStatus(""); }}
        />
      </FilterToolbar>

      {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/8 p-4 text-sm text-destructive">{error}</p> : null}
      {loading ? <DashboardRowsLoading count={6} /> : null}
      {!loading && !error && visibleRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <CalendarClock className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-foreground">Nenhuma recorrência encontrada</p>
          <p className="mt-1 text-sm text-muted-foreground">Ajuste os filtros ou crie uma regra mensal.</p>
        </div>
      ) : null}

      {!loading && visibleRows.length > 0 ? (
        <>
          <div className={cn("hidden overflow-x-auto lg:block", dashboardTableSurfaceClassName)}>
            <table className="w-full min-w-[900px] text-sm">
              <thead><tr className={dashboardTableHeaderRowClassName}>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase">Regra</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase">Categoria</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase">Escopo</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase">Valor</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase">Agenda</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase">Status</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase">Ações</th>
              </tr></thead>
              <tbody className={dashboardTableBodyClassName}>
                {visibleRows.map((recurrence) => (
                  <tr key={recurrence.id} className={dashboardTableRowClassName}>
                    <td className="max-w-xs px-4 py-3"><p className="truncate font-medium text-foreground">{recurrence.description}</p><div className="mt-1"><TypeBadge type={recurrence.type} /></div></td>
                    <td className="px-4 py-3 text-muted-foreground">{recurrence.category.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{recurrence.marketplaceAccountId ? "Conta vinculada" : "Geral"}</td>
                    <td className={cn("px-4 py-3 font-medium text-foreground", dashboardTableNumericCellClassName)}>{formatBRL(recurrence.amount)}</td>
                    <td className="px-4 py-3 text-muted-foreground"><p>Dia {recurrence.dayOfMonth}</p><p className="mt-0.5 text-xs">Próxima: {formatDate(recurrence.nextRunAt)}</p></td>
                    <td className="px-4 py-3"><RecurrenceStatusBadge status={recurrenceStatus(recurrence, today)} /></td>
                    <td className="px-4 py-3 text-right">{canWrite ? <RowActionsMenu actions={actionsFor(recurrence)} label={`Ações de ${recurrence.description}`} /> : <span className="text-xs text-muted-foreground">Somente leitura</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 lg:hidden">
            {visibleRows.map((recurrence) => (
              <article key={recurrence.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-foreground">{recurrence.description}</p><p className="mt-1 text-xs text-muted-foreground">{recurrence.category.name} · dia {recurrence.dayOfMonth}</p></div>
                  {canWrite ? <RowActionsMenu actions={actionsFor(recurrence)} label={`Ações de ${recurrence.description}`} /> : null}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border/60 pt-3">
                  <div><p className="text-xs text-muted-foreground">Valor mensal</p><p className="mt-1 text-sm font-semibold text-foreground tabular-nums">{formatBRL(recurrence.amount)}</p></div>
                  <div className="text-right"><p className="text-xs text-muted-foreground">Status</p><div className="mt-1"><RecurrenceStatusBadge status={recurrenceStatus(recurrence, today)} /></div></div>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : null}

      <FinancialRecurrenceDrawer
        open={drawerOpen && canWrite}
        recurrence={editing}
        categories={categories}
        marketplaceAccountId={marketplaceAccountId}
        today={today}
        onClose={() => { setDrawerOpen(false); setEditing(null); }}
        onSaved={() => void refresh()}
      />
      <FinancialConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.kind === "pause" ? "Pausar recorrência?" : "Encerrar recorrência?"}
        description={pendingAction?.kind === "pause" ? "Nenhum novo lançamento será gerado até que a regra seja retomada." : "A regra será encerrada. Os lançamentos já gerados permanecerão intactos."}
        confirmLabel={pendingAction?.kind === "pause" ? "Pausar" : "Encerrar"}
        busy={actionBusy}
        onOpenChange={(open) => !open && setPendingAction(null)}
        onConfirm={() => void confirmAction()}
      />
    </div>
  );
}

function RecurrenceStatusBadge({ status }: { status: RecurrenceStatus }) {
  const labels: Record<RecurrenceStatus, string> = { ACTIVE: "Ativa", PAUSED: "Pausada", ENDED: "Encerrada" };
  return (
    <Badge variant="outline" className={cn(
      status === "ACTIVE" && "bg-success/10 text-success",
      status === "PAUSED" && "bg-warning/10 text-warning",
      status === "ENDED" && "bg-muted text-muted-foreground",
    )}>{labels[status]}</Badge>
  );
}
