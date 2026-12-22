"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Store, Tag } from "lucide-react";
import { PageHeader } from "../../../_components/page-header";
import { AccountScopeSelector } from "../../../_components/account-scope-selector";
import { CreateCampaignDrawer } from "../_components/create-campaign-drawer";
import { marketplaceLabelFromCode } from "../_lib/promotion-routes";
import { userHasScreenPermission } from "@/lib/permissions";
import {
  getAvailableMarketplacesForFeature,
  isMarketplaceAvailableForFeature,
} from "@/lib/marketplace-product-availability";
import type { EnqueuedPromotionMutation } from "@/lib/types/promotions";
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

export default function NovaPromocaoPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "management.promotions", "write");
  const canEditCosts = userHasScreenPermission(user, "products.catalog", "write");
  const requestedAccountId = searchParams.get("accountId") ?? "";
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [loadingAccounts, setLoadingAccounts] = useState(true);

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

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === selectedAccountId),
    [accounts, selectedAccountId],
  );
  const marketplaceLabel = selectedAccount
    ? marketplaceLabelFromCode(selectedAccount.marketplace)
    : "Mercado Livre";

  function handleAccountChange(accountId?: string) {
    if (!accountId) return;
    setSelectedAccountId(accountId);
    router.replace(`/dashboard/gestao/promocoes/nova?accountId=${accountId}`);
  }

  function closePage() {
    router.push(buildPromotionsUrl(selectedAccountId));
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
            icon={Tag}
            title="Nova campanha"
            description="Crie a campanha em uma tela dedicada para revisar itens, preços e margem com mais espaço."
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

      {loadingAccounts ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando contas...
        </div>
      ) : !canWrite ? (
        <div className="rounded-xl border border-border/60 bg-muted/20 px-4 py-8 text-center">
          <p className="text-sm font-semibold text-foreground">
            Sem permissão para criar campanha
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
            Conecte uma conta de marketplace para criar campanhas.
          </p>
        </div>
      ) : selectedAccountId ? (
        <CreateCampaignDrawer
          key={selectedAccountId}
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
