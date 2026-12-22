"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { useAuthStore } from "@/store/auth.store";
import {
  BR_MOBILE_PHONE_MASK_MAX_CHARS,
  maskBrazilMobilePhone,
} from "@/lib/brazil-mobile-phone-mask";
import { formatPersonName } from "@/lib/format-person-name";

const schema = z.object({
    name: z.string().min(2, "Nome deve ter ao menos 2 caracteres"),
    phoneNumber: z
      .string()
      .max(BR_MOBILE_PHONE_MASK_MAX_CHARS)
      .refine(
        (val) =>
          val.trim() === "" ||
          val.replace(/\D/g, "").length === 11,
        "Informe o celular completo com DDD ou deixe em branco.",
      )
      .optional(),
  });

type FormData = z.infer<typeof schema>;

interface InviteInfo {
  ownerName: string;
  email: string;
}

const INVITE_TOKEN_STORAGE_KEY = "orbmetrics_invite_token";

function ConviteContent() {
  const router = useRouter();
  const setUser = useAuthStore((s) => s.setUser);

  const [token, setToken] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null);
  const [validating, setValidating] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashToken = new URLSearchParams(hash).get("token") ?? "";
    const storedToken = window.sessionStorage.getItem(INVITE_TOKEN_STORAGE_KEY) ?? "";
    const inviteToken = hashToken || storedToken;

    if (hashToken) {
      window.sessionStorage.setItem(INVITE_TOKEN_STORAGE_KEY, hashToken);
      window.history.replaceState(null, "", "/convite");
    }

    setToken(inviteToken);
  }, []);

  useEffect(() => {
    if (token === null) {
      return;
    }

    const init = async () => {
      const meRes = await fetch("/api/users/me").catch(() => null);
      if (meRes?.ok) {
        toast.info("Você já está logado. Redirecionando...");
        router.replace("/dashboard");
        return;
      }

      try {
        const res = await fetch("/api/team/invite/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(token ? { token } : {}),
        });
        if (!res.ok) {
          window.sessionStorage.removeItem(INVITE_TOKEN_STORAGE_KEY);
          setInvalid(true);
          return;
        }
        const data: InviteInfo = await res.json();
        window.sessionStorage.removeItem(INVITE_TOKEN_STORAGE_KEY);
        setInvalid(false);
        setInviteInfo(data);
      } catch {
        window.sessionStorage.removeItem(INVITE_TOKEN_STORAGE_KEY);
        setInvalid(true);
      } finally {
        setValidating(false);
      }
    };

    init();
  }, [token, router]);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  async function onSubmit(data: FormData) {
    setServerError(null);
    try {
      const res = await fetch("/api/team/invite/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formatPersonName(data.name).trim(),
          phoneNumber: data.phoneNumber?.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = Array.isArray(json.message)
          ? json.message[0]
          : (json.message ?? json.error);
        setServerError(msg ?? "Erro ao aceitar convite.");
        return;
      }
      window.sessionStorage.removeItem(INVITE_TOKEN_STORAGE_KEY);
      setUser(json.user);
      toast.success("Bem-vindo à equipe!");
      router.replace("/dashboard");
    } catch {
      setServerError("Erro inesperado. Tente novamente.");
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="shrink-0 relative flex items-center justify-between px-6 h-16 border-b border-border/40">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Voltar
        </Link>
        <Link href="/" className="absolute left-1/2 -translate-x-1/2">
          <Image
            src="/orbmetrics-themedark.svg"
            alt="OrbMetrics"
            width={732}
            height={141}
            style={{ height: "22px", width: "auto" }}
            className="hidden dark:block"
          />
          <Image
            src="/orbmetrics-themelight.svg"
            alt="OrbMetrics"
            width={732}
            height={141}
            style={{ height: "22px", width: "auto" }}
            priority
            className="dark:hidden"
          />
        </Link>
        <div className="w-14" />
      </header>

      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          {validating && (
            <div className="flex flex-col items-center gap-3 py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Validando convite…
              </p>
            </div>
          )}

          {!validating && invalid && (
            <div className="flex flex-col items-center gap-4 text-center py-12">
              <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
                <span className="text-destructive text-xl font-bold">!</span>
              </div>
              <h1 className="text-xl font-bold text-foreground">
                Convite inválido
              </h1>
              <p className="text-sm text-muted-foreground">
                Este convite não existe, já foi usado ou expirou.
              </p>
              <Link href="/" className="text-sm text-primary hover:underline">
                Ir para a página inicial
              </Link>
            </div>
          )}

          {!validating && !invalid && inviteInfo && (
            <>
              <div className="mb-6 text-center">
                <h1 className="text-2xl font-bold text-foreground">
                  Você foi convidado
                </h1>
                <p className="text-sm text-muted-foreground mt-2">
                  <strong>{inviteInfo.ownerName}</strong> convidou{" "}
                  <strong>{inviteInfo.email}</strong> para a equipe no
                  OrbMetrics.
                </p>
                <p className="text-xs text-muted-foreground mt-3">
                  Campos marcados com <span className="text-destructive">*</span>{" "}
                  são obrigatórios.
                </p>
              </div>

              <form
                onSubmit={handleSubmit(onSubmit)}
                className="space-y-4"
              >
                {serverError && (
                  <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2.5 text-sm text-destructive">
                    {serverError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="name">
                    Nome completo <span className="text-destructive">*</span>
                  </Label>
                  <Controller
                    name="name"
                    control={control}
                    render={({ field }) => (
                      <Input
                        {...field}
                        id="name"
                        placeholder="Seu nome"
                        autoComplete="name"
                        aria-invalid={!!errors.name}
                        disabled={isSubmitting}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(formatPersonName(e.target.value))
                        }
                      />
                    )}
                  />
                  {errors.name && (
                    <p className="text-xs text-destructive">
                      {errors.name.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email-display">E-mail</Label>
                  <Input
                    id="email-display"
                    value={inviteInfo.email}
                    disabled
                    readOnly
                    autoComplete="email"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="phoneNumber">Celular / WhatsApp</Label>
                    <MetricTooltip
                      title="Uso do contato"
                      description="Podemos usar este contato para WhatsApp, ligação ou SMS, incluindo comunicação, feedbacks, publicidade, campanhas e ações de marketing da OrbMetrics."
                    />
                  </div>
                  <Controller
                    name="phoneNumber"
                    control={control}
                    render={({ field }) => (
                      <Input
                        {...field}
                        id="phoneNumber"
                        type="tel"
                        inputMode="numeric"
                        placeholder="(11) 9 9900-0000"
                        autoComplete="tel"
                        maxLength={BR_MOBILE_PHONE_MASK_MAX_CHARS}
                        aria-invalid={!!errors.phoneNumber}
                        disabled={isSubmitting}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(maskBrazilMobilePhone(e.target.value))
                        }
                      />
                    )}
                  />
                  {errors.phoneNumber && (
                    <p className="text-xs text-destructive">
                      {errors.phoneNumber.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Entrar na equipe
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ConvitePage() {
  return (
    <Suspense>
      <ConviteContent />
    </Suspense>
  );
}
