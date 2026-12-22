"use client";

import { useEffect, useMemo, useState } from "react";
import { Edit2, FolderTree, LockKeyhole, Plus, Trash2 } from "lucide-react";
import { DashboardRowsLoading } from "../../_components/dashboard-loading-state";
import { FilterToolbar } from "../../_components/filter-toolbar";
import { ListFiltersRow } from "../../_components/list-filters-row";
import { PageHeader } from "../../_components/page-header";
import { RowActionsMenu } from "../../_components/row-actions-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createFinancialCategory, deleteFinancialCategory, updateFinancialCategory } from "@/lib/api/financial";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { FinancialCategory, FinancialCategoryType, FinancialDreGroup } from "@/lib/types/financial";
import { FinancialConfirmDialog } from "../_components/financial-confirm-dialog";
import { DRE_GROUP_LABELS, fieldControlClassName } from "../_components/financial-format";
import { useFinancialCategories } from "../_hooks/use-financial-categories";

const TYPE_LABELS: Record<FinancialCategoryType, string> = { REVENUE: "Receita", EXPENSE: "Despesa" };
const DRE_GROUPS = Object.keys(DRE_GROUP_LABELS) as FinancialDreGroup[];

export default function FinancialCategoriesPage() {
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "financial.categories", "write");
  const [search, setSearch] = useState("");
  const [type, setType] = useState<"" | FinancialCategoryType>("");
  const [status, setStatus] = useState<"" | "ACTIVE" | "INACTIVE">("");
  const [dreGroup, setDreGroup] = useState<"" | FinancialDreGroup>("");
  const [editing, setEditing] = useState<FinancialCategory | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleting, setDeleting] = useState<FinancialCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const { categories, loading, error, refresh } = useFinancialCategories();

  const rows = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase("pt-BR");
    return categories.filter((category) => {
      if (type && category.type !== type) return false;
      if (status === "ACTIVE" && !category.active) return false;
      if (status === "INACTIVE" && category.active) return false;
      if (dreGroup && category.dreGroup !== dreGroup) return false;
      if (normalized && !category.name.toLocaleLowerCase("pt-BR").includes(normalized)) return false;
      return true;
    });
  }, [categories, dreGroup, search, status, type]);

  const hasFilters = Boolean(search || type || status || dreGroup);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteFinancialCategory(deleting.id);
      setDeleting(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FolderTree}
        title="Categorias"
        description="Classificação contábil dos lançamentos e grupos usados na DRE."
        actions={canWrite ? <Button onClick={() => { setEditing(null); setDrawerOpen(true); }}><Plus className="size-4" aria-hidden="true" />Nova categoria</Button> : null}
      />

      <FilterToolbar>
        <ListFiltersRow
          search={{ value: search, placeholder: "Buscar categoria…", onChange: setSearch, onClear: () => setSearch("") }}
          selects={[
            { ariaLabel: "Filtrar por tipo", value: type, onChange: (value) => setType(value as "" | FinancialCategoryType), options: [{ value: "", label: "Todos os tipos" }, { value: "REVENUE", label: "Receitas" }, { value: "EXPENSE", label: "Despesas" }] },
            { ariaLabel: "Filtrar por status", value: status, onChange: (value) => setStatus(value as "" | "ACTIVE" | "INACTIVE"), options: [{ value: "", label: "Todos os status" }, { value: "ACTIVE", label: "Ativas" }, { value: "INACTIVE", label: "Inativas" }] },
            { ariaLabel: "Filtrar por grupo DRE", value: dreGroup, onChange: (value) => setDreGroup(value as "" | FinancialDreGroup), options: [{ value: "", label: "Todos os grupos DRE" }, ...DRE_GROUPS.map((group) => ({ value: group, label: DRE_GROUP_LABELS[group] }))] },
          ]}
          showClearAll={hasFilters}
          onClearAll={() => { setSearch(""); setType(""); setStatus(""); setDreGroup(""); }}
        />
      </FilterToolbar>

      {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/8 p-4 text-sm text-destructive">{error}</p> : null}
      {loading ? <DashboardRowsLoading count={8} /> : null}
      {!loading && !error && rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <p className="text-sm font-semibold text-foreground">Nenhuma categoria encontrada</p>
          <p className="mt-1 text-sm text-muted-foreground">Ajuste os filtros ou crie uma categoria própria.</p>
        </div>
      ) : null}

      {!loading && rows.length > 0 ? (
        <>
          <div className={cn("hidden overflow-x-auto lg:block", dashboardTableSurfaceClassName)}>
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className={dashboardTableHeaderRowClassName}>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Nome</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Tipo</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Grupo DRE</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Uso</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className={dashboardTableBodyClassName}>
                {rows.map((category) => (
                  <tr key={category.id} className={dashboardTableRowClassName}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">{category.name}</span>
                        {category.isSystem ? <span title="Categoria do sistema" className="inline-flex items-center gap-1 text-xs text-muted-foreground"><LockKeyhole className="size-3.5" aria-hidden="true" />Sistema</span> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{TYPE_LABELS[category.type]}</td>
                    <td className="px-4 py-3 text-muted-foreground">{DRE_GROUP_LABELS[category.dreGroup]}</td>
                    <td className="px-4 py-3 text-muted-foreground">{category.usageCount.toLocaleString("pt-BR")} uso(s)</td>
                    <td className="px-4 py-3"><StatusBadge active={category.active} /></td>
                    <td className="px-4 py-3 text-right">
                      {!category.isSystem && canWrite ? (
                        <RowActionsMenu actions={categoryActions(category, (value) => { setEditing(value); setDrawerOpen(true); }, setDeleting)} />
                      ) : <span className="text-xs text-muted-foreground">Somente leitura</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 lg:hidden">
            {rows.map((category) => (
              <article key={category.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{category.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{TYPE_LABELS[category.type]} · {DRE_GROUP_LABELS[category.dreGroup]}</p>
                  </div>
                  {!category.isSystem && canWrite ? <RowActionsMenu actions={categoryActions(category, (value) => { setEditing(value); setDrawerOpen(true); }, setDeleting)} /> : <LockKeyhole className="size-4 text-muted-foreground" aria-label="Categoria do sistema" />}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
                  <span className="text-xs text-muted-foreground">{category.usageCount} uso(s)</span>
                  <StatusBadge active={category.active} />
                </div>
              </article>
            ))}
          </div>
        </>
      ) : null}

      <CategoryDrawer
        open={drawerOpen && canWrite}
        category={editing}
        onClose={() => { setDrawerOpen(false); setEditing(null); }}
        onSaved={() => void refresh()}
      />
      <FinancialConfirmDialog
        open={Boolean(deleting)}
        title={deleting && deleting.usageCount > 0 ? "Desativar categoria?" : "Excluir categoria?"}
        description={deleting && deleting.usageCount > 0 ? "A categoria está em uso e será desativada. Os lançamentos existentes serão preservados." : "A categoria ainda não foi usada e será excluída definitivamente."}
        confirmLabel={deleting && deleting.usageCount > 0 ? "Desativar" : "Excluir"}
        busy={busy}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function categoryActions(category: FinancialCategory, onEdit: (value: FinancialCategory) => void, onDelete: (value: FinancialCategory) => void) {
  return [
    { label: "Editar", icon: Edit2, onSelect: () => onEdit(category) },
    { label: category.usageCount > 0 ? "Desativar" : "Excluir", icon: Trash2, onSelect: () => onDelete(category), tone: "danger" as const },
  ];
}

function StatusBadge({ active }: { active: boolean }) {
  return <Badge variant="outline" className={active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}>{active ? "Ativa" : "Inativa"}</Badge>;
}

function CategoryDrawer({
  open,
  category,
  onClose,
  onSaved,
}: {
  open: boolean;
  category: FinancialCategory | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [type, setType] = useState<FinancialCategoryType>(category?.type ?? "EXPENSE");
  const [dreGroup, setDreGroup] = useState<FinancialDreGroup>(category?.dreGroup ?? "OPERATING_EXPENSE");
  const [active, setActive] = useState(category?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? "");
    setType(category?.type ?? "EXPENSE");
    setDreGroup(category?.dreGroup ?? "OPERATING_EXPENSE");
    setActive(category?.active ?? true);
    setError(null);
  }, [category, open]);

  async function submit() {
    if (!name.trim()) { setError("Informe o nome da categoria"); return; }
    setSaving(true);
    setError(null);
    try {
      if (category) await updateFinancialCategory(category.id, { name: name.trim(), type, dreGroup, active });
      else await createFinancialCategory({ name: name.trim(), type, dreGroup, active });
      onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao salvar categoria");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      {open ? (
        <DrawerContent title={category ? "Editar categoria" : "Nova categoria"} description="Classificação usada nos lançamentos e no demonstrativo de resultado.">
          <div className="space-y-5">
            <Field label="Nome"><Input value={name} onChange={(event) => setName(event.target.value)} autoFocus /></Field>
            <Field label="Tipo"><select value={type} onChange={(event) => setType(event.target.value as FinancialCategoryType)} className={fieldControlClassName}><option value="EXPENSE">Despesa</option><option value="REVENUE">Receita</option></select></Field>
            <Field label="Grupo DRE"><select value={dreGroup} onChange={(event) => setDreGroup(event.target.value as FinancialDreGroup)} className={fieldControlClassName}>{DRE_GROUPS.map((group) => <option key={group} value={group}>{DRE_GROUP_LABELS[group]}</option>)}</select></Field>
            <label className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-background px-3 text-sm text-foreground"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="size-4 rounded border-border" />Categoria ativa</label>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2 border-t border-border pt-4"><Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button><Button onClick={() => void submit()} disabled={saving}>Salvar</Button></div>
          </div>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-1.5"><Label className="text-xs font-medium text-muted-foreground">{label}</Label>{children}</div>;
}
