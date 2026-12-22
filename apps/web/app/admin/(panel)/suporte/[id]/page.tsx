"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, RefreshCw, Loader2, ExternalLink, Lock, Unlock, CheckCircle, XCircle } from "lucide-react";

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
  messageId?: string | null;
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
  userId: string;
  requesterUserId?: string | null;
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
  attachments: Attachment[];
  user: { id: string; name: string; email: string };
  requesterUser?: { id: string; name: string; email: string } | null;
  marketplaceAccounts: MarketplaceAccount[];
}

interface MarketplaceAccount {
  id: string;
  marketplace: string;
  externalId: string;
  sellerName?: string | null;
  isActive: boolean;
  syncStatus: string;
  tokenStatus: string;
}

const STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Aberto",
  WAITING_ADMIN: "Aguardando suporte",
  WAITING_USER: "Aguardando usuário",
  RESOLVED: "Resolvido",
  CLOSED: "Encerrado",
};

const STATUS_COLORS: Record<TicketStatus, string> = {
  OPEN: "bg-blue-500/15 text-blue-400",
  WAITING_ADMIN: "bg-amber-500/15 text-amber-400",
  WAITING_USER: "bg-emerald-500/15 text-emerald-400",
  RESOLVED: "bg-[#1c2e38] text-[#7e919d]",
  CLOSED: "bg-[#1c2e38] text-[#7e919d]",
};

function isEmployeeTicket(ticket: Ticket) {
  return !!ticket.requesterUser && ticket.requesterUser.id !== ticket.userId;
}

function requesterLabel(ticket: Ticket) {
  return ticket.requesterUser ?? ticket.user;
}

function marketplaceLabel(value: string) {
  return value
    .split("_")
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(" ");
}

