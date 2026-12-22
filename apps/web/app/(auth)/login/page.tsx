"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthSessionPreference } from "@/components/auth/auth-session-preference";
import { AuthShowcasePanel } from "@/components/auth/auth-showcase-panel";
import { AuthStatusMessage } from "@/components/auth/auth-status-message";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import { getSafePostLoginRedirectPath } from "@/lib/redirect-path";
import { useAuthStore } from "@/store/auth.store";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";

const loginSchema = z.object({ email: z.string().email("E-mail inválido") });
const codeSchema = z.object({
  code: z.string().length(6, "O código deve ter 6 dígitos").regex(/^\d+$/, "Apenas números"),
});
type LoginFormData = z.infer<typeof loginSchema>;
type CodeFormData = z.infer<typeof codeSchema>;

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const setUser = useAuthStore((state) => state.setUser);
  const shouldReduce = useReducedMotion();
  const redirectTo = getSafePostLoginRedirectPath(searchParams.get("next"));
  const [step, setStep] = useState<"login" | "verify">("login");
  const [attemptToken, setAttemptToken] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [lastMethod, setLastMethod] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const loginForm = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "" },
  });
  const codeForm = useForm<CodeFormData>({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: "" },
  });

  useEffect(() => {
    const value = document.cookie
      .split("; ")
      .find((item) => item.startsWith("orbmetrics_last_auth_method="))
      ?.split("=")[1];
    setLastMethod(value ?? null);
  }, []);

  const oauthError = searchParams.get("oauth_error");

  async function onLoginSubmit(data: LoginFormData) {
    setServerError(null);
    capturePosthogEvent(POSTHOG_WEB_EVENTS.authFormSubmitted, { flow: "email" });
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.email, rememberMe }),
      });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.message ?? result.error ?? "Não foi possível enviar o código.");
        return;
      }
      setAttemptToken(result.attemptToken);
      setPendingEmail(data.email);
      setStep("verify");
      capturePosthogEvent(POSTHOG_WEB_EVENTS.authChallengeShown, {
        challenge_type: "EMAIL_CODE",
      });
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  async function onCodeSubmit(data: CodeFormData) {
    setServerError(null);
    try {
      const response = await fetch("/api/auth/verify-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptToken, code: data.code }),
      });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.message ?? result.error ?? "Código inválido ou expirado.");
        return;
      }
      setUser(result.user);
      router.push(redirectTo);
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  return (
    <>
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="orb-auth-panel relative flex min-w-0 flex-1 flex-col items-center justify-start px-5 py-12 sm:px-10 lg:flex-[0_0_50%] lg:justify-center lg:px-16 lg:py-12 xl:px-20"
      >
        <div className="orb-auth-form relative mx-auto w-full max-w-[420px]">
          {step === "login" ? (
            <>
              <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">
                Entrar na sua conta
              </h1>
              <p className="mb-2 text-sm text-white/48">
                Não tem conta?{" "}
                <Link href="/register" className="inline-flex min-h-11 min-w-11 items-center rounded-sm font-medium text-violet-300 hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
                  Criar grátis
                </Link>
              </p>
              <p className="mb-8 text-sm leading-6 text-white/48">
                Entre com Google ou receba um código no e-mail.
              </p>

              {(oauthError || serverError) && (
                <AuthStatusMessage className="mb-4">
                  {serverError ?? "Não foi possível concluir o acesso. Tente novamente."}
                </AuthStatusMessage>
              )}
              {searchParams.get("deleted") === "1" && (
                <AuthStatusMessage tone="success" className="mb-4">
                  Conta excluída com sucesso.
                </AuthStatusMessage>
              )}
              {searchParams.get("email_changed") === "1" && (
                <AuthStatusMessage tone="success" className="mb-4">
                  E-mail alterado. Entre novamente para proteger sua conta.
                </AuthStatusMessage>
              )}

              <div className="mb-5">
                <AuthSessionPreference
                  checked={rememberMe}
                  onCheckedChange={setRememberMe}
                />
              </div>

              <SocialAuthButtons
                intent="login"
                rememberMe={rememberMe}
                next={redirectTo}
                onError={(message) => setServerError(message || null)}
              />

              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="email" className="text-white/72">E-mail</Label>
                    {lastMethod === "email" && (
                      <Badge variant="secondary" className="text-[10px]">
                        Usado por último
                      </Badge>
                    )}
                  </div>
                  <Input
                    id="email"
                    type="email"
                    placeholder="seu@email.com"
                    autoComplete="email"
                    autoFocus
                    aria-invalid={!!loginForm.formState.errors.email}
                    {...loginForm.register("email")}
                  />
                  {loginForm.formState.errors.email && (
                    <p className="text-xs text-destructive">
                      {loginForm.formState.errors.email.message}
                    </p>
                  )}
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={loginForm.formState.isSubmitting}
                >
                  {loginForm.formState.isSubmitting && (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  )}
                  Continuar com e-mail
                </Button>
              </form>
            </>
          ) : (
            <>
              <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-violet-300/15 bg-violet-300/[0.08]">
                <ShieldCheck className="size-5 text-violet-300" />
              </div>
              <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">
                Confira seu e-mail
              </h1>
              <p className="mb-8 text-sm leading-6 text-white/48">
                Se existir uma conta associada a{" "}
                <span className="font-medium text-white/82">{pendingEmail}</span>,{" "}
                enviaremos um código. Caso não receba, verifique o endereço ou{" "}
                <Link
                  href="/register"
                  className="font-medium text-violet-300 hover:text-violet-200"
                >
                  crie uma conta
                </Link>
                .
              </p>
              <form onSubmit={codeForm.handleSubmit(onCodeSubmit)} className="space-y-5">
                {serverError && (
                  <AuthStatusMessage>
                    {serverError}
                  </AuthStatusMessage>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="code" className="text-white/72">Código de acesso</Label>
                  <Input
                    id="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    className="text-center text-lg tracking-widest"
                    autoFocus
                    {...codeForm.register("code")}
                  />
                  {codeForm.formState.errors.code && (
                    <p className="text-xs text-destructive">
                      {codeForm.formState.errors.code.message}
                    </p>
                  )}
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={codeForm.formState.isSubmitting}
                >
                  {codeForm.formState.isSubmitting && (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  )}
                  Confirmar e entrar
                </Button>
              </form>
              <button
                type="button"
                onClick={() => {
                  setStep("login");
                  setServerError(null);
                  codeForm.reset();
                }}
                className="mt-5 min-h-11 w-full rounded-sm text-center text-xs text-violet-300 transition-colors hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
              >
                Usar outro e-mail ou método
              </button>
            </>
          )}
        </div>
      </motion.div>
      <AuthShowcasePanel />
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginPageInner />
    </Suspense>
  );
}
