"use client";

import { useCookieConsent } from "@/components/cookie-consent/cookie-consent-context";
import { trackEmailRegistrationConfirmed } from "@/lib/analytics-vendors";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BR_MOBILE_PHONE_MASK_MAX_CHARS,
  maskBrazilMobilePhone,
} from "@/lib/brazil-mobile-phone-mask";
import { formatPersonName } from "@/lib/format-person-name";
import { useAuthStore } from "@/store/auth.store";
import { AuthShowcasePanel } from "@/components/auth/auth-showcase-panel";
import { AuthStatusMessage } from "@/components/auth/auth-status-message";

const schema = z.object({
  name: z.string().min(2, "Nome deve ter ao menos 2 caracteres").max(100),
  phoneNumber: z
    .string()
    .max(BR_MOBILE_PHONE_MASK_MAX_CHARS)
    .refine(
      (value) => value.trim() === "" || value.replace(/\D/g, "").length === 11,
      "Informe o celular completo com DDD ou deixe em branco.",
    )
    .optional(),
  affiliateCode: z.string().max(64, "Código muito longo").optional(),
});
type FormData = z.infer<typeof schema>;

type PendingRegistration = {
  provider: "GOOGLE" | "APPLE";
  email: string;
  name: string | null;
  isPrivateEmail: boolean;
  plan: "START" | "PRO" | "SCALE";
  billingInterval: "MONTHLY" | "ANNUAL";
  affiliateCode: string | null;
  timezone: string | null;
};

export default function CompleteRegistrationPage() {
  const { marketingTrackingAllowed, config } = useCookieConsent();
  const router = useRouter();
  const setUser = useAuthStore((state) => state.setUser);
  const [pending, setPending] = useState<PendingRegistration | null>(null);
  const [loading, setLoading] = useState(true);
  const [linking, setLinking] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<FormData>({ resolver: zodResolver(schema) });

  useEffect(() => {
    fetch("/api/auth/oauth/registration", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error();
        setPending(data);
        form.reset({
          name: formatPersonName(data.name ?? ""),
          phoneNumber: "",
          affiliateCode: data.affiliateCode ?? "",
        });
      })
      .catch(() => router.replace("/register?oauth_error=expired"))
      .finally(() => setLoading(false));
  }, [form, router]);

  async function complete(data: FormData) {
    if (!pending) return;
    setServerError(null);
    try {
      const response = await fetch("/api/auth/oauth/registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formatPersonName(data.name).trim(),
          phoneNumber: data.phoneNumber?.trim() || null,
          affiliateCode: data.affiliateCode?.trim() || undefined,
          plan: pending.plan,
          billingInterval: pending.billingInterval,
          timezone:
            pending.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.message ?? result.error ?? "Não foi possível concluir o cadastro.");
        return;
      }
      setUser(result.user);
      await trackEmailRegistrationConfirmed({ marketingAllowed: marketingTrackingAllowed, metaPixelId: config?.vendors.metaPixel.id, method: "social" });
      router.push(result.next ?? "/dashboard");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  async function startLink() {
    setServerError(null);
    try {
      const response = await fetch("/api/auth/oauth/link/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: linkEmail }),
      });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.message ?? result.error ?? "Não foi possível iniciar o vínculo.");
        return;
      }
      router.push("/login/link-account");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  if (loading || !pending) {
    return (
      <>
        <div className="orb-auth-panel flex min-w-0 flex-1 items-center justify-center lg:flex-[0_0_50%]">
          <Loader2 className="size-5 animate-spin text-white/42" aria-label="Carregando cadastro" />
        </div>
        <AuthShowcasePanel />
      </>
    );
  }

  const provider = pending.provider === "GOOGLE" ? "Google" : "Apple";
  return (
    <>
      <main className="orb-auth-panel relative flex min-w-0 flex-1 flex-col px-5 py-12 sm:px-10 lg:flex-[0_0_50%] lg:px-16 lg:py-16 xl:px-20">
        <div className="orb-auth-form mx-auto w-full max-w-[420px]">
          <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-violet-300/15 bg-violet-300/[0.08]">
            <ShieldCheck className="size-5 text-violet-300" aria-hidden />
          </div>
          <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">Concluir cadastro</h1>
          <p className="mb-7 text-sm leading-6 text-white/48">Seu e-mail foi confirmado pelo {provider}. Complete os dados abaixo para criar sua conta.</p>

          {pending.isPrivateEmail && (
            <AuthStatusMessage tone="info" className="mb-5">A Apple forneceu um endereço privado. As mensagens da OrbMetrics serão encaminhadas por ela para você.</AuthStatusMessage>
          )}
          {serverError && <AuthStatusMessage className="mb-4">{serverError}</AuthStatusMessage>}

          {!linking ? (
            <>
              <form onSubmit={form.handleSubmit(complete)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="socialEmail" className="text-white/72">E-mail verificado</Label>
                  <Input id="socialEmail" value={pending.email} disabled />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="socialName" className="text-white/72">Nome completo</Label>
                  <Input id="socialName" autoComplete="name" {...form.register("name")} />
                  {form.formState.errors.name && <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="socialPhone" className="text-white/72">Celular / WhatsApp</Label>
                  <Controller name="phoneNumber" control={form.control} render={({ field }) => <Input {...field} id="socialPhone" type="tel" inputMode="numeric" autoComplete="tel" placeholder="(11) 9 9900-0000" maxLength={BR_MOBILE_PHONE_MASK_MAX_CHARS} value={field.value ?? ""} onChange={(event) => field.onChange(maskBrazilMobilePhone(event.target.value))} />} />
                  {form.formState.errors.phoneNumber && <p className="text-xs text-destructive">{form.formState.errors.phoneNumber.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="socialAffiliate" className="text-white/72">Código de afiliado</Label>
                  <Input id="socialAffiliate" placeholder="Opcional" autoComplete="off" {...form.register("affiliateCode")} />
                </div>
                <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Loader2 className="mr-2 size-4 animate-spin" />}Criar conta</Button>
              </form>
              <button type="button" onClick={() => setLinking(true)} className="mt-5 min-h-11 w-full rounded-sm text-center text-sm text-violet-300 transition-colors hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">Já tenho uma conta OrbMetrics</button>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-sm leading-6 text-white/48">Informe o e-mail da sua conta existente. Enviaremos um código para confirmar o vínculo.</p>
              <div className="space-y-1.5">
                <Label htmlFor="existingEmail" className="text-white/72">E-mail da conta existente</Label>
                <Input id="existingEmail" type="email" autoComplete="email" value={linkEmail} onChange={(event) => setLinkEmail(event.target.value)} autoFocus />
              </div>
              <Button type="button" className="w-full" onClick={() => void startLink()} disabled={!linkEmail}>Enviar código</Button>
              <button type="button" onClick={() => setLinking(false)} className="min-h-11 w-full rounded-sm text-center text-sm text-white/42 transition-colors hover:text-white/72 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">Voltar ao cadastro</button>
            </div>
          )}
        </div>
      </main>
      <AuthShowcasePanel />
    </>
  );
}
