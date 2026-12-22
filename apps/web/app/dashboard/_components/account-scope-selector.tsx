"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Store } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import {
  persistLastScopeFilter,
  readLastScopeFilter,
  type StoredScopeFilter,
} from "@/lib/last-scope-filter";
import { cn } from "@/lib/utils";
import {
  dashboardFilterDropdownPanelClassName,
  dashboardFilterTriggerClassName,
} from "@/lib/dashboard-filter-controls";
import { DashboardFilterSelect } from "./dashboard-filter-select";

interface Account {
  id: string;
  companyId: string;
  marketplace: string;
  sellerName: string | null;
  externalId: string;
  isActive: boolean;
}

interface Company {
  id: string;
  name: string;
  marketplaceAccounts: Account[];
}

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

function marketplaceLabel(marketplace: string): string {
  return MARKETPLACE_LABELS[marketplace] ?? marketplace.replaceAll("_", " ");
}

interface AccountScopeSelectorProps {
  value: string | undefined;
  companyId?: string;
  marketplace?: string;
  allowMarketplaceFilter?: boolean;
  allowCompanyFilter?: boolean;
  allowAllAccounts?: boolean;
  emptyAccountLabel?: string;
  autoSelectSingleAccount?: boolean;
  persistScopeSelection?: boolean;
  layout?: "compact" | "toolbar";
  toolbarHasDate?: boolean;
  toolbarStandalone?: boolean;
  allowedMarketplaces?: readonly string[];
  showCompanyInAccountLabel?: boolean;
  onChange: (id: string | undefined, marketplace?: string, companyId?: string) => void;
}

function isSameScope(
  left: StoredScopeFilter,
  right: StoredScopeFilter,
): boolean {
  return (
    left.companyId === right.companyId &&
    left.marketplace === right.marketplace &&
    left.marketplaceAccountId === right.marketplaceAccountId
  );
}

function resolveAvailableScope(
  candidate: StoredScopeFilter,
  companies: Company[],
  activeAccounts: Account[],
): StoredScopeFilter {
  const selectedAccount = candidate.marketplaceAccountId
    ? activeAccounts.find(
        (account) => account.id === candidate.marketplaceAccountId,
      )
    : undefined;

  if (selectedAccount) {
    return {
      companyId: selectedAccount.companyId,
      marketplace: selectedAccount.marketplace,
      marketplaceAccountId: selectedAccount.id,
    };
  }

  const companyId =
    candidate.companyId &&
    companies.some((company) => company.id === candidate.companyId) &&
    activeAccounts.some((account) => account.companyId === candidate.companyId)
      ? candidate.companyId
      : undefined;
  const marketplace =
    candidate.marketplace &&
    activeAccounts.some(
      (account) =>
        account.marketplace === candidate.marketplace &&
        (!companyId || account.companyId === companyId),
    )
      ? candidate.marketplace
      : undefined;

  return { companyId, marketplace };
}

