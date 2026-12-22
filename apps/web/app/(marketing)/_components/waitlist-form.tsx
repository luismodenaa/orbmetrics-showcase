"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, CheckCircle2 } from "lucide-react";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";

interface WaitlistFormProps {
  size?: "default" | "lg";
  placeholder?: string;
  buttonLabel?: string;
}

export function WaitlistForm({
  size = "default",
  placeholder = "Seu melhor e-mail",
  buttonLabel = "Quero ser avisado",
}: WaitlistFormProps) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Informe um e-mail válido.");
      capturePosthogEvent(POSTHOG_WEB_EVENTS.waitlistFormFailed, {
        error_type: "validation",
      });
      return;
    }

    capturePosthogEvent(POSTHOG_WEB_EVENTS.waitlistFormSubmitted, {
      source_page:
        typeof window !== "undefined" ? window.location.pathname : "/",
    });

    setLoading(true);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError((data as { message?: string })?.message ?? "Tente novamente.");
        capturePosthogEvent(POSTHOG_WEB_EVENTS.waitlistFormFailed, {
          error_type: "api",
        });
        return;
      }

      setSuccess(true);
      setEmail("");
    } catch {
      setError("Erro de conexão. Tente novamente.");
      capturePosthogEvent(POSTHOG_WEB_EVENTS.waitlistFormFailed, {
        error_type: "network",
      });
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div className="flex items-center gap-2 text-sm text-green-500 font-medium">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Ótimo! Você será avisado quando o beta abrir.</span>
      </div>
    );
  }

  const isLg = size === "lg";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 w-full">
      <div className={`flex flex-col sm:flex-row gap-2 w-full ${isLg ? "sm:max-w-md" : "sm:max-w-sm"}`}>
        <Input
          type="email"
          placeholder={placeholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={isLg ? "h-11 text-base" : ""}
          disabled={loading}
          autoComplete="email"
        />
        <Button
          type="submit"
          size={isLg ? "lg" : "default"}
          disabled={loading}
          className={isLg ? "shrink-0 px-6 rounded-full shadow-lg shadow-primary/25 font-semibold" : "shrink-0"}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : buttonLabel}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}
