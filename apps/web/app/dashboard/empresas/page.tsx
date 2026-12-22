"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MarketplaceLogo } from "@/app/dashboard/_components/marketplace-logo";
import { DashboardLoadErrorState } from "@/app/dashboard/_components/dashboard-load-error-state";
import { PageHeader } from "@/app/dashboard/_components/page-header";
import {
  fetchCompanies,
  type CompanyAccountSummary,
  type CompanySummary,
} from "@/lib/api/marketplace-resources";
import { cn } from "@/lib/utils";
import { CreateCompanyDialog } from "./_components/create-company-dialog";
import { MoveAccountDialog } from "./_components/move-account-dialog";

type CompanyAccount = CompanyAccountSummary;

const MARKETPLACE_LABEL: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
};

function accountLabel(account: CompanyAccount): string {
  return (
    account.sellerName ??
    `${MARKETPLACE_LABEL[account.marketplace] ?? account.marketplace} · ${account.externalId}`
  );
}

function accountCountLabel(count: number): string {
  return count === 1 ? "1 conta vinculada" : `${count} contas vinculadas`;
}

export default function EmpresasPage() {
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [movingAccount, setMovingAccount] = useState<CompanyAccount | null>(
    null,
  );

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchCompanies();
      setCompanies(data);
      setExpandedId((current) => {
        if (current && data.some((company) => company.id === current)) {
          return current;
        }
        return data.length === 1 ? (data[0]?.id ?? null) : current;
      });
    } catch (loadFailure) {
      setCompanies([]);
      setExpandedId(null);
      setCreateOpen(false);
      setEditingId(null);
      setMovingAccount(null);
      setLoadError(
        loadFailure instanceof Error
          ? loadFailure.message
          : "Não foi possível carregar as empresas.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  const isSingleCompany = companies.length <= 1;
  const totalAccounts = useMemo(
    () =>
      companies.reduce(
        (sum, company) => sum + company.marketplaceAccounts.length,
        0,
      ),
    [companies],
  );

  async function handleCreate(name: string): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { id?: string; message?: string }
        | null;
      if (!res.ok) {
        setError(payload?.message ?? "Não foi possível criar a empresa.");
        return false;
      }
      await loadCompanies();
      if (payload?.id) setExpandedId(payload.id);
      toast.success("Empresa criada.");
      return true;
    } catch {
      setError("Erro de conexão. Tente novamente.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleRename(companyId: string): Promise<boolean> {
    const name = editingName.trim();
    if (!name) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/companies/${companyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { message?: string }
        | null;
      if (!res.ok) {
        setError(payload?.message ?? "Não foi possível renomear a empresa.");
        return false;
      }
      await loadCompanies();
      setEditingId(null);
      toast.success("Empresa renomeada.");
      return true;
    } catch {
      setError("Erro de conexão. Tente novamente.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(company: CompanySummary) {
    if (company.marketplaceAccounts.length > 0) {
      toast.error("Mova as contas antes de excluir.");
      return;
    }
    if (companies.length <= 1) {
      toast.error("É necessário manter ao menos uma empresa.");
      return;
    }
    if (
      !window.confirm(
        `Excluir ${company.name}? Só é possível excluir empresas sem contas vinculadas.`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/companies/${company.id}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => null)) as
        | { message?: string }
        | null;
      if (!res.ok && res.status !== 204) {
        setError(payload?.message ?? "Não foi possível excluir a empresa.");
        return;
      }
      await loadCompanies();
      toast.success("Empresa excluída.");
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  async function handleMove(companyId: string): Promise<boolean> {
    if (!movingAccount) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/companies/${companyId}/accounts/${movingAccount.id}`,
        { method: "PATCH" },
      );
      if (!res.ok && res.status !== 204) {
        const payload = (await res.json().catch(() => null)) as
          | { message?: string }
          | null;
        setError(payload?.message ?? "Não foi possível mover a conta.");
        return false;
      }
      await loadCompanies();
      setExpandedId(companyId);
      toast.success("Conta movida para a empresa selecionada.");
      return true;
    } catch {
      setError("Erro de conexão. Tente novamente.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function toggleExpanded(companyId: string) {
    setExpandedId((current) => (current === companyId ? null : companyId));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Building2}
        title="Empresas"
        description="Organize contas por operação quando precisar filtrar indicadores separadamente."
        actions={
          <Button
            type="button"
            className="gap-1.5"
            disabled={loading || saving || Boolean(loadError)}
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Nova empresa
          </Button>
        }
      />

      {error && (
        <div className="rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <Card className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando empresas…
        </Card>
      ) : loadError ? (
        <DashboardLoadErrorState
          title="Não foi possível carregar as empresas"
          description="Não é seguro fazer novas alterações até recuperar a lista. Tente novamente para continuar."
          onRetry={() => void loadCompanies()}
        />
      ) : isSingleCompany ? (
        <CalmSingleCompanyState
          company={companies[0] ?? null}
          totalAccounts={totalAccounts}
          editingId={editingId}
          editingName={editingName}
          saving={saving}
          expanded={expandedId === companies[0]?.id}
          onExpand={() => {
            if (companies[0]) toggleExpanded(companies[0].id);
          }}
          onCreate={() => setCreateOpen(true)}
          onStartRename={(company) => {
            setEditingId(company.id);
            setEditingName(company.name);
          }}
          onCancelRename={() => setEditingId(null)}
          onEditingNameChange={setEditingName}
          onSaveRename={(companyId) => void handleRename(companyId)}
          onMoveAccount={setMovingAccount}
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="border-b border-border px-5 py-3">
            <p className="text-sm font-medium text-foreground">
              {companies.length} empresas · {accountCountLabel(totalAccounts)}
            </p>
          </div>
          <ul className="divide-y divide-border/60">
            {companies.map((company) => {
              const isExpanded = expandedId === company.id;
              const isEditing = editingId === company.id;
              const accountCount = company.marketplaceAccounts.length;
              const canDelete =
                accountCount === 0 && companies.length > 1 && !saving;

              return (
                <li key={company.id}>
                  <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-2">
                      <button
                        type="button"
                        className="mt-0.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded
                            ? `Recolher contas de ${company.name}`
                            : `Ver contas de ${company.name}`
                        }
                        onClick={() => toggleExpanded(company.id)}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      <div className="min-w-0">
                        {isEditing ? (
                          <Input
                            aria-label={`Novo nome de ${company.name}`}
                            value={editingName}
                            maxLength={80}
                            className="h-8 sm:max-w-72"
                            autoFocus
                            onChange={(event) =>
                              setEditingName(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                void handleRename(company.id);
                              }
                              if (event.key === "Escape") setEditingId(null);
                            }}
                          />
                        ) : (
                          <>
                            <p className="truncate text-sm font-medium text-foreground">
                              {company.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {accountCountLabel(accountCount)}
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 self-end sm:self-auto">
                      {isEditing ? (
                        <>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            disabled={saving || !editingName.trim()}
                            onClick={() => void handleRename(company.id)}
                            title="Salvar nome"
                          >
                            <Save className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() => setEditingId(null)}
                            title="Cancelar edição"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() => {
                              setEditingId(company.id);
                              setEditingName(company.name);
                            }}
                            title="Renomear empresa"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            disabled={!canDelete}
                            onClick={() => void handleDelete(company)}
                            title={
                              accountCount > 0
                                ? "Mova as contas antes de excluir"
                                : companies.length <= 1
                                  ? "É necessário manter ao menos uma empresa"
                                  : "Excluir empresa"
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <CompanyAccountsPanel
                      company={company}
                      canMove={companies.length > 1}
                      onMoveAccount={setMovingAccount}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <CreateCompanyDialog
        open={createOpen}
        saving={saving}
        onClose={() => setCreateOpen(false)}
        onCreate={handleCreate}
      />

      <MoveAccountDialog
        open={movingAccount !== null}
        saving={saving}
        accountLabel={
          movingAccount ? accountLabel(movingAccount) : "Conta selecionada"
        }
        currentCompanyId={movingAccount?.companyId ?? ""}
        companies={companies.map((company) => ({
          id: company.id,
          name: company.name,
        }))}
        onClose={() => setMovingAccount(null)}
        onMove={handleMove}
      />
    </div>
  );
}

function CalmSingleCompanyState({
  company,
  totalAccounts,
  editingId,
  editingName,
  saving,
  expanded,
  onExpand,
  onCreate,
  onStartRename,
  onCancelRename,
  onEditingNameChange,
  onSaveRename,
  onMoveAccount,
}: {
  company: CompanySummary | null;
  totalAccounts: number;
  editingId: string | null;
  editingName: string;
  saving: boolean;
  expanded: boolean;
  onExpand: () => void;
  onCreate: () => void;
  onStartRename: (company: CompanySummary) => void;
  onCancelRename: () => void;
  onEditingNameChange: (name: string) => void;
  onSaveRename: (companyId: string) => void;
  onMoveAccount: (account: CompanyAccount) => void;
}) {
  if (!company) {
    return (
      <Card className="p-6">
        <p className="text-sm text-muted-foreground">
          Nenhuma empresa encontrada. Crie a primeira para organizar suas
          contas.
        </p>
        <Button type="button" className="mt-4 gap-1.5" onClick={onCreate}>
          <Plus className="h-4 w-4" />
          Nova empresa
        </Button>
      </Card>
    );
  }

  const isEditing = editingId === company.id;

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
            <Building2 className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 space-y-1.5">
            {isEditing ? (
              <Input
                aria-label={`Novo nome de ${company.name}`}
                value={editingName}
                maxLength={80}
                className="h-9 sm:max-w-80"
                autoFocus
                onChange={(event) => onEditingNameChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSaveRename(company.id);
                  if (event.key === "Escape") onCancelRename();
                }}
              />
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold text-foreground">
                  {company.name}
                </h2>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {accountCountLabel(totalAccounts)}
                </span>
              </div>
            )}
            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
              Suas contas conectadas estão nesta empresa. Use{" "}
              <span className="font-medium text-foreground">Nova empresa</span>{" "}
              apenas se quiser analisar operações separadas.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:self-start">
          {isEditing ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={saving || !editingName.trim()}
                onClick={() => onSaveRename(company.id)}
              >
                Salvar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onCancelRename}
              >
                Cancelar
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => onStartRename(company)}
            >
              <Pencil className="h-3.5 w-3.5" />
              Renomear
            </Button>
          )}
        </div>
      </div>

      <div className="border-t border-border">
        <button
          type="button"
          className="flex w-full items-center justify-between px-5 py-3 text-left text-sm hover:bg-muted/40"
          onClick={onExpand}
          aria-expanded={expanded}
        >
          <span className="font-medium text-foreground">Contas vinculadas</span>
          {expanded ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
        {expanded && (
          <CompanyAccountsPanel
            company={company}
            canMove={false}
            onMoveAccount={onMoveAccount}
          />
        )}
      </div>
    </Card>
  );
}

function CompanyAccountsPanel({
  company,
  canMove,
  onMoveAccount,
}: {
  company: CompanySummary;
  canMove: boolean;
  onMoveAccount: (account: CompanyAccount) => void;
}) {
  if (company.marketplaceAccounts.length === 0) {
    return (
      <div className="border-t border-border/60 bg-muted/20 px-5 py-6 sm:px-12">
        <p className="text-sm text-muted-foreground">
          Nenhuma conta. Conecte em{" "}
          <Link
            href="/dashboard/marketplaces"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Canais de Venda
          </Link>{" "}
          ou mova uma conta existente.
        </p>
      </div>
    );
  }

  return (
    <ul
      className={cn(
        "divide-y divide-border/50 border-t border-border/60 bg-muted/20",
      )}
    >
      {company.marketplaceAccounts.map((account) => (
        <li
          key={account.id}
          className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-12"
        >
          <div className="flex min-w-0 items-center gap-3">
            <MarketplaceLogo marketplace={account.marketplace} size={28} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {account.sellerName ?? `Conta ${account.externalId}`}
              </p>
              <p className="text-xs text-muted-foreground">
                {MARKETPLACE_LABEL[account.marketplace] ?? account.marketplace}
                {!account.isActive ? " · inativa" : null}
              </p>
            </div>
          </div>
          {canMove ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start sm:self-auto"
              onClick={() => onMoveAccount(account)}
            >
              Mover
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
