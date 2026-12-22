"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Archive,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
} from "lucide-react";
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
import { useAuthStore } from "@/store/auth.store";

const CONFIRMATION_PHRASE = "EXCLUIR CONTA";

const schema = z.object({
  code: z
    .string()
    .length(6, "O código deve ter 6 dígitos")
    .regex(/^\d+$/, "Apenas números"),
  confirmation: z.literal(CONFIRMATION_PHRASE, {
    error: `Digite ${CONFIRMATION_PHRASE} para confirmar`,
  }),
});

type FormData = z.infer<typeof schema>;

type DeleteAccountResponse = {
  receiptCode?: string;
};

export function PrivacyForm() {
  const isSupportAccess = useAuthStore(
    (state) => state.user?.authPurpose === "support_access",
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportReceipt, setExportReceipt] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [codeRequested, setCodeRequested] = useState(false);
  const [requestingCode, setRequestingCode] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  if (isSupportAccess) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Privacidade da conta</CardTitle>
          <CardDescription>
            Exportação de dados e exclusão da conta ficam indisponíveis durante
            o acesso de suporte.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  async function onExport() {
    setExportError(null);
    setExportReceipt(null);
    setExporting(true);

    try {
      const res = await fetch("/api/privacy/export");

      if (!res.ok) {
        const payload = await readJsonResponse(res);
        const msg = getApiErrorMessage(payload, res.status);
        setExportError(msg ?? "Erro ao exportar dados.");
        return;
      }

      const blob = await res.blob();
      const fileName = getDownloadFileName(
        res.headers.get("content-disposition"),
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportReceipt(res.headers.get("x-privacy-receipt-code"));
    } catch {
      setExportError("Erro de conexão. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }

  async function onSubmit(data: FormData) {
    setServerError(null);

    try {
      const res = await fetch("/api/privacy/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const json = ((await readJsonResponse(res)) ?? {}) as DeleteAccountResponse;

      if (!res.ok) {
        const msg = getApiErrorMessage(json, res.status);
        setServerError(msg ?? "Erro ao excluir conta.");
        return;
      }

      window.location.assign("/login?deleted=1");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  async function requestDeletionCode() {
    setServerError(null);
    setRequestingCode(true);
    try {
      const res = await fetch("/api/privacy/account", { method: "POST" });
      const payload = await readJsonResponse(res);
      if (!res.ok) {
        setServerError(
          getApiErrorMessage(payload, res.status) ??
            "Não foi possível enviar o código.",
        );
        return;
      }
      setCodeRequested(true);
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    } finally {
      setRequestingCode(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Exportar dados</CardTitle>
          <CardDescription>
            Baixe um arquivo ZIP com os dados da sua conta em arquivos JSON separados.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            <Archive className="mt-0.5 size-4 shrink-0 text-foreground" />
            <p>
              O arquivo não inclui senhas, tokens de marketplace ou chaves
              internas de storage.
            </p>
          </div>

          {exportError && (
            <p className="text-sm text-destructive">{exportError}</p>
          )}

          {exportReceipt && (
            <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
              <CheckCircle2 className="size-4" />
              <span className="min-w-0">
                Exportação gerada. Recibo{" "}
                <span className="font-mono text-xs">{exportReceipt}</span>
              </span>
            </div>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={exporting}
            onClick={onExport}
            className="gap-1.5"
          >
            {exporting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            Exportar dados
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Excluir conta</CardTitle>
          <CardDescription>
            Remove sua conta, conexões de marketplace, dados operacionais,
            snapshots, histórico financeiro, chamados e anexos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-5 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>
              A exclusão é permanente e encerra sua sessão assim que for
              concluída.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="deleteAccountCode">Código de confirmação</Label>
              <Input
                id="deleteAccountCode"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
                className="text-center text-lg tracking-widest"
                {...register("code")}
              />
              {errors.code && (
                <p className="text-xs text-destructive">
                  {errors.code.message}
                </p>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={requestingCode || codeRequested}
                onClick={requestDeletionCode}
                className="mt-2 gap-1.5"
              >
                {requestingCode && <Loader2 className="size-3.5 animate-spin" />}
                {codeRequested ? "Código enviado" : "Enviar código ao meu e-mail"}
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="deleteAccountConfirmation">
                Digite {CONFIRMATION_PHRASE}
              </Label>
              <Input
                id="deleteAccountConfirmation"
                autoComplete="off"
                {...register("confirmation")}
              />
              {errors.confirmation && (
                <p className="text-xs text-destructive">
                  {errors.confirmation.message}
                </p>
              )}
            </div>

            {serverError && (
              <p className="text-sm text-destructive">{serverError}</p>
            )}

            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={isSubmitting || !codeRequested}
              className="gap-1.5"
            >
              {isSubmitting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Trash2 className="size-3.5" />
              )}
              Excluir conta
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function getDownloadFileName(contentDisposition: string | null): string {
  const fallback = "orbmetrics-data-export.zip";
  if (!contentDisposition) return fallback;

  const match = /filename="?([^";]+)"?/i.exec(contentDisposition);
  return match?.[1] ?? fallback;
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

function getApiErrorMessage(payload: unknown, status: number): string | null {
  if (!payload || typeof payload !== "object") return null;

  const record = payload as { message?: unknown; error?: unknown };
  const message =
    (Array.isArray(record.message)
      ? record.message.find((item): item is string => typeof item === "string") ?? null
      : typeof record.message === "string"
        ? record.message
        : null) ??
    (typeof record.error === "string" ? record.error : null);

  const normalized = message?.trim();
  if (normalized && !isGenericServerMessage(normalized)) {
    return normalized;
  }

  switch (status) {
    case 400:
      return "Dados inválidos. Revise os campos e tente novamente.";
    case 401:
      return "Código inválido ou expirado.";
    case 403:
      return "Ação não permitida nesta sessão.";
    case 404:
      return "Conta não encontrada.";
    case 409:
      return "Não foi possível concluir agora. Tente novamente.";
    case 422:
      return "Não foi possível processar os dados enviados.";
    default:
      return "Ocorreu um erro interno. Tente novamente em instantes.";
  }
}

function isGenericServerMessage(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized === "internal server error" ||
    normalized === "internal server erro" ||
    normalized === "internal server exception" ||
    normalized === "erro interno do servidor" ||
    normalized === "erro interno"
  );
}
