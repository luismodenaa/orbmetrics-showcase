"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CookieConsentCategories } from "@/lib/cookie-consent.types";
import type { CookieConsentConfigResponse } from "@/lib/cookie-consent.types";

type ToggleKey = "analytics" | "marketing" | "preferences";

function CategoryToggle({
  pressed,
  disabled,
  onToggle,
  label,
  description,
  locked,
}: {
  pressed: boolean;
  disabled?: boolean;
  onToggle: () => void;
  label: string;
  description: string;
  locked?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {locked ? (
        <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
          Sempre ativo
        </span>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={pressed}
          aria-label={label}
          disabled={disabled}
          onClick={onToggle}
          className={cn(
            "relative h-7 w-12 shrink-0 rounded-full border transition-colors",
            pressed
              ? "border-primary bg-primary"
              : "border-border bg-muted",
            disabled && "pointer-events-none opacity-50",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 left-0.5 size-6 rounded-full bg-background shadow transition-transform",
              pressed && "translate-x-5",
            )}
          />
        </button>
      )}
    </div>
  );
}

export interface CookieConsentBannerProps {
  visible: boolean;
  preferencesOpen: boolean;
  draft: Pick<CookieConsentCategories, ToggleKey>;
  onDraftChange: (key: ToggleKey, value: boolean) => void;
  config: CookieConsentConfigResponse | null;
  saving: boolean;
  onAcceptAll: () => void;
  onSaveCustom: () => void;
  onClose: () => void;
}

export function CookieConsentBanner({
  visible,
  preferencesOpen,
  draft,
  onDraftChange,
  config,
  saving,
  onAcceptAll,
  onSaveCustom,
  onClose,
}: CookieConsentBannerProps) {
  if (!visible) return null;

  const necessary = config?.categories.find((c) => c.key === "necessary");
  const analytics = config?.categories.find((c) => c.key === "analytics");
  const marketing = config?.categories.find((c) => c.key === "marketing");
  const preferences = config?.categories.find((c) => c.key === "preferences");

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-100 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
      <div
        className="pointer-events-auto w-full max-w-4xl rounded-xl border border-border bg-card p-4 shadow-lg sm:p-5"
        role="dialog"
        aria-modal="false"
        aria-labelledby="cookie-banner-title"
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3 sm:gap-6">
            <div className="min-w-0 flex-1">
              <h2
                id="cookie-banner-title"
                className="text-sm font-semibold text-foreground sm:text-base"
              >
                Cookies na OrbMetrics
              </h2>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">
                Usamos cookies necessários, de análise e marketing. Veja a{" "}
                <Link
                  href="/politica-de-privacidade#cookies"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Política de Privacidade
                </Link>
                .
              </p>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2">
              {preferencesOpen ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Fechar preferências de cookies"
                  disabled={saving}
                  onClick={onClose}
                >
                  <X aria-hidden />
                </Button>
              ) : (
                <Button
                  type="button"
                  size="default"
                  className="min-h-11"
                  disabled={saving}
                  onClick={onAcceptAll}
                >
                  Continuar
                </Button>
              )}
            </div>
          </div>

          {preferencesOpen ? (
            <div
              id="cookie-preferences-panel"
              className="mt-4 max-h-[60vh] overflow-y-auto rounded-xl border border-border bg-muted/20 p-3 sm:p-4"
            >
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Preferências por categoria
              </p>

              <CategoryToggle
                locked
                pressed
                onToggle={() => {}}
                label={necessary?.label ?? "Cookies Necessários"}
                description={
                  necessary?.description ??
                  "Essenciais para autenticação, segurança e funcionamento básico."
                }
              />

              <CategoryToggle
                pressed={draft.analytics}
                onToggle={() => onDraftChange("analytics", !draft.analytics)}
                disabled={saving}
                label={analytics?.label ?? "Analytics"}
                description="Ajuda a entender como o site é usado e a melhorar a experiência."
              />

              <CategoryToggle
                pressed={draft.marketing}
                onToggle={() => onDraftChange("marketing", !draft.marketing)}
                disabled={saving}
                label={marketing?.label ?? "Cookies de Marketing"}
                description="Ajuda a medir visitas e resultados de campanhas."
              />

              <CategoryToggle
                pressed={draft.preferences}
                onToggle={() => onDraftChange("preferences", !draft.preferences)}
                disabled={saving}
                label={preferences?.label ?? "Cookies de Preferências"}
                description={
                  preferences?.description ??
                  "Lembram escolhas de interface que não são estritamente necessárias."
                }
              />

              <div className="mt-4 flex justify-end border-t border-border/60 pt-4">
                <Button type="button" size="default" disabled={saving} onClick={onSaveCustom}>
                  {saving ? "Salvando…" : "Salvar preferências"}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
