"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Lock, RefreshCw, Send, Loader2, ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

type TicketStatus =
  | "OPEN"
  | "WAITING_ADMIN"
  | "WAITING_USER"
  | "RESOLVED"
  | "CLOSED";

type AuthorType = "USER" | "ADMIN" | "SYSTEM";

interface Attachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

interface Message {
  id: string;
  authorType: AuthorType;
  body: string;
  visibleToUser: boolean;
  createdAt: string;
  attachments: Attachment[];
}

interface Ticket {
  id: string;
  status: TicketStatus;
  reason: string;
  subject?: string;
  description: string;
  assignedAdminId?: string;
  userChatLocked: boolean;
  userMessagesRemaining: number;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

const STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Aberto",
  WAITING_ADMIN: "Aguardando suporte",
  WAITING_USER: "Aguardando você",
  RESOLVED: "Resolvido",
  CLOSED: "Encerrado",
};

const STATUS_COLORS: Record<TicketStatus, string> = {
  OPEN: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  WAITING_ADMIN: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  WAITING_USER: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  RESOLVED: "bg-muted text-muted-foreground",
  CLOSED: "bg-muted text-muted-foreground",
};

function AttachmentLink({ attachment }: { attachment: Attachment }) {
  return (
    <a
      href={`/api/support/attachments/${attachment.id}/download-url`}
      download={attachment.fileName}
      className="flex items-center gap-1 text-xs text-primary underline underline-offset-2"
    >
      <ImageIcon className="w-3 h-3" />
      {attachment.fileName}
    </a>
  );
}

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/support/tickets/${id}`);
      if (res.ok) setTicket(await res.json());
    } catch {
      // silently ignore
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
    fetch(`/api/support/tickets/${id}/read`, { method: "POST" }).catch(() => {});
    const interval = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [id, load]);

  useEffect(() => {
    if (ticket) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [ticket?.messages.length]);

  async function sendMessage() {
    if (!body.trim() || sending) return;
    setSending(true);
    setSendError(null);

    try {
      const res = await fetch(`/api/support/tickets/${id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: body.trim() }),
      });

      if (!res.ok) {
        const err = await res.json();
        setSendError(err?.message ?? "Erro ao enviar mensagem");
        return;
      }

      setBody("");
      await load();
    } catch {
      setSendError("Erro ao enviar mensagem");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="py-20 text-center">
        <p className="text-muted-foreground">Ticket não encontrado</p>
        <Link href="/dashboard/suporte" className="text-primary text-sm underline mt-2 block">
          Voltar para Suporte
        </Link>
      </div>
    );
  }

  const canSend =
    !ticket.userChatLocked &&
    ticket.userMessagesRemaining > 0 &&
    ticket.status !== "CLOSED" &&
    ticket.status !== "RESOLVED";

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/suporte">
          <Button variant="ghost" size="icon-sm">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${STATUS_COLORS[ticket.status]}`}
            >
              {STATUS_LABELS[ticket.status]}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              #{ticket.id.slice(-8).toUpperCase()}
            </span>
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">
            {ticket.subject ?? ticket.reason}
          </h1>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={load} title="Atualizar">
          <RefreshCw className="w-4 h-4" />
        </Button>
      </div>

      {/* Description card */}
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          Descrição inicial
        </p>
        <p className="text-sm text-foreground whitespace-pre-wrap">{ticket.description}</p>
      </div>

      {/* Messages timeline */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
        {ticket.messages.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-4">
            Nenhuma mensagem ainda. Aguarde o suporte entrar em contato.
          </p>
        )}
        {ticket.messages.map((msg) => {
          const isUser = msg.authorType === "USER";
          const isSystem = msg.authorType === "SYSTEM";

          if (isSystem) {
            return (
              <div key={msg.id} className="text-center">
                <span className="text-xs text-muted-foreground bg-muted rounded-full px-3 py-1">
                  {msg.body}
                </span>
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-xl px-4 py-3 ${
                  isUser
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted border border-border text-foreground"
                }`}
              >
                {!isUser && (
                  <p className="text-[10px] font-semibold uppercase tracking-wide mb-1 opacity-60">
                    Suporte
                  </p>
                )}
                <p className="text-sm whitespace-pre-wrap">{msg.body}</p>
                {msg.attachments.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    {msg.attachments.map((att) => (
                      <AttachmentLink key={att.id} attachment={att} />
                    ))}
                  </div>
                )}
                <p
                  className={`text-[10px] mt-1 ${
                    isUser ? "opacity-70 text-right" : "text-muted-foreground"
                  }`}
                >
                  {new Date(msg.createdAt).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}

      <div className="rounded-xl border border-border bg-card p-4">
        {ticket.status === "CLOSED" ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Este ticket foi encerrado definitivamente.</span>
          </div>
        ) : ticket.status === "RESOLVED" ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Ticket resolvido. Entre em contato para reabrir se necessário.</span>
          </div>
        ) : ticket.userChatLocked ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Aguardando o suporte liberar sua resposta...</span>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground mb-2">
              Você pode enviar mais{" "}
              <strong>{ticket.userMessagesRemaining}</strong> mensagem
              {ticket.userMessagesRemaining !== 1 ? "ns" : ""}
            </p>
            <div className="flex gap-2">
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Digite sua mensagem..."
                rows={3}
                className="flex-1 rounded-lg border border-border bg-background text-foreground text-sm px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sendMessage();
                }}
              />
              <Button
                onClick={sendMessage}
                disabled={!canSend || !body.trim() || sending}
                size="icon"
                className="self-end"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </Button>
            </div>
            {sendError && (
              <p className="text-xs text-destructive mt-2">{sendError}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
