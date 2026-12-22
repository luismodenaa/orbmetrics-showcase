"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { isMarketplaceAvailableForFeature } from "@/lib/marketplace-product-availability";
import {
  AlertCircle,
  Check,
  Loader2,
  Settings2,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DashboardFilterSelect } from "../../_components/dashboard-filter-select";
import {
  DashboardFilterSearchInput,
  FILTER_SEARCH_PLACEHOLDERS,
} from "../../_components/dashboard-filter-search-input";
import { matchesCampaignSearch } from "../_lib/campaign-search";
import type {
  AdsCampaignGoal,
  AdsCampaignRow,
  AdsGoalsResponse,
  CampaignHealth,
} from "@/lib/types/ads";
import { getAdsCampaignIdentity } from "@/lib/types/ads";

// ─── Types & constants ───────────────────────────────────────────────────────

type SaveState = "idle" | "saving" | "saved" | "error";
type GoalMetric = "acos" | "roas" | "tacos";
type CampaignGoalMetric = Exclude<GoalMetric, "tacos">;
type GoalTargetKey = "acosTarget" | "roasTarget" | "tacosTarget";

const HEALTH_STRIPE: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-emerald-500",
  good: "bg-sky-500",
  warning: "bg-amber-500",
  critical: "bg-destructive",
};

interface Account {
  id: string;
  marketplace: string;
  sellerName: string | null;
  externalId: string;
  isActive: boolean;
}

interface AdsGoalsDialogProps {
  campaigns: AdsCampaignRow[];
  marketplace?: string;
  marketplaceAccountId?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function goalFieldToApiKey(metric: GoalMetric): GoalTargetKey {
  if (metric === "acos") return "acosTarget";
  if (metric === "roas") return "roasTarget";
  return "tacosTarget";
}

function campaignGoalFieldToApiKey(metric: CampaignGoalMetric): "acosTarget" | "roasTarget" {
  return metric === "acos" ? "acosTarget" : "roasTarget";
}

function formatGoalInput(value: number | null): string {
  return value === null ? "" : String(value);
}

function parseGoalInput(value: string): number | null {
  const trimmed = value.trim().replace(",", ".");
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isInvalidGoalInput(rawValue: string): boolean {
  return rawValue.trim() !== "" && parseGoalInput(rawValue) === null;
}

function useFieldSaveStates() {
  const [fieldStates, setFieldStates] = useState<Record<string, SaveState>>({});

  const setFieldState = useCallback((key: string, state: SaveState) => {
    setFieldStates((prev) => ({ ...prev, [key]: state }));
    if (state === "saved" || state === "error") {
      setTimeout(() => {
        setFieldStates((prev) => {
          if (prev[key] === state) {
            const next = { ...prev };
            delete next[key];
            return next;
          }
          return prev;
        });
      }, 2000);
    }
  }, []);

  const getFieldState = useCallback(
    (key: string): SaveState => fieldStates[key] ?? "idle",
    [fieldStates],
  );

  const hasSaving = useMemo(
    () => Object.values(fieldStates).some((state) => state === "saving"),
    [fieldStates],
  );

  const clearFieldStates = useCallback(() => setFieldStates({}), []);

  return { getFieldState, setFieldState, hasSaving, clearFieldStates };
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "saving") {
    return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />;
  }
  if (state === "saved") {
    return <Check className="h-3 w-3 text-green-500" />;
  }
  if (state === "error") {
    return <AlertCircle className="h-3 w-3 text-destructive" />;
  }
  return null;
}

// ─── Main component ───────────────────────────────────────────────────────────

export function AdsGoalsDialog({
  campaigns,
  marketplace,
  marketplaceAccountId,
}: AdsGoalsDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState(marketplaceAccountId ?? "");
  const [goals, setGoals] = useState<AdsGoalsResponse | null>(null);
  const [loadingGoals, setLoadingGoals] = useState(false);
  const [accountAcos, setAccountAcos] = useState("");
  const [accountRoas, setAccountRoas] = useState("");
  const [accountTacos, setAccountTacos] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [campaignSearch, setCampaignSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { getFieldState, setFieldState, hasSaving, clearFieldStates } = useFieldSaveStates();

  useEffect(() => {
    if (!open) return;
    fetch("/api/marketplace-accounts")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: Account[]) => {
        const active = data.filter(
          (account) =>
            account.isActive &&
            isMarketplaceAvailableForFeature(account.marketplace, "productAds"),
        );
        setAccounts(active);
        if (!selectedAccountId && active.length === 1) {
          setSelectedAccountId(active[0].id);
        }
      })
      .catch(() => setAccounts([]));
  }, [open, selectedAccountId]);

