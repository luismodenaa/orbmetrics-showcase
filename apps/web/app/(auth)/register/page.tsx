"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronDown, Loader2, Mail } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/store/auth.store";
import {
  capturePosthogEvent,
  trackEmailRegistrationConfirmed,
} from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { useCookieConsent } from "@/components/cookie-consent/cookie-consent-context";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { AuthShowcasePanel } from "@/components/auth/auth-showcase-panel";
import { AuthStatusMessage } from "@/components/auth/auth-status-message";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import {
  BR_MOBILE_PHONE_MASK_MAX_CHARS,
  maskBrazilMobilePhone,
} from "@/lib/brazil-mobile-phone-mask";
import { formatPersonName } from "@/lib/format-person-name";
import {
  getAffiliateCode,
  getSelectedBillingInterval,
  getSelectedPlan,
  normalizeBillingInterval,
  normalizeBillingPlan,
  persistAffiliateCode,
  persistSelectedBillingInterval,
  persistSelectedPlan,
} from "@/lib/billing-attribution";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const registerSchema = z.object({
  name: z.string().min(2, "Nome deve ter ao menos 2 caracteres"),
  email: z.string().email("E-mail inválido"),
  phoneNumber: z
    .string()
    .max(BR_MOBILE_PHONE_MASK_MAX_CHARS)
    .refine(
      (val) => val.trim() === "" || val.replace(/\D/g, "").length === 11,
      "Informe o celular completo com DDD ou deixe em branco.",
    )
    .optional(),
  plan: z.enum(["START", "PRO", "SCALE"]),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
  affiliateCode: z.string().max(64, "Código muito longo").optional(),
});
type RegisterFormData = z.infer<typeof registerSchema>;

