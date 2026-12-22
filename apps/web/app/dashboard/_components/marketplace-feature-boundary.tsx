"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Loader2, RefreshCw, Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  getFeatureAvailabilityBadge,
  getFeatureAvailabilityLabel,
  getFeatureAccountAvailabilityLabel,
  getFeatureLabel,
  getMarketplaceLabel,
  resolveMarketplaceFeatureAccess,
  sanitizeMarketplaceFeatureSearchParams,
  type MarketplaceProductFeature,
} from "@/lib/marketplace-product-availability";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";
import { PageHeader } from "./page-header";

interface IMarketplaceAccountSummary {
  id: string;
  companyId: string;
  marketplace: string;
  isActive: boolean;
}

type LoadState =
  | { status: "loading"; accounts: IMarketplaceAccountSummary[] }
  | { status: "ready"; accounts: IMarketplaceAccountSummary[] }
  | { status: "error"; accounts: IMarketplaceAccountSummary[] };

function isMarketplaceAccountSummary(
  value: unknown,
): value is IMarketplaceAccountSummary {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "companyId" in value &&
    typeof value.companyId === "string" &&
    "marketplace" in value &&
    typeof value.marketplace === "string" &&
    "isActive" in value &&
    typeof value.isActive === "boolean"
  );
}

function BoundaryLoadingState() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      Verificando contas compatíveis...
    </div>
  );
}

export function MarketplaceFeatureBoundary({
  feature,
  children,
}: {
  feature: MarketplaceProductFeature;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const [reloadKey, setReloadKey] = useState(0);
  const [isSanitizingScope, setIsSanitizingScope] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>({
    status: "loading",
    accounts: [],
  });

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    setLoadState((current) => ({
      status: "loading",
      accounts: current.accounts,
    }));
    fetch("/api/marketplace-accounts", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("marketplace_accounts_unavailable");
        const payload: unknown = await response.json();
        if (!Array.isArray(payload))
          throw new Error("invalid_marketplace_accounts");
        if (!payload.every(isMarketplaceAccountSummary)) {
          throw new Error("invalid_marketplace_accounts");
        }
        return payload;
      })
      .then((accounts) => {
        if (mounted) setLoadState({ status: "ready", accounts });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        if (mounted) setLoadState({ status: "error", accounts: [] });
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [reloadKey]);

  const access = useMemo(
    () => resolveMarketplaceFeatureAccess(loadState.accounts, feature),
    [feature, loadState.accounts],
  );

  useEffect(() => {
    if (loadState.status !== "ready" || !access.hasCompatibleAccount) {
      setIsSanitizingScope(false);
      return;
    }

    const sanitizedScope = sanitizeMarketplaceFeatureSearchParams(
      new URLSearchParams(searchParams.toString()),
      loadState.accounts,
      feature,
    );
    if (!sanitizedScope.changed) {
      setIsSanitizingScope(false);
      return;
    }

    const query = sanitizedScope.searchParams.toString();
    setIsSanitizingScope(true);
    router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
  }, [
    access.hasCompatibleAccount,
    feature,
    loadState,
    pathname,
    router,
    searchParams,
  ]);

  if (loadState.status === "loading" || isSanitizingScope) {
    return <BoundaryLoadingState />;
  }

  const featureLabel = getFeatureLabel(feature);

  if (loadState.status === "error") {
    return (
      <div className="space-y-6">
        <PageHeader
          title={featureLabel}
          description="Não foi possível verificar agora quais contas podem usar este recurso."
        />
        <Card>
          <CardContent className="flex min-h-64 flex-col items-center justify-center px-4 py-12 text-center">
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-foreground">
              Não foi possível verificar as contas
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
              A indisponibilidade não foi assumida. Tente novamente para
              carregar o recurso com o escopo correto.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-5"
              onClick={() => setReloadKey((current) => current + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (access.hasCompatibleAccount) return <>{children}</>;

  const availabilityLabel = getFeatureAvailabilityLabel(feature);
  const availabilityBadge = getFeatureAvailabilityBadge(feature);
  const availableMarketplaceLabels =
    access.allowedMarketplaces.map(getMarketplaceLabel);
  const isOwner = user?.isMember === false;
  const isSupportAccess = user?.authPurpose === "support_access";
  const showConnectAction = isOwner && !isSupportAccess;
  const plannedShopeeAds = feature === "productAds" && access.hasShopeeAccount;
  const supportMessage = isSupportAccess
    ? "O modo suporte não pode iniciar uma nova conexão."
    : "Peça ao responsável pela operação para conectar uma conta compatível.";

  return (
    <div className="space-y-6">
      <PageHeader
        title={featureLabel}
        description="Este recurso depende das capacidades disponíveis em cada marketplace."
      />
      <Card>
        <CardContent className="flex min-h-72 flex-col items-center justify-center px-4 py-12 text-center">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          {availabilityBadge && availabilityLabel ? (
            <Badge
              variant="outline"
              className="mb-3 border-primary/25 bg-primary/8 text-primary"
            >
              {availabilityBadge} · {availabilityLabel}
            </Badge>
          ) : null}
          <h2 className="text-base font-semibold text-foreground">
            {getFeatureAccountAvailabilityLabel(feature)}
          </h2>
          <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">
            {access.hasShopeeAccount
              ? `Sua conta Shopee continua disponível para pedidos e produtos. Para usar ${featureLabel.toLocaleLowerCase("pt-BR")}, conecte uma conta compatível.`
              : `Conecte uma conta de ${availableMarketplaceLabels.join(" ou ")} para usar este recurso.`}
          </p>
          {plannedShopeeAds ? (
            <p className="mt-2 text-xs font-medium text-muted-foreground">
              Shopee Ads está planejado, ainda sem data de lançamento.
            </p>
          ) : null}
          {showConnectAction ? (
            <Link
              href="/dashboard/marketplaces"
              className={cn(buttonVariants(), "mt-5")}
            >
              Conectar Mercado Livre
            </Link>
          ) : (
            <p className="mt-5 text-xs text-muted-foreground">
              {supportMessage}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
