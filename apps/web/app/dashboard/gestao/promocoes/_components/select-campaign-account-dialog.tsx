"use client";

import { useEffect, useState } from "react";
import { Store, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountScopeSelector } from "../../../_components/account-scope-selector";
import { getAvailableMarketplacesForFeature } from "@/lib/marketplace-product-availability";

interface SelectCampaignAccountDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (marketplaceAccountId: string) => void;
}

export function SelectCampaignAccountDialog({
  open,
  onClose,
  onConfirm,
}: SelectCampaignAccountDialogProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>();

  useEffect(() => {
    if (!open) {
      setSelectedAccountId(undefined);
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="select-campaign-account-title"
        className="relative z-10 w-full max-w-md rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="flex gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Store className="size-5" />
            </div>
            <div>
              <h2
                id="select-campaign-account-title"
                className="font-semibold text-foreground"
              >
                Criar campanha em qual conta?
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Campanhas pertencem a uma conta específica do marketplace.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="px-6 py-5">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-foreground">Conta</span>
            <AccountScopeSelector
              allowCompanyFilter={false}
              allowAllAccounts={false}
              allowedMarketplaces={getAvailableMarketplacesForFeature(
                "promotions",
              )}
              emptyAccountLabel="Selecione uma conta"
              value={selectedAccountId}
              onChange={(marketplaceAccountId) =>
                setSelectedAccountId(marketplaceAccountId)
              }
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!selectedAccountId}
            onClick={() => {
              if (selectedAccountId) onConfirm(selectedAccountId);
            }}
          >
            Continuar
          </Button>
        </div>
      </div>
    </div>
  );
}
