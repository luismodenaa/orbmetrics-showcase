"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, MoonStar, Sunrise } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  SALES_DIGEST_EVENING_DEFAULT,
  SALES_DIGEST_EVENING_TIME_OPTIONS,
  SALES_DIGEST_MORNING_DEFAULT,
  SALES_DIGEST_MORNING_TIME_OPTIONS,
  normalizeEveningDigestTime,
  normalizeMorningDigestTime,
} from "@/lib/sales-digest-time";
import {
  PreferenceRow,
  PreferenceSaveStatus,
  PreferenceSection,
} from "./preference-row";

type Prefs = {
  salesDigestMorningEnabled: boolean;
  salesDigestEveningEnabled: boolean;
  salesDigestMorningLocalTime: string;
  salesDigestEveningLocalTime: string;
  salesDigestMorningEmailEnabled: boolean;
  salesDigestMorningPushEnabled: boolean;
  salesDigestEveningEmailEnabled: boolean;
  salesDigestEveningPushEnabled: boolean;
};

const DEFAULT_PREFS: Prefs = {
  salesDigestMorningEnabled: true,
  salesDigestEveningEnabled: true,
  salesDigestMorningLocalTime: SALES_DIGEST_MORNING_DEFAULT,
  salesDigestEveningLocalTime: SALES_DIGEST_EVENING_DEFAULT,
  salesDigestMorningEmailEnabled: true,
  salesDigestMorningPushEnabled: true,
  salesDigestEveningEmailEnabled: true,
  salesDigestEveningPushEnabled: true,
};

export function SalesDigestPreferencesForm() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const saveSeq = useRef(0);
  const okTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectClassName = cn(
    "h-8 w-full max-w-[220px] min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none",
    "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 md:text-sm",
    "dark:bg-input/30 dark:disabled:bg-input/80",
  );

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/users/me/sales-digest");
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? "Não foi possível carregar.");
        return;
      }
      setPrefs({
        salesDigestMorningEnabled: !!data.salesDigestMorningEnabled,
        salesDigestEveningEnabled: !!data.salesDigestEveningEnabled,
        salesDigestMorningLocalTime: normalizeMorningDigestTime(
          data.salesDigestMorningLocalTime,
        ),
        salesDigestEveningLocalTime: normalizeEveningDigestTime(
          data.salesDigestEveningLocalTime,
        ),
        salesDigestMorningEmailEnabled:
          data.salesDigestMorningEmailEnabled !== false,
        salesDigestMorningPushEnabled:
          data.salesDigestMorningPushEnabled !== false,
        salesDigestEveningEmailEnabled:
          data.salesDigestEveningEmailEnabled !== false,
        salesDigestEveningPushEnabled:
          data.salesDigestEveningPushEnabled !== false,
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

  function validateChannels(next: Prefs): string | null {
    if (
      next.salesDigestMorningEnabled &&
      !next.salesDigestMorningEmailEnabled &&
      !next.salesDigestMorningPushEnabled
    ) {
      return "Escolha ao menos um canal para o resumo da manhã.";
    }
    if (
      next.salesDigestEveningEnabled &&
      !next.salesDigestEveningEmailEnabled &&
      !next.salesDigestEveningPushEnabled
    ) {
      return "Escolha ao menos um canal para o resumo da noite.";
    }
    return null;
  }

  async function persist(next: Prefs) {
    const channelError = validateChannels(next);
    if (channelError) {
      setError(channelError);
      setOk(false);
      return;
    }

    const seq = ++saveSeq.current;
    setSaving(true);
    setOk(false);
    setError(null);
    try {
      const res = await fetch("/api/users/me/sales-digest", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salesDigestMorningEnabled: next.salesDigestMorningEnabled,
          salesDigestEveningEnabled: next.salesDigestEveningEnabled,
          salesDigestMorningLocalTime: next.salesDigestMorningLocalTime,
          salesDigestEveningLocalTime: next.salesDigestEveningLocalTime,
          salesDigestMorningEmailEnabled: next.salesDigestMorningEmailEnabled,
          salesDigestMorningPushEnabled: next.salesDigestMorningPushEnabled,
          salesDigestEveningEmailEnabled: next.salesDigestEveningEmailEnabled,
          salesDigestEveningPushEnabled: next.salesDigestEveningPushEnabled,
        }),
      });
      const data = await res.json();
      if (seq !== saveSeq.current) return;
      if (!res.ok) {
        const msg = Array.isArray(data.message)
          ? data.message[0]
          : (data.message ?? "Erro ao salvar");
        setError(msg);
        return;
      }
      setPrefs({
        salesDigestMorningEnabled: !!data.salesDigestMorningEnabled,
        salesDigestEveningEnabled: !!data.salesDigestEveningEnabled,
        salesDigestMorningLocalTime: normalizeMorningDigestTime(
          data.salesDigestMorningLocalTime,
        ),
        salesDigestEveningLocalTime: normalizeEveningDigestTime(
          data.salesDigestEveningLocalTime,
        ),
        salesDigestMorningEmailEnabled:
          data.salesDigestMorningEmailEnabled !== false,
        salesDigestMorningPushEnabled:
          data.salesDigestMorningPushEnabled !== false,
        salesDigestEveningEmailEnabled:
          data.salesDigestEveningEmailEnabled !== false,
        salesDigestEveningPushEnabled:
          data.salesDigestEveningPushEnabled !== false,
      });
      setOk(true);
      if (okTimer.current) clearTimeout(okTimer.current);
      okTimer.current = setTimeout(() => setOk(false), 2000);
    } catch {
      if (seq !== saveSeq.current) return;
      setError("Erro de conexão.");
    } finally {
      if (seq === saveSeq.current) setSaving(false);
    }
  }

  function update(patch: Partial<Prefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    void persist(next);
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Carregando resumos…
      </div>
    );
  }

  return (
    <PreferenceSection
      title="Resumos diários"
      description="Receba um panorama das vendas por e-mail, push ou pelos dois. O envio pode ocorrer alguns minutos depois do horário escolhido."
      footer={<PreferenceSaveStatus saving={saving} ok={ok} error={error} />}
    >
      <PreferenceRow
        title="Resumo da manhã"
        description="Resultado de ontem, com vendas, pedidos e comparação com o dia anterior."
        control={
          <Switch
            checked={prefs.salesDigestMorningEnabled}
            disabled={saving}
            onCheckedChange={(checked) =>
              update({ salesDigestMorningEnabled: checked })
            }
            aria-label="Ativar resumo da manhã"
          />
        }
      >
        {prefs.salesDigestMorningEnabled ? (
          <DigestDetails
            icon={<Sunrise className="size-3.5" />}
            timeId="morningTime"
            timeLabel="Enviar às"
            timeHint="Entre 5h e 12h"
            timeValue={prefs.salesDigestMorningLocalTime}
            timeOptions={SALES_DIGEST_MORNING_TIME_OPTIONS}
            selectClassName={selectClassName}
            disabled={saving}
            onTimeChange={(value) =>
              update({ salesDigestMorningLocalTime: value })
            }
            emailId="morningEmail"
            emailChecked={prefs.salesDigestMorningEmailEnabled}
            onEmailChange={(checked) =>
              update({ salesDigestMorningEmailEnabled: checked })
            }
            pushId="morningPush"
            pushChecked={prefs.salesDigestMorningPushEnabled}
            onPushChange={(checked) =>
              update({ salesDigestMorningPushEnabled: checked })
            }
          />
        ) : null}
      </PreferenceRow>

      <PreferenceRow
        title="Resumo da noite"
        description="Parcial do dia de hoje até o horário que você escolher."
        control={
          <Switch
            checked={prefs.salesDigestEveningEnabled}
            disabled={saving}
            onCheckedChange={(checked) =>
              update({ salesDigestEveningEnabled: checked })
            }
            aria-label="Ativar resumo da noite"
          />
        }
      >
        {prefs.salesDigestEveningEnabled ? (
          <DigestDetails
            icon={<MoonStar className="size-3.5" />}
            timeId="eveningTime"
            timeLabel="Enviar às"
            timeHint="Entre 17h e 23h"
            timeValue={prefs.salesDigestEveningLocalTime}
            timeOptions={SALES_DIGEST_EVENING_TIME_OPTIONS}
            selectClassName={selectClassName}
            disabled={saving}
            onTimeChange={(value) =>
              update({ salesDigestEveningLocalTime: value })
            }
            emailId="eveningEmail"
            emailChecked={prefs.salesDigestEveningEmailEnabled}
            onEmailChange={(checked) =>
              update({ salesDigestEveningEmailEnabled: checked })
            }
            pushId="eveningPush"
            pushChecked={prefs.salesDigestEveningPushEnabled}
            onPushChange={(checked) =>
              update({ salesDigestEveningPushEnabled: checked })
            }
          />
        ) : null}
      </PreferenceRow>
    </PreferenceSection>
  );
}