export function AccountScopeSelector({
  value,
  companyId,
  marketplace,
  allowMarketplaceFilter = false,
  allowCompanyFilter = true,
  allowAllAccounts = true,
  emptyAccountLabel = "Todas as contas",
  autoSelectSingleAccount = false,
  persistScopeSelection = false,
  layout = "compact",
  toolbarHasDate = true,
  toolbarStandalone = false,
  allowedMarketplaces,
  showCompanyInAccountLabel = false,
  onChange,
}: AccountScopeSelectorProps) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(false);
  const [scopeInitialized, setScopeInitialized] = useState(
    !persistScopeSelection,
  );
  const ref = useRef<HTMLDivElement>(null);
  const lastAutoSelectedAccountIdRef = useRef<string | null>(null);
  const pendingRestoredScopeRef = useRef<StoredScopeFilter | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    fetch("/api/companies", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error("Não foi possível carregar as empresas");
        return r.json();
      })
      .then((data: Company[]) => {
        if (!mounted) return;
        setCompanies(data);
        setAccounts(data.flatMap((company) => company.marketplaceAccounts ?? []));
        setLoadError(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!mounted) return;
        setLoadError(true);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const eligibleAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.isActive &&
          (!allowedMarketplaces ||
            allowedMarketplaces.includes(account.marketplace)),
      ),
    [accounts, allowedMarketplaces],
  );

  const marketplaces = useMemo(
    () =>
      Array.from(
        new Set(eligibleAccounts.map((account) => account.marketplace)),
      ).sort(),
    [eligibleAccounts],
  );

  const activeAccounts = useMemo(
    () => eligibleAccounts,
    [eligibleAccounts],
  );

  useEffect(() => {
    if (
      !persistScopeSelection ||
      scopeInitialized ||
      loading ||
      loadError
    ) {
      return;
    }

    const currentScope: StoredScopeFilter = {
      companyId,
      marketplace,
      marketplaceAccountId: value,
    };
    const hasExplicitScope = Boolean(companyId || marketplace || value);
    const candidate = hasExplicitScope
      ? currentScope
      : (readLastScopeFilter() ?? currentScope);
    const resolvedScope = resolveAvailableScope(
      candidate,
      companies,
      activeAccounts,
    );

    persistLastScopeFilter(resolvedScope);
    setScopeInitialized(true);

    if (!isSameScope(currentScope, resolvedScope)) {
      pendingRestoredScopeRef.current = resolvedScope;
      onChangeRef.current(
        resolvedScope.marketplaceAccountId,
        resolvedScope.marketplace,
        resolvedScope.companyId,
      );
    }
  }, [
    activeAccounts,
    companies,
    companyId,
    loadError,
    loading,
    marketplace,
    persistScopeSelection,
    scopeInitialized,
    value,
  ]);

  useEffect(() => {
    if (
      !persistScopeSelection ||
      !scopeInitialized ||
      loading ||
      loadError
    ) {
      return;
    }

    const currentScope: StoredScopeFilter = {
      companyId,
      marketplace,
      marketplaceAccountId: value,
    };
    const pendingScope = pendingRestoredScopeRef.current;
    if (pendingScope) {
      if (isSameScope(currentScope, pendingScope)) {
        pendingRestoredScopeRef.current = null;
        persistLastScopeFilter(currentScope);
      }
      return;
    }

    const resolvedScope = resolveAvailableScope(
      currentScope,
      companies,
      activeAccounts,
    );
    persistLastScopeFilter(resolvedScope);
    if (!isSameScope(currentScope, resolvedScope)) {
      pendingRestoredScopeRef.current = resolvedScope;
      onChangeRef.current(
        resolvedScope.marketplaceAccountId,
        resolvedScope.marketplace,
        resolvedScope.companyId,
      );
    }
  }, [
    activeAccounts,
    companies,
    companyId,
    loadError,
    loading,
    marketplace,
    persistScopeSelection,
    scopeInitialized,
    value,
  ]);

  const scopedActiveAccounts = useMemo(
    () => {
      const constrainedMarketplace =
        allowedMarketplaces?.length === 1 ? allowedMarketplaces[0] : undefined;
      const effectiveMarketplace = constrainedMarketplace ?? marketplace;
      return effectiveMarketplace
        ? activeAccounts.filter(
            (account) =>
              account.marketplace === effectiveMarketplace &&
              (!companyId || account.companyId === companyId),
          )
        : activeAccounts.filter((account) => !companyId || account.companyId === companyId);
    },
    [activeAccounts, allowedMarketplaces, companyId, marketplace],
  );

  const singleVisibleAccount =
    scopedActiveAccounts.length === 1 ? scopedActiveAccounts[0] : null;

  const emitScopeChange = useCallback(
    (
      marketplaceAccountId: string | undefined,
      marketplaceValue?: string,
      companyValue?: string,
    ) => {
      pendingRestoredScopeRef.current = null;
      if (persistScopeSelection) {
        persistLastScopeFilter({
          companyId: companyValue,
          marketplace: marketplaceValue,
          marketplaceAccountId,
        });
      }
      onChangeRef.current(
        marketplaceAccountId,
        marketplaceValue,
        companyValue,
      );
    },
    [persistScopeSelection],
  );

  useEffect(() => {
    if (!allowedMarketplaces || loading || loadError || !value) return;
    if (activeAccounts.some((account) => account.id === value)) return;
    emitScopeChange(
      undefined,
      allowedMarketplaces.length === 1 ? allowedMarketplaces[0] : undefined,
      undefined,
    );
  }, [
    activeAccounts,
    emitScopeChange,
    loadError,
    loading,
    allowedMarketplaces,
    value,
  ]);

  useEffect(() => {
    if (!scopeInitialized || pendingRestoredScopeRef.current) return;
    if (!autoSelectSingleAccount || !singleVisibleAccount) {
      lastAutoSelectedAccountIdRef.current = null;
      return;
    }

    if (value === singleVisibleAccount.id) {
      lastAutoSelectedAccountIdRef.current = singleVisibleAccount.id;
      return;
    }

    if (lastAutoSelectedAccountIdRef.current === singleVisibleAccount.id) {
      return;
    }

    lastAutoSelectedAccountIdRef.current = singleVisibleAccount.id;
    emitScopeChange(
      singleVisibleAccount.id,
      singleVisibleAccount.marketplace,
      singleVisibleAccount.companyId,
    );
  }, [
    autoSelectSingleAccount,
    emitScopeChange,
    scopeInitialized,
    singleVisibleAccount,
    value,
  ]);

  const selected = activeAccounts.find((account) => account.id === value);
  const selectedCompanyName = selected
    ? companies.find((company) => company.id === selected.companyId)?.name
    : undefined;
  const label = selected
    ? showCompanyInAccountLabel && selectedCompanyName
      ? `${selectedCompanyName} · ${selected.sellerName ?? selected.externalId}`
      : selected.sellerName ?? selected.externalId
    : emptyAccountLabel;
  const unavailableReason = loading
    ? "Carregando empresas e contas."
    : loadError
      ? "Não foi possível carregar empresas e contas. Atualize a página para tentar novamente."
      : activeAccounts.length === 0
        ? "Conecte uma conta ativa para usar este filtro."
        : undefined;
  const toolbarLayout = layout === "toolbar";
  const toolbarTriggerClassName = toolbarLayout
    ? "h-auto min-h-0 border-0 bg-transparent px-0 py-0 text-sm font-medium text-foreground shadow-none hover:bg-transparent focus-visible:ring-0"
    : undefined;

  return (
    <div
      className={cn(
        toolbarLayout
          ? "contents"
          : "flex min-w-0 max-w-full flex-wrap items-center gap-2",
      )}
    >
      {allowCompanyFilter && (
        <div
          className={cn(
            toolbarLayout &&
              "flex min-h-16 min-w-0 flex-col justify-center border-b border-border px-4 py-3 md:border-r xl:border-b-0",
          )}
        >
          {toolbarLayout ? (
            <span className="mb-1 text-xs font-medium text-muted-foreground">
              Empresa
            </span>
          ) : null}
          <DashboardFilterSelect
            aria-label="Empresa"
            value={companyId ?? ""}
            disabled={Boolean(unavailableReason)}
            disabledReason={unavailableReason}
            triggerClassName={toolbarTriggerClassName}
            className={toolbarLayout ? "block w-full" : undefined}
            onChange={(next) => {
              const nextCompanyId = next || undefined;
              const marketplaceAvailable =
                !marketplace ||
                activeAccounts.some(
                  (account) =>
                    (!nextCompanyId || account.companyId === nextCompanyId) &&
                    account.marketplace === marketplace,
                );
              emitScopeChange(
                undefined,
                marketplaceAvailable ? marketplace : undefined,
                nextCompanyId,
              );
            }}
            options={[
              { value: "", label: "Todas as empresas" },
              ...companies.map((company) => {
                const hasActiveAccount = activeAccounts.some(
                  (account) => account.companyId === company.id,
                );
                return {
                  value: company.id,
                  label: company.name,
                  disabled: !hasActiveAccount,
                  disabledReason: hasActiveAccount
                    ? undefined
                    : "Esta empresa não possui contas ativas.",
                };
              }),
            ]}
            menuMaxWidthClassName="max-w-md"
          />
        </div>
      )}

      {allowMarketplaceFilter && (
        <div
          className={cn(
            toolbarLayout &&
              "flex min-h-16 min-w-0 flex-col justify-center border-b border-border px-4 py-3 xl:border-r xl:border-b-0",
          )}
        >
          {toolbarLayout ? (
            <span className="mb-1 text-xs font-medium text-muted-foreground">
              Marketplace
            </span>
          ) : null}
          <DashboardFilterSelect
            aria-label="Marketplace"
            value={marketplace ?? ""}
            disabled={Boolean(unavailableReason)}
            disabledReason={unavailableReason}
            triggerClassName={toolbarTriggerClassName}
            className={toolbarLayout ? "block w-full" : undefined}
            onChange={(next) => {
              emitScopeChange(undefined, next || undefined, companyId);
            }}
            options={[
              { value: "", label: "Todos os marketplaces" },
              ...marketplaces.map((entry) => {
                const availableForCompany = activeAccounts.some(
                  (account) =>
                    account.marketplace === entry &&
                    (!companyId || account.companyId === companyId),
                );
                return {
                  value: entry,
                  label: marketplaceLabel(entry),
                  disabled: !availableForCompany,
                  disabledReason: availableForCompany
                    ? undefined
                    : "A empresa selecionada não possui uma conta ativa neste marketplace.",
                };
              }),
            ]}
          />
        </div>
      )}

      <div
        className={cn(
          "relative",
          toolbarLayout &&
            "flex min-h-16 min-w-0 flex-col justify-center border-b border-border px-4 py-3 md:border-r md:border-b-0 xl:border-r",
          toolbarLayout &&
            !toolbarHasDate &&
            "border-b-0 md:border-r-0 xl:border-r-0",
          toolbarLayout && toolbarStandalone && "border-b-0 md:border-r-0",
        )}
        ref={ref}
      >
        {toolbarLayout ? (
          <span className="mb-1 text-xs font-medium text-muted-foreground">
            Conta
          </span>
        ) : null}
        <Tooltip
          content={unavailableReason ?? ""}
          side="bottom"
          disabled={!unavailableReason}
        >
          <span className="inline-flex">
            <button
              type="button"
              disabled={Boolean(unavailableReason)}
              aria-expanded={open}
              aria-haspopup="listbox"
              aria-label="Conta"
              onClick={() => setOpen((v) => !v)}
              title={label}
              className={cn(
                toolbarLayout
                  ? "flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  : dashboardFilterTriggerClassName(!!value),
                !toolbarLayout && "max-w-[14rem]",
                unavailableReason && "opacity-50",
              )}
            >
              {!toolbarLayout ? <Store className="h-3.5 w-3.5 shrink-0" /> : null}
              <span className="min-w-0 truncate">{label}</span>
              <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 opacity-70" />
            </button>
          </span>
        </Tooltip>

        {open && !unavailableReason && (
          <div
            role="listbox"
            aria-label="Contas"
            className={cn(
              "absolute left-0 top-full z-50 mt-2 max-h-72 w-72 overflow-y-auto overflow-x-hidden",
              dashboardFilterDropdownPanelClassName,
            )}
          >
            {allowAllAccounts ? (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => {
                  emitScopeChange(undefined, marketplace, companyId);
                  setOpen(false);
                }}
                className={cn(
                  "cursor-pointer w-full px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted",
                  !value ? "text-primary font-semibold" : "text-muted-foreground",
                )}
              >
                {emptyAccountLabel}
              </button>
            ) : null}
            {(allowedMarketplaces ? activeAccounts : accounts).map((account) => {
              const companyName =
                companies.find((company) => company.id === account.companyId)?.name ??
                "Empresa";
              const accountLabel = allowedMarketplaces?.length === 1
                ? `${companyName} · ${account.sellerName ?? account.externalId}`
                : `${companyName} · ${marketplaceLabel(account.marketplace)} · ${account.sellerName ?? account.externalId}`;
              const accountButton = (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === account.id}
                  aria-disabled={!account.isActive || undefined}
                  onClick={() => {
                    if (!account.isActive) return;
                    emitScopeChange(
                      account.id,
                      account.marketplace,
                      account.companyId,
                    );
                    setOpen(false);
                  }}
                  className={cn(
                    "w-full whitespace-normal break-words px-3 py-2 text-left text-xs font-medium leading-snug transition-colors",
                    account.isActive
                      ? "cursor-pointer hover:bg-muted"
                      : "cursor-not-allowed opacity-45",
                    value === account.id
                      ? "text-primary font-semibold"
                      : "text-muted-foreground",
                  )}
                >
                  {accountLabel}
                </button>
              );

              return account.isActive ? (
                <div key={account.id}>{accountButton}</div>
              ) : (
                <Tooltip
                  key={account.id}
                  content="Esta conta está inativa e não pode ser usada nos filtros."
                  side="right"
                >
                  <span className="block">{accountButton}</span>
                </Tooltip>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
