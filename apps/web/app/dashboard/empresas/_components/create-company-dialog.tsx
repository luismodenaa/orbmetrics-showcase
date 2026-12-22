"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Building2, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface CreateCompanyDialogProps {
  open: boolean;
  saving: boolean;
  onClose: () => void;
  onCreate: (name: string) => Promise<boolean>;
}

export function CreateCompanyDialog({
  open,
  saving,
  onClose,
  onCreate,
}: CreateCompanyDialogProps) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) {
      setName("");
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, saving]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const ok = await onCreate(trimmed);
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
        aria-labelledby="create-company-title"
        className="relative z-10 w-full max-w-md rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="flex gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="size-5" />
            </div>
            <div>
              <h2
                id="create-company-title"
                className="font-semibold text-foreground"
              >
                Nova empresa
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Use um nome que identifique a operação (marca, CNPJ ou loja).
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
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-foreground">
                Nome da empresa
              </span>
              <Input
                autoFocus
                value={name}
                maxLength={80}
                placeholder="Ex.: Loja Centro"
                disabled={saving}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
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
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Criar empresa
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
