"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/store/auth.store";
import {
  disableWebPush,
  enableWebPush,
  reconcileWebPush,
  type PushClientSnapshot,
} from "@/lib/web-push-client";
import { cn } from "@/lib/utils";

export function WebPushPreferencesCard() {
  const user = useAuthStore((state) => state.user);
  const [snapshot, setSnapshot] = useState<PushClientSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user || user.isMember) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setSnapshot(await reconcileWebPush(user.id, { forceHeartbeat: true }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao consultar o push.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(action: "enable" | "disable") {
    if (!user || user.isMember) return;
    setChanging(true);
    setError(null);
    try {
      setSnapshot(
        action === "enable"
          ? await enableWebPush(user.id)
          : await disableWebPush(user.id),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível alterar o push.");
    } finally {
      setChanging(false);
    }
  }

  const copy = resolveStateCopy(snapshot, Boolean(user?.isMember));
  const active = snapshot?.state === "active";
  const blocked = [
    "unsupported",
    "server-disabled",
    "ios-install-required",
    "denied",
  ].includes(snapshot?.state ?? "");

  return (
    <section
      className={cn(
        "rounded-xl border p-4",
        active
          ? "border-primary/20 bg-primary/5"
          : "border-border bg-muted/40",
      )}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <div
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg",
              active
                ? "bg-primary/15 text-primary"
                : "bg-background text-muted-foreground",
            )}
          >
            <Smartphone className="size-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-foreground">
              Notificações neste dispositivo
            </p>
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Verificando…
              </div>
            ) : (
              <>
                <p className="text-sm text-foreground">{copy.title}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {copy.description}
                </p>
              </>
            )}
            {error ? (
              <p className="text-sm text-destructive">{error}</p>
            ) : null}
          </div>
        </div>

        {!loading ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            {active ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!user || changing}
                onClick={() => void change("disable")}
              >
                {changing && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                Desativar
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={!user || user.isMember || blocked || changing}
                onClick={() => void change("enable")}
              >
                {changing && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                Ativar
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void load()}
            >
              Verificar novamente
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function resolveStateCopy(
  snapshot: PushClientSnapshot | null,
  isMember: boolean,
): { title: string; description: string } {
  if (isMember) {
    return {
      title: "Disponível para o dono da conta",
      description:
        "Nesta primeira versão, as notificações automáticas ficam vinculadas ao dono da conta.",
    };
  }
  if (!snapshot) {
    return { title: "Status indisponível", description: "Tente verificar novamente." };
  }
  const copies: Partial<Record<PushClientSnapshot["state"], {
    title: string;
    description: string;
  }>> = {
    active: {
      title: "Push ativo neste dispositivo",
      description:
        "Este aparelho pode receber sincronizações, alertas de marketplace e atualizações do suporte.",
    },
    "ios-install-required": {
      title: "Adicione a OrbMetrics à Tela de Início",
      description:
        "No iPhone/iPad, use Compartilhar → Adicionar à Tela de Início e ative o push dentro do app instalado.",
    },
    denied: {
      title: "Permissão bloqueada no sistema",
      description:
        "Reative a permissão nos ajustes do navegador ou do sistema e verifique novamente.",
    },
    unsupported: {
      title: "Navegador sem suporte",
      description: "Este navegador ou modo de navegação não oferece Web Push.",
    },
    "server-disabled": {
      title: "Push temporariamente indisponível",
      description: "O recurso ainda não foi habilitado na infraestrutura.",
    },
    inactive: {
      title: "Push desativado neste dispositivo",
      description: "Você pode ativar novamente quando quiser.",
    },
  };
  return copies[snapshot.state] ?? {
    title: "Push ainda não ativado",
    description: "Ative para receber as notificações importantes desta entrega.",
  };
}
