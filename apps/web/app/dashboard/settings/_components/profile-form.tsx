"use client";

import { useState, useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, CheckCircle2, Pencil, X, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import {
  BR_MOBILE_PHONE_MASK_MAX_CHARS,
  maskBrazilMobilePhone,
} from "@/lib/brazil-mobile-phone-mask";
import { formatPersonName } from "@/lib/format-person-name";

// ── Schemas ────────────────────────────────────────────────────────────────────

const profileSchema = z.object({
  name: z.string().min(2, "Nome deve ter ao menos 2 caracteres").max(80),
  phoneNumber: z
    .string()
    .max(BR_MOBILE_PHONE_MASK_MAX_CHARS)
    .refine(
      (val) =>
        val.trim() === "" || val.replace(/\D/g, "").length === 11,
      "Informe o celular completo com DDD ou deixe em branco.",
    )
    .optional(),
});

const emailRequestSchema = z.object({
  newEmail: z.string().email("E-mail inválido"),
});

const emailConfirmSchema = z.object({
  code: z
    .string()
    .length(6, "O código deve ter 6 dígitos")
    .regex(/^\d+$/, "Apenas números"),
});

type ProfileData = z.infer<typeof profileSchema>;
type EmailRequestData = z.infer<typeof emailRequestSchema>;
type EmailConfirmData = z.infer<typeof emailConfirmSchema>;

// ── Avatar ─────────────────────────────────────────────────────────────────────

function Avatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
      <span className="text-lg font-semibold text-primary leading-none">
        {initials || "?"}
      </span>
    </div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────

type EmailChangeStep =
  | "idle"
  | "request"
  | "confirm-current"
  | "confirm-new"
  | "done";

export function ProfileForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [loadingUser, setLoadingUser] = useState(true);

  const [emailStep, setEmailStep] = useState<EmailChangeStep>("idle");
  const [pendingEmail, setPendingEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);

  const profileForm = useForm<ProfileData>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: "", phoneNumber: "" },
  });

  const emailRequestForm = useForm<EmailRequestData>({
    resolver: zodResolver(emailRequestSchema),
  });

  const emailConfirmForm = useForm<EmailConfirmData>({
    resolver: zodResolver(emailConfirmSchema),
  });

  useEffect(() => {
    fetch("/api/users/me")
      .then((r) => r.json())
      .then((data) => {
        profileForm.reset({
          name: formatPersonName(data.name ?? ""),
          phoneNumber: maskBrazilMobilePhone(String(data.phoneNumber ?? "")),
        });
        setName(data.name ?? "");
        setEmail(data.email ?? "");
      })
      .catch(() => {})
      .finally(() => setLoadingUser(false));
  }, [profileForm]);

  // Watch name field to keep avatar preview in sync
  const watchedName = profileForm.watch("name");

  async function onProfileSubmit(data: ProfileData) {
    setServerError(null);
    setSuccess(false);
    try {
      const res = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formatPersonName(data.name).trim(),
          phoneNumber: data.phoneNumber?.trim() || null,
        }),
      });
      if (!res.ok) {
        const json = await res.json();
        setServerError(json.message ?? json.error ?? "Erro ao salvar.");
        return;
      }
      setName(data.name);
      setSuccess(true);
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  async function onEmailRequest(data: EmailRequestData) {
    setEmailError(null);
    try {
      const res = await fetch("/api/users/me/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: data.newEmail,
        }),
      });
      if (!res.ok) {
        const json = await res.json();
        const msg = Array.isArray(json.message)
          ? json.message[0]
          : (json.message ?? json.error);
        setEmailError(msg ?? "Erro ao solicitar alteração.");
        return;
      }
      setPendingEmail(data.newEmail);
      setEmailStep("confirm-current");
      emailConfirmForm.reset();
    } catch {
      setEmailError("Erro de conexão. Tente novamente.");
    }
  }

  async function onEmailConfirm(data: EmailConfirmData) {
    setEmailError(null);
    try {
      const confirmingCurrentEmail = emailStep === "confirm-current";
      const res = await fetch(
        confirmingCurrentEmail
          ? "/api/users/me/email/current/confirm"
          : "/api/users/me/email/confirm",
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: data.code }),
        },
      );
      if (!res.ok) {
        const json = await res.json();
        const msg = Array.isArray(json.message)
          ? json.message[0]
          : (json.message ?? json.error);
        setEmailError(msg ?? "Código inválido.");
        return;
      }
      if (confirmingCurrentEmail) {
        setEmailStep("confirm-new");
        emailConfirmForm.reset();
        return;
      }
      setEmail(pendingEmail);
      setEmailStep("done");
      window.location.assign("/login?email_changed=1");
    } catch {
      setEmailError("Erro de conexão. Tente novamente.");
    }
  }

  function cancelEmailChange() {
    setEmailStep("idle");
    setEmailError(null);
    emailRequestForm.reset();
    emailConfirmForm.reset();
  }

  return (
    <div className="space-y-5">
      {/* Profile card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informações do perfil</CardTitle>
          <CardDescription>
            Atualize seu nome de exibição e contato opcional.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Avatar row */}
          <div className="flex items-center gap-4 mb-6 pb-5 border-b border-border">
            <Avatar name={loadingUser ? "" : (watchedName || name)} />
            <div className="min-w-0">
              <p className="font-medium text-foreground truncate">
                {loadingUser ? "Carregando…" : (name || "—")}
              </p>
              <p className="text-sm text-muted-foreground truncate">{email}</p>
            </div>
          </div>

          <form
            onSubmit={profileForm.handleSubmit(onProfileSubmit)}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="name">Nome</Label>
              <Controller
                name="name"
                control={profileForm.control}
                render={({ field }) => (
                  <Input
                    {...field}
                    id="name"
                    disabled={loadingUser}
                    placeholder={loadingUser ? "Carregando…" : "Seu nome"}
                    autoComplete="name"
                    value={field.value ?? ""}
                    onChange={(e) =>
                      field.onChange(formatPersonName(e.target.value))
                    }
                  />
                )}
              />
              {profileForm.formState.errors.name && (
                <p className="text-xs text-destructive">
                  {profileForm.formState.errors.name.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="phoneNumber">Celular / WhatsApp</Label>
                <MetricTooltip
                  title="Uso do contato"
                  description="Podemos usar este número para WhatsApp, ligação ou SMS, incluindo comunicação, feedbacks, publicidade, campanhas e ações de marketing da OrbMetrics."
                />
              </div>
              <Controller
                name="phoneNumber"
                control={profileForm.control}
                render={({ field }) => (
                  <Input
                    {...field}
                    id="phoneNumber"
                    type="tel"
                    inputMode="numeric"
                    disabled={loadingUser}
                    placeholder={
                      loadingUser ? "Carregando…" : "(11) 9 9900-0000"
                    }
                    autoComplete="tel"
                    maxLength={BR_MOBILE_PHONE_MASK_MAX_CHARS}
                    value={field.value ?? ""}
                    onChange={(e) =>
                      field.onChange(maskBrazilMobilePhone(e.target.value))
                    }
                  />
                )}
              />
              {profileForm.formState.errors.phoneNumber && (
                <p className="text-xs text-destructive">
                  {profileForm.formState.errors.phoneNumber.message}
                </p>
              )}
            </div>

            {serverError && (
              <p className="text-sm text-destructive">{serverError}</p>
            )}

            {success && (
              <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                <CheckCircle2 className="w-4 h-4" />
                Perfil atualizado com sucesso.
              </div>
            )}

            <Button
              type="submit"
              size="sm"
              disabled={profileForm.formState.isSubmitting || loadingUser}
              className="gap-1.5"
            >
              {profileForm.formState.isSubmitting && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              Salvar
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Email card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Endereço de e-mail</CardTitle>
          <CardDescription>
            Altere o e-mail associado à sua conta.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {emailStep === "idle" && (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">
                  {loadingUser ? "Carregando…" : email}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  E-mail atual
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEmailStep("request");
                  setEmailError(null);
                }}
                disabled={loadingUser}
                className="gap-1.5 shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                Alterar
              </Button>
            </div>
          )}

          {emailStep === "request" && (
            <form
              onSubmit={emailRequestForm.handleSubmit(onEmailRequest)}
              className="space-y-4"
            >
              <p className="text-sm text-muted-foreground">
                Digite o novo e-mail. Primeiro confirmaremos a solicitação no
                e-mail atual e depois validaremos o novo endereço.
              </p>

              <div className="space-y-1.5">
                <Label htmlFor="newEmail">Novo e-mail</Label>
                <Input
                  id="newEmail"
                  type="email"
                  placeholder="novo@email.com"
                  autoComplete="email"
                  {...emailRequestForm.register("newEmail")}
                />
                {emailRequestForm.formState.errors.newEmail && (
                  <p className="text-xs text-destructive">
                    {emailRequestForm.formState.errors.newEmail.message}
                  </p>
                )}
              </div>

              {emailError && (
                <p className="text-sm text-destructive">{emailError}</p>
              )}

              <div className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={emailRequestForm.formState.isSubmitting}
                  className="gap-1.5"
                >
                  {emailRequestForm.formState.isSubmitting && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Enviar código
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={cancelEmailChange}
                  className="gap-1.5 text-muted-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancelar
                </Button>
              </div>
            </form>
          )}

          {(emailStep === "confirm-current" ||
            emailStep === "confirm-new") && (
            <form
              onSubmit={emailConfirmForm.handleSubmit(onEmailConfirm)}
              className="space-y-4"
            >
              <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border">
                <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                <p className="text-sm text-muted-foreground">
                  Código enviado para{" "}
                  <span className="font-medium text-foreground">
                    {emailStep === "confirm-current" ? email : pendingEmail}
                  </span>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="emailCode">Código de verificação</Label>
                <Input
                  id="emailCode"
                  type="text"
                  inputMode="numeric"
                  placeholder="000000"
                  maxLength={6}
                  autoComplete="one-time-code"
                  className="text-center text-lg tracking-widest"
                  {...emailConfirmForm.register("code")}
                />
                {emailConfirmForm.formState.errors.code && (
                  <p className="text-xs text-destructive">
                    {emailConfirmForm.formState.errors.code.message}
                  </p>
                )}
              </div>

              {emailError && (
                <p className="text-sm text-destructive">{emailError}</p>
              )}

              <div className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={emailConfirmForm.formState.isSubmitting}
                  className="gap-1.5"
                >
                  {emailConfirmForm.formState.isSubmitting && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  {emailStep === "confirm-current"
                    ? "Confirmar e-mail atual"
                    : "Confirmar novo e-mail"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={cancelEmailChange}
                  className="gap-1.5 text-muted-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancelar
                </Button>
              </div>
            </form>
          )}

          {emailStep === "done" && (
            <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              E-mail alterado com sucesso.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
