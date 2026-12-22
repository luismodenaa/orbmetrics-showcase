"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  PreferenceRow,
  PreferenceSaveStatus,
  PreferenceSection,
} from "./preference-row";

type Prefs = {
  promotionInviteNotificationsEnabled: boolean;
  salePushNotificationsEnabled: boolean;
  saleNotificationValue: "GROSS_AMOUNT" | "CONTRIBUTION_MARGIN";
  notificationTone: "SERIOUS" | "CASUAL";
};

const DEFAULT_PREFS: Prefs = {
  promotionInviteNotificationsEnabled: true,
  salePushNotificationsEnabled: true,
  saleNotificationValue: "GROSS_AMOUNT",
  notificationTone: "SERIOUS",
};

export function NotificationPreferencesForm() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const saveSeq = useRef(0);
  const okTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/users/me/notification-preferences");
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? "Não foi possível carregar.");
        return;
      }
      setPrefs({
        promotionInviteNotificationsEnabled:
          data.promotionInviteNotificationsEnabled !== false,
        salePushNotificationsEnabled:
          data.salePushNotificationsEnabled !== false,
        saleNotificationValue:
          data.saleNotificationValue === "CONTRIBUTION_MARGIN"
            ? "CONTRIBUTION_MARGIN"
            : "GROSS_AMOUNT",
        notificationTone:
          data.notificationTone === "CASUAL" ? "CASUAL" : "SERIOUS",
      });
    } catch {
      setError("Erro de conexão.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (okTimer.current) clearTimeout(okTimer.current);
    };
  }, [load]);

  async function persist(next: Prefs, previous: Prefs) {
    const seq = ++saveSeq.current;
    setSaving(true);
    setOk(false);
    setError(null);
    try {
      const res = await fetch("/api/users/me/notification-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          promotionInviteNotificationsEnabled:
            next.promotionInviteNotificationsEnabled,
          salePushNotificationsEnabled: next.salePushNotificationsEnabled,
          saleNotificationValue: next.saleNotificationValue,
          notificationTone: next.notificationTone,
        }),
      });
      const data = await res.json();
      if (seq !== saveSeq.current) return;
      if (!res.ok) {
        const msg = Array.isArray(data.message)
          ? data.message[0]
          : (data.message ?? "Erro ao salvar");
        setError(msg);
        setPrefs(previous);
        return;
      }
      setPrefs({
        promotionInviteNotificationsEnabled:
          data.promotionInviteNotificationsEnabled !== false,
        salePushNotificationsEnabled:
          data.salePushNotificationsEnabled !== false,
        saleNotificationValue:
          data.saleNotificationValue === "CONTRIBUTION_MARGIN"
            ? "CONTRIBUTION_MARGIN"
            : "GROSS_AMOUNT",
        notificationTone:
          data.notificationTone === "CASUAL" ? "CASUAL" : "SERIOUS",
      });
      setOk(true);
      if (okTimer.current) clearTimeout(okTimer.current);
      okTimer.current = setTimeout(() => setOk(false), 2000);
    } catch {
      if (seq !== saveSeq.current) return;
      setError("Erro de conexão.");
      setPrefs(previous);
    } finally {
      if (seq === saveSeq.current) setSaving(false);
    }
  }

  function update(patch: Partial<Prefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    void persist(next, prefs);
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Carregando alertas…
      </div>
    );
  }

  return (
    <PreferenceSection
      title="Alertas"
      description="Escolha quais avisos quer receber e o tom das mensagens."
      footer={<PreferenceSaveStatus saving={saving} ok={ok} error={error} />}
    >
      <PreferenceRow
        title="Venda confirmada"
        description="Receba um alerta no celular quando uma venda for aprovada. Disponível somente por Push."
        control={
          <Switch
            checked={prefs.salePushNotificationsEnabled}
            disabled={saving}
            onCheckedChange={(checked) =>
              update({ salePushNotificationsEnabled: checked })
            }
            aria-label="Ativar alerta de venda confirmada"
          />
        }
      />

      <div className="space-y-3 py-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">
            Valor no alerta de venda
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Escolha qual valor aparece na notificação do celular.
          </p>
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Valor no alerta de venda</legend>
          {([
            ["GROSS_AMOUNT", "Valor bruto da venda", "Valor total pago na venda."],
            [
              "CONTRIBUTION_MARGIN",
              "Margem de contribuição",
              "Resultado após taxas, frete, custo do produto e imposto. Não inclui Ads.",
            ],
          ] as const).map(([value, label, description]) => (
            <label
              key={value}
              className={cn(
                "cursor-pointer rounded-lg border p-3 text-left transition-colors focus-within:ring-2 focus-within:ring-ring/50",
                saving && "cursor-not-allowed opacity-50",
                prefs.saleNotificationValue === value
                  ? "border-primary bg-primary/10"
                  : "border-border bg-background hover:bg-muted/40",
              )}
            >
              <input
                type="radio"
                name="saleNotificationValue"
                value={value}
                checked={prefs.saleNotificationValue === value}
                disabled={saving}
                onChange={() => update({ saleNotificationValue: value })}
                className="sr-only"
              />
              <span className="text-sm font-medium text-foreground">
                {label}
              </span>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            </label>
          ))}
        </fieldset>
      </div>

      <PreferenceRow
        title="Convites de promoção"
        description="Avisos de campanhas sugeridas pelo Mercado Livre. Elas continuam disponíveis na tela de promoções."
        control={
          <Switch
            checked={prefs.promotionInviteNotificationsEnabled}
            disabled={saving}
            onCheckedChange={(checked) =>
              update({ promotionInviteNotificationsEnabled: checked })
            }
            aria-label="Ativar avisos de convites de promoção"
          />
        }
      />

      <div className="space-y-3 py-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">Tom das mensagens</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Define o estilo das notificações automáticas de venda.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["SERIOUS", "CASUAL"] as const).map((tone) => (
            <button
              key={tone}
              type="button"
              disabled={saving}
              onClick={() => update({ notificationTone: tone })}
              className={cn(
                "cursor-pointer rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
                prefs.notificationTone === tone
                  ? "border-primary bg-primary/10"
                  : "border-border bg-background hover:bg-muted/40",
              )}
            >
              <span className="text-sm font-medium text-foreground">
                {tone === "SERIOUS" ? "Sério" : "Descontraído"}
              </span>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {tone === "SERIOUS"
                  ? "Venda aprovada!"
                  : "Aí sim! Pingou mais uma venda 😎💸"}
                {" "}
                {prefs.saleNotificationValue === "GROSS_AMOUNT"
                  ? "Valor: R$ 249,90"
                  : "Margem de contribuição: R$ 61,42 (24,6%)"}
              </p>
            </button>
          ))}
        </div>
      </div>
    </PreferenceSection>
  );
}
