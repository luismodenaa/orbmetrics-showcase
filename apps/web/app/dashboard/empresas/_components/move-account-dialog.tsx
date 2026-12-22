"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRightLeft, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface MoveAccountCompanyOption {
  id: string;
  name: string;
}

interface MoveAccountDialogProps {
  open: boolean;
  saving: boolean;
  accountLabel: string;
  currentCompanyId: string;
  companies: MoveAccountCompanyOption[];
  onClose: () => void;
  onMove: (companyId: string) => Promise<boolean>;
}

export function MoveAccountDialog({
  open,
  saving,
  accountLabel,
  currentCompanyId,
  companies,
  onClose,
  onMove,
}: MoveAccountDialogProps) {
  const destinations = useMemo(
    () => companies.filter((company) => company.id !== currentCompanyId),
    [companies, currentCompanyId],
  );
  const [targetCompanyId, setTargetCompanyId] = useState("");

  useEffect(() => {
    if (!open) return;
    setTargetCompanyId(destinations[0]?.id ?? "");
  }, [open, destinations]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, saving]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!targetCompanyId) return;
    const ok = await onMove(targetCompanyId);
    if (ok) onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        disabled={saving}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-account-title"
        className="relative z-10 w-full max-w-md rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="flex gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ArrowRightLeft className="size-5" />
            </div>
            <div>
              <h2
                id="move-account-title"
                className="font-semibold text-foreground"
              >
                Mover conta para…
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {accountLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="px-6 py-5">
            {destinations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Crie outra empresa antes de mover esta conta.
              </p>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">
                  Empresa de destino
                </span>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={targetCompanyId}
                  disabled={saving}
                  onChange={(event) => setTargetCompanyId(event.target.value)}
                >
                  {destinations.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving || !targetCompanyId || destinations.length === 0}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Mover conta
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
