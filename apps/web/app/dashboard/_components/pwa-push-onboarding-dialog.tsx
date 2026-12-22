"use client";

import { useEffect } from "react";
import { BellRing, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PwaPushOnboardingDialogProps {
  open: boolean;
  enabling: boolean;
  error: string | null;
  onEnable: () => void;
  onDismiss: () => void;
}

const BENEFITS = [
  "Vendas confirmadas com Margem de Contribuição",
  "Resumos de vendas da manhã e da noite",
  "Sincronizações concluídas",
  "Marketplace desconectado ou exigindo ação",
  "Respostas e resoluções do suporte",
];

export function PwaPushOnboardingDialog({
  open,
  enabling,
  error,
  onEnable,
  onDismiss,
}: PwaPushOnboardingDialogProps) {
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !enabling) onDismiss();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [enabling, onDismiss, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Agora não"
        tabIndex={-1}
        disabled={enabling}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onDismiss}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-push-onboarding-title"
        aria-describedby="pwa-push-onboarding-description"
        className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="border-b border-border px-5 py-5 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <BellRing className="size-5" aria-hidden />
            </div>
            <div>
              <h2
                id="pwa-push-onboarding-title"
                className="text-lg font-semibold leading-tight text-foreground"
              >
                Ativar notificações neste celular?
              </h2>
              <p
                id="pwa-push-onboarding-description"
                className="mt-1.5 text-sm leading-relaxed text-muted-foreground"
              >
                Receba avisos importantes mesmo quando a OrbMetrics estiver
                fechada.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          <ul className="space-y-2.5" aria-label="Notificações disponíveis">
            {BENEFITS.map((benefit) => (
              <li
                key={benefit}
                className="flex items-center gap-2.5 text-sm text-foreground"
              >
                <CheckCircle2
                  className="size-4 shrink-0 text-primary"
                  aria-hidden
                />
                {benefit}
              </li>
            ))}
          </ul>

          <p className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            O celular exibirá a permissão do sistema depois que você tocar em
            ativar. Essa escolha poderá ser alterada depois em Configurações →
            Notificações.
          </p>

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/30 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={enabling}
            onClick={onDismiss}
          >
            Agora não
          </Button>
          <Button
            type="button"
            size="lg"
            autoFocus
            disabled={enabling}
            onClick={onEnable}
          >
            {enabling ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <BellRing className="size-4" aria-hidden />
            )}
            {enabling ? "Ativando…" : "Ativar notificações"}
          </Button>
        </div>
      </div>
    </div>
  );
}