  useEffect(() => {
    if (!open) {
      setCampaignSearch("");
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    setSelectedAccountId(marketplaceAccountId ?? "");
  }, [marketplaceAccountId]);

  useEffect(() => {
    if (!open || !selectedAccountId) return;
    setLoadingGoals(true);
    setError(null);
    clearFieldStates();
    fetch(`/api/ads/goals?marketplaceAccountId=${encodeURIComponent(selectedAccountId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        return (await res.json()) as AdsGoalsResponse;
      })
      .then((data) => {
        setGoals(data);
        syncAccountDrafts(data, selectedAccountId);
      })
      .catch(() => setError("Não foi possível carregar as metas."))
      .finally(() => setLoadingGoals(false));
  }, [open, selectedAccountId, clearFieldStates]);

  const visibleAccounts = useMemo(
    () =>
      marketplace
        ? accounts.filter((account) => account.marketplace === marketplace)
        : accounts,
    [accounts, marketplace],
  );

  const selectedAccount = visibleAccounts.find((account) => account.id === selectedAccountId);
  const accountGoal = goals?.accountGoals.find(
    (goal) => goal.marketplaceAccountId === selectedAccountId,
  ) ?? null;
  const campaignGoalMap = useMemo(() => {
    const map = new Map<string, AdsCampaignGoal>();
    for (const goal of goals?.campaignGoals ?? []) {
      map.set(getAdsCampaignIdentity(goal.marketplaceAccountId, goal.campaignId), goal);
    }
    return map;
  }, [goals]);
  const accountCampaigns = campaigns.filter(
    (campaign) =>
      campaign.marketplaceAccountId === selectedAccountId &&
      campaign.decisionBucket !== "paused",
  );
  const filteredAccountCampaigns = accountCampaigns.filter((campaign) =>
    matchesCampaignSearch(campaign, campaignSearch),
  );
  const canEditGoals = selectedAccountId.length > 0;

  function syncAccountDrafts(data: AdsGoalsResponse, accountId: string) {
    const nextAccountGoal = data.accountGoals.find(
      (goal) => goal.marketplaceAccountId === accountId,
    );
    setAccountAcos(formatGoalInput(nextAccountGoal?.acosTarget ?? null));
    setAccountRoas(formatGoalInput(nextAccountGoal?.roasTarget ?? null));
    setAccountTacos(formatGoalInput(nextAccountGoal?.tacosTarget ?? null));
  }

  async function reloadGoals() {
    if (!selectedAccountId) return;
    const res = await fetch(
      `/api/ads/goals?marketplaceAccountId=${encodeURIComponent(selectedAccountId)}`,
    );
    if (!res.ok) throw new Error(`${res.status}`);
    const data = (await res.json()) as AdsGoalsResponse;
    setGoals(data);
    syncAccountDrafts(data, selectedAccountId);
  }

  async function refreshAfterSave() {
    await reloadGoals();
    startTransition(() => router.refresh());
  }

  async function handleAccountFieldBlur(metric: GoalMetric, rawValue: string) {
    if (!selectedAccountId || loadingGoals) return;

    const fieldKey = `account:${metric}`;
    const apiKey = goalFieldToApiKey(metric);
    const saved = accountGoal?.[apiKey] ?? null;

    if (isInvalidGoalInput(rawValue)) {
      setFieldState(fieldKey, "error");
      return;
    }

    const parsed = parseGoalInput(rawValue);
    if (parsed === saved) return;

    setFieldState(fieldKey, "saving");
    try {
      const res = await fetch("/api/ads/goals/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplaceAccountId: selectedAccountId,
          [apiKey]: parsed,
        }),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      await refreshAfterSave();
      setFieldState(fieldKey, "saved");
    } catch {
      setFieldState(fieldKey, "error");
    }
  }

  async function deleteAccountGoal() {
    if (!selectedAccountId) return;
    setDeletingAccount(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ads/goals/account?marketplaceAccountId=${encodeURIComponent(selectedAccountId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(`${res.status}`);
      await refreshAfterSave();
    } catch {
      setError("Não foi possível remover a meta da conta.");
    } finally {
      setDeletingAccount(false);
    }
  }

  const headerStatus = loadingGoals
    ? "loading"
    : hasSaving || isPending
      ? "saving"
      : canEditGoals
        ? "saved"
        : "idle";

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Settings2 className="h-3.5 w-3.5" />
        Configurar metas
      </Button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Target className="h-4 w-4 text-primary" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-foreground">Metas de campanhas</h2>
                    <HeaderStatusBadge status={headerStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {selectedAccount
                      ? selectedAccount.sellerName ?? selectedAccount.externalId
                      : "Selecione uma conta"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                    As metas são salvas automaticamente ao sair de cada campo.
                  </p>
                </div>
              </div>
              <Button size="icon-sm" variant="ghost" onClick={() => setOpen(false)} aria-label="Fechar">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="max-h-[calc(92vh-88px)] overflow-y-auto p-4 sm:p-5">
              <div className="flex flex-col gap-4">
                <DashboardFilterSelect
                  value={selectedAccountId}
                  onChange={(value) => {
                    setSelectedAccountId(value);
                    setCampaignSearch("");
                    setGoals(null);
                    clearFieldStates();
                  }}
                  options={[
                    { value: "", label: "Selecione uma conta" },
                    ...visibleAccounts.map((account) => ({
                      value: account.id,
                      label: `${account.marketplace} · ${account.sellerName ?? account.externalId}`,
                    })),
                  ]}
                  className="w-full sm:w-72"
                  disabled={visibleAccounts.length === 0}
                  aria-label="Conta para metas de Ads"
                />

                {error && (
                  <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </div>
                )}

                {!canEditGoals ? (
                  <div className="rounded-lg border border-border bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                    Escolha uma conta para configurar metas.
                  </div>
                ) : loadingGoals ? (
                  <GoalsLoadingSkeleton />
                ) : (
                  <div className="space-y-4">
                    <section className="rounded-xl border border-border bg-muted/20 p-4">
                      <div className="mb-1 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
                            <Target className="h-3.5 w-3.5 text-primary" />
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold text-foreground">Meta da conta</h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Padrão herdado pelas campanhas sem meta própria.
                            </p>
                          </div>
                        </div>
                        {accountGoal && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={deleteAccountGoal}
                            disabled={deletingAccount}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Limpar
                          </Button>
                        )}
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <GoalField
                          label="ACOS máximo"
                          suffix="%"
                          value={accountAcos}
                          onChange={setAccountAcos}
                          onBlur={() => handleAccountFieldBlur("acos", accountAcos)}
                          saveState={getFieldState("account:acos")}
                        />
                        <GoalField
                          label="ROAS mínimo"
                          suffix="x"
                          value={accountRoas}
                          onChange={setAccountRoas}
                          onBlur={() => handleAccountFieldBlur("roas", accountRoas)}
                          saveState={getFieldState("account:roas")}
                        />
                        <GoalField
                          label="TACOS máximo"
                          suffix="%"
                          value={accountTacos}
                          onChange={setAccountTacos}
                          onBlur={() => handleAccountFieldBlur("tacos", accountTacos)}
                          saveState={getFieldState("account:tacos")}
                        />
                      </div>
                    </section>

                    <section className="space-y-3">
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-foreground">
                          Configurar por campanha
                          {accountCampaigns.length > 0
                            ? ` · ${accountCampaigns.length}`
                            : ""}
                        </h3>
                        {accountCampaigns.length > 0 ? (
                          <div className="max-w-md">
                            <DashboardFilterSearchInput
                              value={campaignSearch}
                              placeholder={FILTER_SEARCH_PLACEHOLDERS.campaign}
                              ariaLabel="Buscar campanha por nome"
                              onChange={setCampaignSearch}
                              onClear={() => setCampaignSearch("")}
                            />
                          </div>
                        ) : null}
                      </div>
                      {accountCampaigns.length === 0 ? (
                        <div className="rounded-lg border border-border bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                          Nenhuma campanha ativa para esta conta no período.
                        </div>
                      ) : filteredAccountCampaigns.length === 0 ? (
                        <div className="rounded-lg border border-border bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                          Nenhuma campanha encontrada para esta busca.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {filteredAccountCampaigns.map((campaign) => (
                            <CampaignGoalEditor
                              key={`${campaign.marketplaceAccountId}:${campaign.campaignId}`}
                              campaign={campaign}
                              goal={
                                campaignGoalMap.get(
                                  getAdsCampaignIdentity(
                                    campaign.marketplaceAccountId,
                                    campaign.campaignId,
                                  ),
                                ) ?? null
                              }
                              getFieldState={getFieldState}
                              setFieldState={setFieldState}
                              onSaved={refreshAfterSave}
                              onGlobalError={setError}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ─── Campaign editor ──────────────────────────────────────────────────────────

function CampaignGoalEditor({
  campaign,
  goal,
  getFieldState,
  setFieldState,
  onSaved,
  onGlobalError,
}: {
  campaign: AdsCampaignRow;
  goal: AdsCampaignGoal | null;
  getFieldState: (key: string) => SaveState;
  setFieldState: (key: string, state: SaveState) => void;
  onSaved: () => Promise<void>;
  onGlobalError: (message: string | null) => void;
}) {
  const [acos, setAcos] = useState(formatGoalInput(goal?.acosTarget ?? null));
  const [roas, setRoas] = useState(formatGoalInput(goal?.roasTarget ?? null));
  const [deleting, setDeleting] = useState(false);

  const stripeClass = campaign.health ? HEALTH_STRIPE[campaign.health] : "bg-border";
  const campaignKey = getAdsCampaignIdentity(
    campaign.marketplaceAccountId,
    campaign.campaignId,
  );

  useEffect(() => {
    setAcos(formatGoalInput(goal?.acosTarget ?? null));
    setRoas(formatGoalInput(goal?.roasTarget ?? null));
  }, [goal?.acosTarget, goal?.roasTarget]);

  async function handleFieldBlur(metric: CampaignGoalMetric, rawValue: string) {
    const fieldKey = `${campaignKey}:${metric}`;
    const apiKey = campaignGoalFieldToApiKey(metric);
    const saved = goal?.[apiKey] ?? null;

    if (isInvalidGoalInput(rawValue)) {
      setFieldState(fieldKey, "error");
      return;
    }

    const parsed = parseGoalInput(rawValue);
    if (parsed === saved) return;

    setFieldState(fieldKey, "saving");
    onGlobalError(null);
    try {
      const res = await fetch(
        `/api/ads/goals/campaigns/${encodeURIComponent(campaign.campaignId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            marketplaceAccountId: campaign.marketplaceAccountId,
            campaignName: campaign.campaignName,
            [apiKey]: parsed,
          }),
        },
      );
      if (!res.ok) throw new Error(`${res.status}`);
      await onSaved();
      setFieldState(fieldKey, "saved");
    } catch {
      setFieldState(fieldKey, "error");
    }
  }