const codeSchema = z.object({
  code: z
    .string()
    .length(6, "O código deve ter 6 dígitos")
    .regex(/^\d+$/, "O código deve conter apenas números"),
});
type CodeFormData = z.infer<typeof codeSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const shouldReduce = useReducedMotion();
  const setUser = useAuthStore((s) => s.setUser);
  const { marketingTrackingAllowed, config } = useCookieConsent();

  const [step, setStep] = useState<"register" | "verify">("register");
  const [attemptToken, setAttemptToken] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [showAffiliate, setShowAffiliate] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const registerForm = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      phoneNumber: "",
      plan: "PRO",
      billingInterval: "MONTHLY",
      affiliateCode: "",
    },
  });

  const codeForm = useForm<CodeFormData>({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: "" },
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("oauth_error")) {
      setServerError(
        "Não foi possível concluir o cadastro com esse método. Tente novamente.",
      );
    }
    const selectedPlan =
      normalizeBillingPlan(params.get("plan")) ?? getSelectedPlan() ?? "PRO";
    const selectedBillingInterval =
      normalizeBillingInterval(params.get("billing") ?? params.get("interval")) ??
      getSelectedBillingInterval() ??
      "MONTHLY";
    const affiliateFromUrl =
      params.get("ref") ?? params.get("affiliate") ?? params.get("aff");
    if (affiliateFromUrl) persistAffiliateCode(affiliateFromUrl);
    persistSelectedPlan(selectedPlan);
    persistSelectedBillingInterval(selectedBillingInterval);
    registerForm.setValue("plan", selectedPlan);
    registerForm.setValue("billingInterval", selectedBillingInterval);
    const resolvedAffiliate =
      affiliateFromUrl?.trim().toUpperCase() ?? getAffiliateCode() ?? "";
    registerForm.setValue("affiliateCode", resolvedAffiliate);
    if (resolvedAffiliate) setShowAffiliate(true);
  }, [registerForm]);

  async function onRegisterSubmit(data: RegisterFormData) {
    setServerError(null);
    capturePosthogEvent(POSTHOG_WEB_EVENTS.authFormSubmitted, { flow: "register" });
    try {
      persistSelectedPlan(data.plan);
      persistSelectedBillingInterval(data.billingInterval);
      if (data.affiliateCode?.trim()) persistAffiliateCode(data.affiliateCode);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formatPersonName(data.name).trim(),
          email: data.email,
          phoneNumber: data.phoneNumber?.trim() || undefined,
          timezone,
          plan: data.plan,
          billingInterval: data.billingInterval,
          affiliateCode: data.affiliateCode?.trim() || getAffiliateCode() || undefined,
          rememberMe: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = Array.isArray(json.message)
          ? json.message[0]
          : (json.message ?? json.error);
        setServerError(msg ?? "Erro ao criar conta");
        capturePosthogEvent(POSTHOG_WEB_EVENTS.authFormFailed, {
          flow: "register",
          error_type: "api",
        });
        return;
      }
      setAttemptToken(json.attemptToken);
      setPendingEmail(data.email);
      capturePosthogEvent(POSTHOG_WEB_EVENTS.authChallengeShown, {
        challenge_type: "EMAIL_VERIFICATION",
      });
      setStep("verify");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
      capturePosthogEvent(POSTHOG_WEB_EVENTS.authFormFailed, {
        flow: "register",
        error_type: "network",
      });
    }
  }

  async function onCodeSubmit(data: CodeFormData) {
    if (!attemptToken) return;
    setServerError(null);
    try {
      const res = await fetch("/api/auth/verify-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptToken, code: data.code }),
      });
      const json = await res.json();
      if (!res.ok) {
        setServerError(json.message ?? json.error ?? "Código inválido");
        return;
      }
      setUser(json.user);
      if (json.registrationCompleted === true) {
        await trackEmailRegistrationConfirmed({
          marketingAllowed: marketingTrackingAllowed,
          metaPixelId: config?.vendors.metaPixel.id,
        });
      }
      router.push("/dashboard");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  return (
    <>
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="orb-auth-panel relative flex min-w-0 flex-1 flex-col items-center justify-start px-5 py-12 sm:px-10 lg:flex-[0_0_50%] lg:justify-center lg:px-16 lg:py-12 xl:px-20"
      >
        <div className="orb-auth-form relative mx-auto w-full max-w-[420px]">
          {step === "register" ? (
            <>
              <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">
                Criar sua conta
              </h1>
              <p className="mb-2 text-sm text-white/48">
                Já tem conta?{" "}
                <Link href="/login" className="inline-flex min-h-11 min-w-11 items-center rounded-sm font-medium text-violet-300 hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
                  Entrar
                </Link>
              </p>
              <p className="mb-8 text-sm leading-6 text-white/48">
                Cadastre com Google ou confirme seu e-mail com um código.
              </p>

              {serverError && (
                <AuthStatusMessage className="mb-4">
                  {serverError}
                </AuthStatusMessage>
              )}

              <SocialAuthButtons
                intent="register"
                rememberMe={true}
                registration={{
                  plan: registerForm.watch("plan"),
                  billingInterval: registerForm.watch("billingInterval"),
                  affiliateCode:
                    registerForm.watch("affiliateCode") || getAffiliateCode() || undefined,
                  timezone:
                    typeof Intl === "undefined"
                      ? undefined
                      : Intl.DateTimeFormat().resolvedOptions().timeZone,
                }}
                onError={(message) => setServerError(message || null)}
              />

              <form
                onSubmit={registerForm.handleSubmit(onRegisterSubmit)}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-white/72">Nome completo</Label>
                  <Controller
                    name="name"
                    control={registerForm.control}
                    render={({ field }) => (
                      <Input
                        {...field}
                        id="name"
                        placeholder="Seu nome"
                        autoComplete="name"
                        aria-invalid={!!registerForm.formState.errors.name}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(formatPersonName(e.target.value))
                        }
                      />
                    )}
                  />
                  {registerForm.formState.errors.name && (
                    <p className="text-xs text-destructive">
                      {registerForm.formState.errors.name.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-white/72">E-mail</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="seu@email.com"
                    autoComplete="email"
                    aria-invalid={!!registerForm.formState.errors.email}
                    {...registerForm.register("email")}
                  />
                  {registerForm.formState.errors.email && (
                    <p className="text-xs text-destructive">
                      {registerForm.formState.errors.email.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="phoneNumber" className="text-white/72">
                      Celular / WhatsApp{" "}
                      <span className="font-normal text-muted-foreground">
                        (opcional)
                      </span>
                    </Label>
                    <MetricTooltip
                      title="Uso do contato"
                      description="Podemos usar este contato para WhatsApp, ligação ou SMS, incluindo comunicação, feedbacks, publicidade, campanhas e ações de marketing da OrbMetrics."
                      className="-m-3 size-11"
                    />
                  </div>
                  <Controller
                    name="phoneNumber"
                    control={registerForm.control}
                    render={({ field }) => (
                      <Input
                        {...field}
                        id="phoneNumber"
                        type="tel"
                        inputMode="numeric"
                        placeholder="(11) 9 9900-0000"
                        autoComplete="tel"
                        maxLength={BR_MOBILE_PHONE_MASK_MAX_CHARS}
                        aria-invalid={
                          !!registerForm.formState.errors.phoneNumber
                        }
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(maskBrazilMobilePhone(e.target.value))
                        }
                      />
                    )}
                  />
                  {registerForm.formState.errors.phoneNumber && (
                    <p className="text-xs text-destructive">
                      {registerForm.formState.errors.phoneNumber.message}
                    </p>
                  )}
                </div>

                {showAffiliate ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="affiliateCode" className="text-white/72">
                      Código de afiliado{" "}
                      <span className="font-normal text-muted-foreground">
                        (opcional)
                      </span>
                    </Label>
                    <Input
                      id="affiliateCode"
                      placeholder="Seu código"
                      autoComplete="off"
                      {...registerForm.register("affiliateCode")}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAffiliate(true)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-sm text-xs text-white/42 transition-colors hover:text-white/72 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    <ChevronDown className="size-3.5" />
                    Tenho código de afiliado
                  </button>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={registerForm.formState.isSubmitting}
                >
                  {registerForm.formState.isSubmitting && (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  )}
                  Criar conta
                </Button>
              </form>
            </>
          ) : (
            <>
              <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-violet-300/15 bg-violet-300/[0.08]">
                <Mail className="size-5 text-violet-300" />
              </div>
              <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">
                Confirme seu e-mail
              </h1>
              <p className="mb-8 text-sm leading-6 text-white/48">
                Enviamos um código de 6 dígitos para{" "}
                <span className="font-medium text-white/82">{pendingEmail}</span>
                . Verifique sua caixa de entrada.
              </p>
              <form
                onSubmit={codeForm.handleSubmit(onCodeSubmit)}
                className="space-y-5"
              >
                {serverError && (
                  <AuthStatusMessage>
                    {serverError}
                  </AuthStatusMessage>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="code" className="text-white/72">Código de verificação</Label>
                  <Input
                    id="code"
                    type="text"
                    inputMode="numeric"
                    placeholder="000000"
                    maxLength={6}
                    autoComplete="one-time-code"
                    className="text-center text-lg tracking-widest"
                    aria-invalid={!!codeForm.formState.errors.code}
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
              <p className="mt-5 text-center text-xs text-white/42">
                Não recebeu?{" "}
                <button
                  type="button"
                  onClick={() => setStep("register")}
                  className="min-h-11 rounded-sm px-1 text-violet-300 transition-colors hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                >
                  Voltar e tentar novamente
                </button>
              </p>
            </>
          )}
        </div>
      </motion.div>

      <AuthShowcasePanel />
    </>
  );
}