function DigestDetails({
  icon,
  timeId,
  timeLabel,
  timeHint,
  timeValue,
  timeOptions,
  selectClassName,
  disabled,
  onTimeChange,
  emailId,
  emailChecked,
  onEmailChange,
  pushId,
  pushChecked,
  onPushChange,
}: {
  icon: ReactNode;
  timeId: string;
  timeLabel: string;
  timeHint: string;
  timeValue: string;
  timeOptions: ReadonlyArray<{ value: string; label: string }>;
  selectClassName: string;
  disabled: boolean;
  onTimeChange: (value: string) => void;
  emailId: string;
  emailChecked: boolean;
  onEmailChange: (checked: boolean) => void;
  pushId: string;
  pushChecked: boolean;
  onPushChange: (checked: boolean) => void;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
      <div className="space-y-1.5">
        <Label htmlFor={timeId} className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{icon}</span>
          {timeLabel}
        </Label>
        <select
          id={timeId}
          className={selectClassName}
          value={timeValue}
          disabled={disabled}
          onChange={(event) => onTimeChange(event.target.value)}
        >
          {timeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">{timeHint}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ChannelChip
          id={emailId}
          label="E-mail"
          checked={emailChecked}
          disabled={disabled}
          onChange={onEmailChange}
        />
        <ChannelChip
          id={pushId}
          label="Push"
          checked={pushChecked}
          disabled={disabled}
          onChange={onPushChange}
        />
      </div>
    </div>
  );
}

function ChannelChip({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
        checked
          ? "border-primary/30 bg-primary/10 text-foreground"
          : "border-border bg-background text-muted-foreground",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <Switch
        id={id}
        size="sm"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      {label}
    </label>
  );
}