function AdminAttachmentImage({ attachment }: { attachment: Attachment }) {
  const [expanded, setExpanded] = useState(false);
  const src = `/api/admin/support/attachments/${attachment.id}/image`;

  return (
    <div className="mt-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={attachment.fileName}
        onClick={() => setExpanded(true)}
        className="max-h-40 max-w-xs rounded-lg border border-[#24313a] cursor-zoom-in object-contain bg-[#0b1219]"
      />
      <a
        href={src}
        download={attachment.fileName}
        className="flex items-center gap-1 text-[10px] text-[#7e919d] hover:text-[#4e94b5] mt-1"
      >
        <ExternalLink className="w-3 h-3" />
        {attachment.fileName}
      </a>

      {expanded && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/80 backdrop-blur-sm"
          onClick={() => setExpanded(false)}
        >
          {/* Barra superior */}
          <div
            className="flex items-center justify-between px-5 py-3 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs text-white/40 truncate max-w-xs">{attachment.fileName}</span>
            <button
              onClick={() => setExpanded(false)}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium px-3 py-1.5 transition-colors ml-4 shrink-0"
            >
              <XCircle className="w-3.5 h-3.5" />
              Fechar
            </button>
          </div>

          {/* Área da imagem */}
          <div
            className="flex items-center justify-center px-6 pb-6 overflow-hidden"
            style={{ height: "calc(100vh - 56px)" }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={attachment.fileName}
              style={{ maxHeight: "calc(100vh - 80px)", maxWidth: "100%" }}
              className="object-contain rounded-xl shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminTicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);

  // Reply form
  const [replyBody, setReplyBody] = useState("");
  const [allowedMessages, setAllowedMessages] = useState(1);
  const [unlockOnReply, setUnlockOnReply] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Status / lock actions
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [unlockCount, setUnlockCount] = useState(2);

  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/support/tickets/${id}`);
      if (res.ok) setTicket(await res.json());
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
    fetch(`/api/admin/support/tickets/${id}/read`, { method: "POST" }).catch(() => {});
    const interval = setInterval(load, 2 * 60 * 1000);
    return () => clearInterval(interval);
  }, [id, load]);

  useEffect(() => {
    if (ticket) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [ticket?.messages.length]);

  async function sendReply() {
    if (!replyBody.trim() || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: replyBody.trim(),
          allowedUserMessages: unlockOnReply ? allowedMessages : 0,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        setSendError(err?.message ?? "Erro ao enviar");
        return;
      }
      setReplyBody("");
      setUnlockOnReply(false);
      await load();
    } catch {
      setSendError("Erro ao enviar");
    } finally {
      setSending(false);
    }
  }

  async function doAction(
    path: string,
    body: Record<string, unknown> = {},
  ) {
    setActing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json();
        setActionError(err?.message ?? "Erro na ação");
        return;
      }
      await load();
    } catch {
      setActionError("Erro na ação");
    } finally {
      setActing(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#0b1219]">
        <Loader2 className="w-5 h-5 animate-spin text-[#7e919d]" />
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="min-h-screen bg-[#0b1219] flex items-center justify-center">
        <div className="text-center">
          <p className="text-[#7e919d]">Ticket não encontrado</p>
          <Link href="/admin/suporte" className="text-[#4e94b5] text-sm mt-2 block">
            Voltar para Suporte
          </Link>
        </div>
      </div>
    );
  }

  const isClosed = ticket.status === "CLOSED" || ticket.status === "RESOLVED";

  return (
    <div className="min-h-screen bg-[#0b1219] text-[#d9e6ed]">
      <div className="max-w-[1400px] mx-auto p-6 flex gap-6">
        {/* Main column */}
        <div className="flex-1 min-w-0">
          {/* Header */}
          <div className="flex items-center gap-3 mb-5">
            <Link
              href="/admin/suporte"
              className="p-2 rounded-lg bg-[#132028] hover:bg-[#183342] text-[#7e919d] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[ticket.status]}`}
                >
                  {STATUS_LABELS[ticket.status]}
                </span>
                <span className="font-mono text-xs text-[#7e919d]">
                  #{ticket.id.slice(-8).toUpperCase()}
                </span>
                {ticket.assignedAdminId && (
                  <span className="text-xs text-[#7e919d]">· atribuído</span>
                )}
              </div>
              <h1 className="text-lg font-semibold text-white truncate">
                {ticket.subject ?? ticket.reason}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#7e919d]">
                <span>
                  {requesterLabel(ticket).name}{" "}
                  <span className="opacity-60">
                    ({requesterLabel(ticket).email})
                  </span>
                </span>
                {isEmployeeTicket(ticket) ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                    Funcionário
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    Dono da conta
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={load}
              className="p-2 rounded-lg bg-[#132028] hover:bg-[#183342] text-[#7e919d] hover:text-white transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {/* Description */}
          <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4 mb-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-2">
              Descrição inicial
            </p>
            <p className="text-sm text-[#d9e6ed] whitespace-pre-wrap">{ticket.description}</p>
            {ticket.attachments.some((a) => !a.messageId) && (
              <div className="mt-3 flex flex-col gap-1">
                {ticket.attachments
                  .filter((a) => !a.messageId)
                  .map((att) => (
                    <AdminAttachmentImage key={att.id} attachment={att} />
                  ))}
              </div>
            )}
          </div>

          {/* Messages */}
          <div className="flex flex-col gap-3 mb-4">
            {ticket.messages.map((msg) => {
              const isUser = msg.authorType === "USER";
              const isSystem = msg.authorType === "SYSTEM";

              if (isSystem) {
                return (
                  <div key={msg.id} className="text-center">
                    <span className="text-xs text-[#7e919d] bg-[#132028] rounded-full px-3 py-1">
                      {msg.body}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-start" : "justify-end"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-xl px-4 py-3 ${
                      isUser
                        ? "bg-[#132028] border border-[#24313a]"
                        : "bg-[#183342] border border-[#2a4a5a]"
                    }`}
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-1">
                      {isUser ? "Usuário" : "Suporte"}
                      {!msg.visibleToUser && (
                        <span className="ml-2 text-amber-400">(interno)</span>
                      )}
                    </p>
                    <p className="text-sm text-[#d9e6ed] whitespace-pre-wrap">{msg.body}</p>
                    {msg.attachments.length > 0 && (
                      <div className="flex flex-col gap-1">
                        {msg.attachments.map((att) => (
                          <AdminAttachmentImage key={att.id} attachment={att} />
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-[#7e919d] mt-1">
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

          {/* Reply form */}
          {!isClosed && (
            <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-3">
                Responder
              </p>
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                rows={4}
                placeholder="Digite a resposta..."
                className="w-full rounded-lg border border-[#24313a] bg-[#0b1219] text-[#d9e6ed] text-sm px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-[#4e94b5] mb-3"
              />

              <div className="flex items-center gap-3 flex-wrap mb-3">
                <label className="flex items-center gap-2 text-sm text-[#7e919d] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unlockOnReply}
                    onChange={(e) => setUnlockOnReply(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  Liberar cota ao responder
                </label>

                {unlockOnReply && (
                  <select
                    value={allowedMessages}
                    onChange={(e) => setAllowedMessages(Number(e.target.value))}
                    className="rounded-lg border border-[#24313a] bg-[#0b1219] text-[#d9e6ed] text-sm px-3 py-1 focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} mensagem{n !== 1 ? "ns" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {sendError && (
                <p className="text-xs text-red-400 mb-2">{sendError}</p>
              )}

              <button
                onClick={sendReply}
                disabled={!replyBody.trim() || sending}
                className="px-4 py-2 rounded-lg bg-[#4e94b5] hover:bg-[#3a7a9c] text-white text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {sending ? "Enviando..." : "Enviar resposta"}
              </button>
            </div>
          )}
        </div>

        {/* Sidebar actions */}
        <div className="w-64 shrink-0 flex flex-col gap-3">
          {/* Account context */}
          <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-3">
              Contexto da conta
            </p>

            <div className="space-y-3">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-[#7e919d]">
                  Solicitante
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  <p className="text-sm font-medium text-[#d9e6ed]">
                    {requesterLabel(ticket).name}
                  </p>
                  {isEmployeeTicket(ticket) ? (
                    <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                      Funcionário
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                      Dono
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#7e919d]">
                  {requesterLabel(ticket).email}
                </p>
              </div>

              <div>
                <p className="text-[10px] uppercase tracking-wide text-[#7e919d]">
                  Dono do marketplace
                </p>
                <p className="mt-1 text-sm font-medium text-[#d9e6ed]">
                  {ticket.user.name}
                </p>
                <p className="text-xs text-[#7e919d]">{ticket.user.email}</p>
              </div>

              <div>
                <p className="text-[10px] uppercase tracking-wide text-[#7e919d]">
                  Marketplaces conectados
                </p>
                {ticket.marketplaceAccounts.length === 0 ? (
                  <p className="mt-1 text-xs text-[#7e919d]">
                    Nenhuma conta conectada.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {ticket.marketplaceAccounts.map((account) => (
                      <div
                        key={account.id}
                        className="rounded-lg border border-[#24313a] bg-[#0b1219] px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-medium text-[#d9e6ed]">
                            {account.sellerName || marketplaceLabel(account.marketplace)}
                          </p>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-medium ${
                              account.isActive
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-[#1c2e38] text-[#7e919d]"
                            }`}
                          >
                            {account.isActive ? "Ativa" : "Inativa"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-[#7e919d]">
                          {marketplaceLabel(account.marketplace)} · {account.externalId}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#7e919d]">
                          Sync: {account.syncStatus} · Token: {account.tokenStatus}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Chat state */}
          <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-3">
              Estado do chat
            </p>
            <div className="flex items-center gap-2 mb-3">
              {ticket.userChatLocked ? (
                <>
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span className="text-sm text-amber-400">Bloqueado</span>
                </>
              ) : (
                <>
                  <Unlock className="w-4 h-4 text-emerald-400" />
                  <span className="text-sm text-emerald-400">
                    {ticket.userMessagesRemaining} msg restante
                    {ticket.userMessagesRemaining !== 1 ? "s" : ""}
                  </span>
                </>
              )}
            </div>

            {!isClosed && (
              <>
                {!ticket.userChatLocked && (
                  <button
                    onClick={() => doAction("lock")}
                    disabled={acting}
                    className="w-full px-3 py-2 rounded-lg bg-[#2a1a1a] hover:bg-[#3a2020] text-red-400 text-sm transition-colors disabled:opacity-40 mb-2"
                  >
                    Bloquear chat
                  </button>
                )}

                <div className="flex gap-2 items-center mb-2">
                  <select
                    value={unlockCount}
                    onChange={(e) => setUnlockCount(Number(e.target.value))}
                    className="flex-1 rounded-lg border border-[#24313a] bg-[#0b1219] text-[#d9e6ed] text-sm px-2 py-1.5 focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} msg
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => doAction("unlock", { allowedMessages: unlockCount })}
                    disabled={acting}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#183342] hover:bg-[#1f3f52] text-emerald-400 text-sm transition-colors disabled:opacity-40"
                  >
                    Liberar
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Assign */}
          {!isClosed && (
            <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-3">
                Atribuição
              </p>
              <p className="text-xs text-[#7e919d] mb-2">
                {ticket.assignedAdminId ? "Ticket atribuído" : "Sem atendente"}
              </p>
              <button
                onClick={() => doAction("assign")}
                disabled={acting}
                className="w-full px-3 py-2 rounded-lg bg-[#132028] hover:bg-[#183342] text-[#d9e6ed] text-sm transition-colors disabled:opacity-40"
              >
                {ticket.assignedAdminId ? "Reatribuir a mim" : "Assumir ticket"}
              </button>
            </div>
          )}

          {/* Status */}
          <div className="rounded-xl border border-[#24313a] bg-[#111a21] p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7e919d] mb-3">
              Status
            </p>
            <div className="flex flex-col gap-2">
              {!isClosed && (
                <>
                  <button
                    onClick={() => doAction("status", { status: "RESOLVED" })}
                    disabled={acting}
                    className="flex items-center gap-2 w-full px-3 py-2 rounded-lg bg-[#1a2e1a] hover:bg-[#22401a] text-emerald-400 text-sm transition-colors disabled:opacity-40"
                  >
                    <CheckCircle className="w-4 h-4" />
                    Marcar resolvido
                  </button>
                  <button
                    onClick={() => doAction("status", { status: "CLOSED" })}
                    disabled={acting}
                    className="flex items-center gap-2 w-full px-3 py-2 rounded-lg bg-[#2a1a1a] hover:bg-[#3a2020] text-red-400 text-sm transition-colors disabled:opacity-40"
                  >
                    <XCircle className="w-4 h-4" />
                    Encerrar definitivamente
                  </button>
                </>
              )}
              {ticket.status === "RESOLVED" && (
                <button
                  onClick={() => doAction("status", { status: "WAITING_ADMIN" })}
                  disabled={acting}
                  className="w-full px-3 py-2 rounded-lg bg-[#132028] hover:bg-[#183342] text-[#d9e6ed] text-sm transition-colors disabled:opacity-40"
                >
                  Reabrir ticket
                </button>
              )}
            </div>
            {actionError && (
              <p className="text-xs text-red-400 mt-2">{actionError}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