  async function remove() {
    setDeleting(true);
    onGlobalError(null);
    try {
      const res = await fetch(
        `/api/ads/goals/campaigns/${encodeURIComponent(campaign.campaignId)}?marketplaceAccountId=${encodeURIComponent(campaign.marketplaceAccountId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(`${res.status}`);
      await onSaved();
    } catch {
      onGlobalError("Não foi possível remover a meta da campanha.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex overflow-hidden rounded-lg border border-border bg-card">
      <div className={cn("w-1 shrink-0", stripeClass)} />
      <div className="min-w-0 flex-1 px-4 py-3">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{campaign.campaignName}</p>
            <p className="text-xs text-muted-foreground">
              Atual: {campaign.acos.toFixed(1)}% ACOS · {campaign.roas.toFixed(2)}x ROAS
            </p>
          </div>
          {goal && (
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={remove}
              disabled={deleting}
              aria-label="Limpar meta"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <GoalField
            label="ACOS máx."
            suffix="%"
            value={acos}
            onChange={setAcos}
            onBlur={() => handleFieldBlur("acos", acos)}
            saveState={getFieldState(`${campaignKey}:acos`)}
          />
          <GoalField
            label="ROAS mín."
            suffix="x"
            value={roas}
            onChange={setRoas}
            onBlur={() => handleFieldBlur("roas", roas)}
            saveState={getFieldState(`${campaignKey}:roas`)}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Field & UI helpers ───────────────────────────────────────────────────────

function GoalField({
  label,
  suffix,
  value,
  onChange,
  onBlur,
  saveState = "idle",
  disabled = false,
}: {
  label: string;
  suffix: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  saveState?: SaveState;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between text-xs font-medium text-muted-foreground">
        {label}
        <SaveIndicator state={saveState} />
      </span>
      <div className="relative">
        <Input
          inputMode="decimal"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className={cn(
            "pr-8 transition-colors",
            "hover:border-border focus:border-ring",
            saveState === "error" && "border-destructive/50",
          )}
        />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {suffix}
        </span>
      </div>
    </label>
  );
}

function HeaderStatusBadge({
  status,
}: {
  status: "idle" | "loading" | "saving" | "saved";
}) {
  if (status === "idle") return null;

  if (status === "loading") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Carregando...
      </span>
    );
  }

  if (status === "saving") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Salvando...
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
      <Check className="h-3 w-3" />
      Salvo
    </span>
  );
}

function GoalsLoadingSkeleton() {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-muted/20 p-4">
        <Skeleton className="mb-4 h-5 w-40" />
        <Skeleton className="mb-2 h-3 w-64" />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-16 rounded-lg" />
          <Skeleton className="h-16 rounded-lg" />
          <Skeleton className="h-16 rounded-lg" />
        </div>
      </section>
      <section className="space-y-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
      </section>
    </div>
  );
}
