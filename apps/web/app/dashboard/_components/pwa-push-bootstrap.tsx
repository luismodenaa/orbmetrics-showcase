"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth.store";
import {
  dismissWebPushOnboarding,
  enableWebPush,
  reconcileWebPush,
  registerPushServiceWorker,
  shouldOfferWebPushOnboarding,
} from "@/lib/web-push-client";
import { PwaPushOnboardingDialog } from "./pwa-push-onboarding-dialog";

export function PwaPushBootstrap() {
  const user = useAuthStore((state) => state.user);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.isMember) {
      setDialogOpen(false);
      return;
    }

    let cancelled = false;
    void registerPushServiceWorker()
      .catch(() => undefined)
      .then(() => reconcileWebPush(user.id))
      .then((snapshot) => {
        if (
          !cancelled &&
          shouldOfferWebPushOnboarding(user.id, snapshot)
        ) {
          setDialogOpen(true);
        }
      })
      .catch(() => {
        // Best-effort: a tela de Configurações exibe falhas acionáveis.
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const dismiss = useCallback(() => {
    if (!user || enabling) return;
    dismissWebPushOnboarding(user.id);
    setError(null);
    setDialogOpen(false);
  }, [enabling, user]);

  const enable = useCallback(async () => {
    if (!user || user.isMember || enabling) return;
    setEnabling(true);
    setError(null);
    try {
      const snapshot = await enableWebPush(user.id);
      if (snapshot.state === "active") {
        setDialogOpen(false);
        return;
      }
      if (snapshot.state === "denied") {
        setError(
          "A permissão foi bloqueada pelo celular. Você poderá reativá-la nos ajustes do sistema e verificar novamente em Configurações → Notificações.",
        );
        return;
      }
      setError(
        "A notificação não foi ativada neste dispositivo. Você pode tentar novamente ou configurar depois em Configurações → Notificações.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível ativar as notificações.",
      );
    } finally {
      setEnabling(false);
    }
  }, [enabling, user]);

  return (
    <PwaPushOnboardingDialog
      open={dialogOpen}
      enabling={enabling}
      error={error}
      onEnable={() => void enable()}
      onDismiss={dismiss}
    />
  );
}
