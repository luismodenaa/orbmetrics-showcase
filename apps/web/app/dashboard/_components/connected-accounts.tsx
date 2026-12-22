"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Store,
  ShoppingBag,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Clock,
  WifiOff,
  RefreshCw,
  Trash2,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AccountScopeSelector } from "./account-scope-selector";

interface ConnectedAccount {
  id: string;
  marketplace: string;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  syncStatus: string; // pending | syncing | completed | error
  syncProgress: number;
  lastSyncAt: string | null;
  createdAt: string;
}

const MARKETPLACE_META: Record<
  string,
  {
    name: string;
    Icon: React.ElementType;
    iconBg: string;
    iconColor: string;
  }
> = {
  MERCADO_LIVRE: {
    name: "Mercado Livre",
    Icon: Store,
    iconBg: "bg-yellow-500/15",
    iconColor: "text-yellow-600 dark:text-yellow-400",
  },
  SHOPEE: {
    name: "Shopee",
    Icon: ShoppingBag,
    iconBg: "bg-orange-500/15",
    iconColor: "text-orange-500",
  },
};

function SyncStatusBadge({
  status,
  progress,
  isActive,
}: {
  status: string;
  progress: number;
  isActive: boolean;
}) {
  if (!isActive) {
    return (
      <Badge
        variant="outline"
        className="text-xs gap-1 text-muted-foreground border-muted"
      >
        <WifiOff className="w-3 h-3" />
        Desconectado
      </Badge>
    );
  }

  switch (status) {
    case "completed":
      return (
        <Badge
          variant="outline"
          className="text-xs gap-1 text-green-600 dark:text-green-400 border-green-500/30 bg-green-500/10"
        >
          <CheckCircle2 className="w-3 h-3" />
          Ativo
        </Badge>
      );
    case "syncing":
      return (
        <Badge
          variant="outline"
          className="text-xs gap-1 text-blue-600 dark:text-blue-400 border-blue-500/30 bg-blue-500/10"
        >
          <Loader2 className="w-3 h-3 animate-spin" />
          Sincronizando {progress > 0 ? `${progress}%` : ""}
        </Badge>
      );
    case "error":
      return (
        <Badge
          variant="outline"
          className="text-xs gap-1 text-destructive border-destructive/30 bg-destructive/10"
        >
          <AlertCircle className="w-3 h-3" />
          Erro
        </Badge>
      );
    default:
      return (
        <Badge
          variant="outline"
          className="text-xs gap-1 text-muted-foreground"
        >
          <Clock className="w-3 h-3" />
          Pendente
        </Badge>
      );
  }
}

function formatLastSync(lastSyncAt: string | null): string {
  if (!lastSyncAt) return "Nunca sincronizado";
  const date = new Date(lastSyncAt);
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ConnectedAccounts({
  onAddAccount,
}: {
  onAddAccount: (marketplaceId: string) => void;
}) {
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      const res = await fetch("/api/marketplace-accounts");
      if (res.status === 401) return;
      if (!res.ok) return;
      const data = await res.json();
      setAccounts(data);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  async function handleDisconnect(accountId: string, sellerName: string | null) {
    const label = sellerName ?? "esta conta";
    const confirmed = window.confirm(
      `Desconectar ${label}? O histórico de dados será mantido.`,
    );
    if (!confirmed) return;

    setDisconnecting(accountId);
    setError(null);
    try {
      const res = await fetch(`/api/marketplace-accounts/${accountId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        setError("Erro ao desconectar. Tente novamente.");
        return;
      }
      await loadAccounts();
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setDisconnecting(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
        <Loader2 className="w-4 h-4 animate-spin" />
        Carregando contas...
      </div>
    );
  }

  if (accounts.length === 0) {
    return null;
  }

  // Group by marketplace
  const grouped = accounts.reduce<Record<string, ConnectedAccount[]>>(
    (acc, account) => {
      const key = account.marketplace;
      if (!acc[key]) acc[key] = [];
      acc[key].push(account);
      return acc;
    },
    {},
  );

  return (
    <div className="mb-8">
      <h2 className="text-base font-semibold text-foreground mb-1">
        Contas conectadas
      </h2>
      <p className="text-sm text-muted-foreground mb-4">
        Gerencie suas contas ativas em cada marketplace.
      </p>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2.5 text-sm text-destructive mb-4 max-w-xl">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col gap-6">
        {Object.entries(grouped).map(([marketplace, marketplaceAccounts]) => {
          const meta = MARKETPLACE_META[marketplace] ?? {
            name: marketplace,
            Icon: Store,
            iconBg: "bg-muted",
            iconColor: "text-muted-foreground",
          };

          return (
            <div key={marketplace}>
              {/* Marketplace header with "Add account" button */}
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div
                    className={cn(
                      "w-6 h-6 rounded flex items-center justify-center",
                      meta.iconBg,
                    )}
                  >
                    <meta.Icon className={cn("w-3.5 h-3.5", meta.iconColor)} />
                  </div>
                  <span className="text-sm font-medium text-foreground">
                    {meta.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    ({marketplaceAccounts.length}{" "}
                    {marketplaceAccounts.length === 1 ? "conta" : "contas"})
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => onAddAccount(marketplace)}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar conta
                </Button>
              </div>

              {/* Account cards */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {marketplaceAccounts.map((account) => (
                  <Card
                    key={account.id}
                    className={cn(
                      "transition-opacity",
                      !account.isActive && "opacity-60",
                    )}
                  >
                    <CardHeader className="pb-2 pt-4 px-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {account.sellerName ?? account.externalId}
                          </p>
                          {account.sellerName && (
                            <p className="text-xs text-muted-foreground truncate">
                              ID: {account.externalId}
                            </p>
                          )}
                        </div>
                        <SyncStatusBadge
                          status={account.syncStatus}
                          progress={account.syncProgress}
                          isActive={account.isActive}
                        />
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 pb-4 px-4">
                      {/* Sync progress bar */}
                      {account.isActive &&
                        account.syncStatus === "syncing" &&
                        account.syncProgress > 0 && (
                          <div className="mb-3">
                            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full transition-all"
                                style={{ width: `${account.syncProgress}%` }}
                              />
                            </div>
                          </div>
                        )}

                      <p className="text-xs text-muted-foreground mb-3">
                        <RefreshCw className="inline w-3 h-3 mr-1 opacity-60" />
                        {account.isActive
                          ? formatLastSync(account.lastSyncAt)
                          : "Conta desconectada"}
                      </p>

                      {account.isActive && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 w-full"
                          disabled={disconnecting === account.id}
                          onClick={() =>
                            handleDisconnect(account.id, account.sellerName)
                          }
                        >
                          {disconnecting === account.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          Desconectar
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Filtro compacto de marketplace + conta (mesmo padrão de Análise de Vendas / Dashboard),
 * alinhado às contas exibidas em "Contas conectadas".
 */
export function ConnectedAccountScopeFilter({
  value,
  companyId,
  marketplace,
  onChange,
  className,
}: {
  value: string | undefined;
  companyId?: string;
  marketplace: string | undefined;
  onChange: (
    marketplaceAccountId: string | undefined,
    marketplace?: string,
    companyId?: string,
  ) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <AccountScopeSelector
        value={value}
        companyId={companyId}
        marketplace={marketplace}
        allowMarketplaceFilter
        onChange={onChange}
      />
    </div>
  );
}
