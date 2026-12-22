"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Copy, Loader2, Store } from "lucide-react";
import { PageHeader } from "../../../../_components/page-header";
import { AccountScopeSelector } from "../../../../_components/account-scope-selector";
import { DuplicateDrawer } from "../../_components/duplicate-drawer";
import { canDuplicatePromotion } from "../../_lib/promotion-business-rules";
import { marketplaceLabelFromCode } from "../../_lib/promotion-routes";
import type {
  EnqueuedPromotionMutation,
  Promotion,
  PromotionWithItems,
} from "@/lib/types/promotions";
import { userHasScreenPermission } from "@/lib/permissions";
import {
  getAvailableMarketplacesForFeature,
  isMarketplaceAvailableForFeature,
} from "@/lib/marketplace-product-availability";
import { useAuthStore } from "@/store/auth.store";

interface ConnectedAccount {
  id: string;
  marketplace: string;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  syncStatus: string;
}

async function fetchAccounts(): Promise<ConnectedAccount[]> {
  const res = await fetch("/api/marketplace-accounts", { cache: "no-store" });
  if (!res.ok) return [];
  return res.json();
}

function buildPromotionsUrl(accountId?: string) {
  return `/dashboard/gestao/promocoes${accountId ? `?accountId=${accountId}` : ""}`;
}

function buildPromotionUrl(promotionId: string, accountId?: string) {
  return `/dashboard/gestao/promocoes/${promotionId}${accountId ? `?accountId=${accountId}` : ""}`;
}

type DuplicateEntrySource = "list" | "detail";

function buildDuplicateUrl(
  promotionId: string,
  accountId: string,
  from: DuplicateEntrySource,
) {
  const params = new URLSearchParams({ accountId, from });
  return `/dashboard/gestao/promocoes/${promotionId}/duplicar?${params.toString()}`;
}

export default function DuplicarPromocaoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: promotionId } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "management.promotions", "write");
  const canEditCosts = userHasScreenPermission(user, "products.catalog", "write");
  const requestedAccountId = searchParams.get("accountId") ?? "";
  const entrySource: DuplicateEntrySource =
    searchParams.get("from") === "list" ? "list" : "detail";
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [source, setSource] = useState<Promotion | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchAccounts()
      .then((data) => {
        if (cancelled) return;
        const active = data.filter(
          (account) =>
            account.isActive &&
            isMarketplaceAvailableForFeature(account.marketplace, "promotions"),
        );
        setAccounts(active);
        const requested = active.find(
          (account) => account.id === requestedAccountId,
        );
        setSelectedAccountId(requested?.id ?? active[0]?.id ?? "");
      })
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [requestedAccountId]);

  const loadSource = useCallback(async () => {
    if (!selectedAccountId) return;
    setLoadingSource(true);
    setSourceError(null);
    try {
      const res = await fetch(
        `/api/promotions/${promotionId}?accountId=${selectedAccountId}`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setSource(null);
        setSourceError("Não foi possível carregar a campanha de origem.");
        return;
      }
      const data: PromotionWithItems = await res.json();
      setSource(data.promotion);
    } catch {
      setSource(null);
      setSourceError("Erro de conexão ao carregar a campanha de origem.");
    } finally {
      setLoadingSource(false);
    }
  }, [promotionId, selectedAccountId]);

  useEffect(() => {
    loadSource();
  }, [loadSource]);

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === selectedAccountId),
    [accounts, selectedAccountId],
  );
  const marketplaceLabel = selectedAccount
    ? marketplaceLabelFromCode(selectedAccount.marketplace)
    : "Mercado Livre";
  const canDuplicate = source ? canDuplicatePromotion(source) : false;

  function handleAccountChange(accountId?: string) {
    if (!accountId) return;
    setSelectedAccountId(accountId);
    router.replace(buildDuplicateUrl(promotionId, accountId, entrySource));
  }

  function closePage() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }

    router.push(
      entrySource === "list"
        ? buildPromotionsUrl(selectedAccountId)
        : buildPromotionUrl(promotionId, selectedAccountId),
    );
  }

  function finishFlow(result: EnqueuedPromotionMutation) {
    const params = new URLSearchParams({
      accountId: selectedAccountId,
      processamento: result.requestId,
    });
    router.push(`/dashboard/gestao/promocoes?${params.toString()}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={closePage}
          className="mt-1 shrink-0 cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <PageHeader
            icon={Copy}
            title="Duplicar campanha"
            description={
              source
                ? `Copie ${source.name} para uma nova campanha com revisão completa de itens e preços.`
                : "Copie uma campanha existente revisando itens, preços e margem com mais espaço."
            }
            actions={
              <AccountScopeSelector
                allowCompanyFilter={false}
                allowedMarketplaces={getAvailableMarketplacesForFeature(
                  "promotions",
                )}
                value={selectedAccountId || undefined}
                onChange={handleAccountChange}
              />
            }
          />
        </div>
      </div>

      {loadingAccounts || loadingSource ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando campanha...
        </div>
      ) : !canWrite ? (
        <div className="rounded-xl border border-border/60 bg-muted/20 px-4 py-8 text-center">
          <p className="text-sm font-semibold text-foreground">
            Sem permissão para duplicar campanha
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Solicite acesso de escrita em promoções para continuar.
          </p>
        </div>
      ) : accounts.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
            <Store className="h-5 w-5 text-muted-foreground" />
          </div>
          <p className="mb-1 text-sm font-semibold text-foreground">
            Nenhuma conta conectada
          </p>
          <p className="max-w-xs text-xs text-muted-foreground">
            Conecte uma conta de marketplace para duplicar campanhas.
          </p>
        </div>
      ) : sourceError ? (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{sourceError}</span>
        </div>
      ) : source && !canDuplicate ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-3 text-sm text-amber-700 dark:text-amber-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Essa campanha não está disponível para duplicação.</span>
        </div>
      ) : source && selectedAccountId ? (
        <DuplicateDrawer
          key={`${selectedAccountId}:${promotionId}`}
          source={source}
          accountId={selectedAccountId}
          marketplace={selectedAccount?.marketplace ?? "MERCADO_LIVRE"}
          marketplaceLabel={marketplaceLabel}
          presentation="page"
          canEditCosts={canEditCosts}
          onClose={closePage}
          onSuccess={finishFlow}
        />
      ) : null}
    </div>
  );
}
