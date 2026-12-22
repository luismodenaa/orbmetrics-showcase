"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { X, Upload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const REASON_LABELS: Record<string, string> = {
  BILLING: "Faturamento / Pagamento",
  SYNC_ISSUE: "Problema de sincronização",
  DATA_ERROR: "Dados incorretos",
  FEATURE_REQUEST: "Sugestão de funcionalidade",
  ACCOUNT_ACCESS: "Acesso à conta",
  INTEGRATION_PROBLEM: "Problema de integração",
  OTHER: "Outro",
};

const schema = z.object({
  reason: z.string().min(1, "Selecione o motivo"),
  subject: z.string().max(80).optional(),
  description: z.string().min(10, "Descreva o problema com pelo menos 10 caracteres").max(2000),
});

type FormData = z.infer<typeof schema>;

interface PendingAttachment {
  file: File;
  preview: string;
  storageKey?: string;
  uploaded: boolean;
  error?: string;
}

export default function NovoTicketPage() {
  const router = useRouter();
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    const allowed = ["image/jpeg", "image/png", "image/webp"];

    for (const file of files) {
      if (!allowed.includes(file.type)) continue;
      if (file.size > 5 * 1024 * 1024) continue;
      const preview = URL.createObjectURL(file);
      setAttachments((prev) => [...prev, { file, preview, uploaded: false }]);
    }
    e.target.value = "";
  }

  function removeAttachment(idx: number) {
    setAttachments((prev) => {
      const next = [...prev];
      URL.revokeObjectURL(next[idx].preview);
      next.splice(idx, 1);
      return next;
    });
  }

  async function uploadAttachment(
    attachment: PendingAttachment,
    ticketId: string,
  ): Promise<boolean> {
    try {
      const form = new FormData();
      form.append("file", attachment.file);
      const res = await fetch(`/api/support/tickets/${ticketId}/attachments`, {
        method: "POST",
        body: form,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function onSubmit(data: FormData) {
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const err = await res.json();
        setSubmitError(err?.message ?? "Erro ao criar ticket");
        return;
      }

      const ticket = await res.json();

      // Upload attachments after ticket creation
      await Promise.allSettled(attachments.map((att) => uploadAttachment(att, ticket.id)));

      router.push(`/dashboard/suporte/${ticket.id}`);
    } catch {
      setSubmitError("Erro ao criar ticket. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">Abrir ticket de suporte</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Descreva seu problema e nossa equipe responderá em breve
        </p>
      </div>

      <div className="max-w-2xl rounded-xl border border-border bg-card p-6">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reason">Motivo *</Label>
            <select
              id="reason"
              {...register("reason")}
              className="rounded-lg border border-border bg-background text-foreground text-sm px-3 py-2 focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="">Selecione o motivo</option>
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {errors.reason && (
              <p className="text-xs text-destructive">{errors.reason.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="subject">Assunto (opcional)</Label>
            <Input
              id="subject"
              {...register("subject")}
              placeholder="Resumo curto do problema"
              maxLength={80}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="description">Descrição *</Label>
            <textarea
              id="description"
              {...register("description")}
              rows={6}
              placeholder="Descreva o problema em detalhes..."
              className="rounded-lg border border-border bg-background text-foreground text-sm px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-ring"
            />
            {errors.description && (
              <p className="text-xs text-destructive">{errors.description.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Imagens (opcional)</Label>
            <p className="text-xs text-muted-foreground">
              PNG, JPG ou WebP · máx. 5MB por imagem
            </p>

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, i) => (
                  <div key={i} className="relative w-20 h-20 rounded-lg overflow-hidden border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={att.preview}
                      alt={att.file.name}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeAttachment(i)}
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-background/80 flex items-center justify-center hover:bg-background"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer w-fit rounded-lg border border-dashed border-border px-4 py-2 text-sm text-muted-foreground hover:border-ring hover:text-foreground transition-colors">
              <Upload className="w-4 h-4" />
              Adicionar imagem
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={handleFileChange}
              />
            </label>
          </div>

          {submitError && (
            <p className="text-sm text-destructive">{submitError}</p>
          )}

          <div className="flex gap-3">
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  Enviando...
                </>
              ) : (
                "Enviar ticket"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => router.back()}
              disabled={submitting}
            >
              Cancelar
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
