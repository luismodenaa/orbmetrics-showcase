"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Provider = "google" | "apple";

type Props = {
  intent: "login" | "register";
  rememberMe: boolean;
  next?: string;
  registration?: {
    plan?: string;
    billingInterval?: string;
    affiliateCode?: string;
    timezone?: string;
  };
  onError: (message: string) => void;
};

export function SocialAuthButtons({
  intent,
  rememberMe,
  next,
  registration,
  onError,
}: Props) {
  const [providers, setProviders] = useState({ google: false, apple: false });
  const [lastMethod, setLastMethod] = useState<string | null>(null);
  const [loading, setLoading] = useState<Provider | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const last = document.cookie
      .split("; ")
      .find((item) => item.startsWith("orbmetrics_last_auth_method="))
      ?.split("=")[1];
    setLastMethod(last ?? null);
    fetch("/api/auth/oauth/providers", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) =>
        setProviders({
          google: data.google === true,
          apple: data.apple === true,
        }),
      )
      .catch(() => setProviders({ google: false, apple: false }))
      .finally(() => setReady(true));
  }, []);

  async function start(provider: Provider) {
    setLoading(provider);
    onError("");
    try {
      const response = await fetch(`/api/auth/oauth/${provider}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intent,
          rememberMe,
          next,
          ...registration,
        }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.authorizationUrl !== "string") {
        onError(data.message ?? data.error ?? "Método de acesso indisponível.");
        return;
      }
      window.location.assign(data.authorizationUrl);
    } catch {
      onError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(null);
    }
  }

  if (!ready || (!providers.google && !providers.apple)) {
    return null;
  }

  return (
    <>
      <div className="space-y-2.5">
        {providers.google && (
          <ProviderButton
            provider="google"
            enabled
            loading={loading === "google"}
            lastUsed={lastMethod === "google"}
            onClick={() => void start("google")}
          />
        )}
        {providers.apple && (
          <ProviderButton
            provider="apple"
            enabled
            loading={loading === "apple"}
            lastUsed={lastMethod === "apple"}
            onClick={() => void start("apple")}
          />
        )}
      </div>
      <div className="my-6 flex items-center gap-3" aria-hidden>
        <div className="h-px flex-1 bg-white/[0.09]" />
        <span className="text-xs text-white/32">ou</span>
        <div className="h-px flex-1 bg-white/[0.09]" />
      </div>
    </>
  );
}

function ProviderButton({
  provider,
  enabled,
  loading,
  lastUsed,
  onClick,
}: {
  provider: Provider;
  enabled: boolean;
  loading: boolean;
  lastUsed: boolean;
  onClick: () => void;
}) {
  const label = provider === "google" ? "Google" : "Apple";
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="h-12 w-full justify-center gap-2.5 border-white/[0.11] bg-white/[0.03] text-white/78 hover:bg-white/[0.07] hover:text-white"
        onClick={onClick}
        disabled={!enabled || loading}
        aria-label={`Continuar com ${label}`}
      >
        {loading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : provider === "google" ? (
          <GoogleIcon />
        ) : (
          <AppleIcon />
        )}
        Continuar com {label}
      </Button>
      {lastUsed && (
        <p className="text-center text-[11px] text-white/34">
          Usado por último neste dispositivo
        </p>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.36l-3.24-2.54c-.9.6-2.05.96-3.38.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.62A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.39 13.93A6 6 0 0 1 6.08 12c0-.67.11-1.32.31-1.93V7.45H3.04A10 10 0 0 0 2 12c0 1.62.39 3.15 1.04 4.55l3.35-2.62Z" />
      <path fill="#EA4335" d="M12 5.94c1.47 0 2.79.5 3.83 1.5l2.87-2.88A9.63 9.63 0 0 0 12 2a10 10 0 0 0-8.96 5.45l3.35 2.62C7.18 7.7 9.39 5.94 12 5.94Z" />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4 fill-current">
      <path d="M17.05 12.54c-.03-3.1 2.53-4.6 2.65-4.67a5.7 5.7 0 0 0-4.5-2.43c-1.9-.2-3.74 1.14-4.7 1.14-.99 0-2.47-1.12-4.08-1.09a5.94 5.94 0 0 0-5 3.05c-2.18 3.78-.55 9.34 1.53 12.39 1.04 1.49 2.25 3.15 3.86 3.09 1.57-.07 2.16-.99 4.05-.99 1.87 0 2.43.99 4.07.95 1.69-.03 2.76-1.5 3.76-3 1.2-1.7 1.68-3.38 1.7-3.47-.04-.01-3.31-1.26-3.34-4.97ZM13.96 3.43A5.55 5.55 0 0 0 15.23-.55a5.66 5.66 0 0 0-3.66 1.9A5.27 5.27 0 0 0 10.27 5.2a4.67 4.67 0 0 0 3.69-1.77Z" />
    </svg>
  );
}
