"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { LifeBuoy, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type TicketStatus =
  | "OPEN"
  | "WAITING_ADMIN"
  | "WAITING_USER"
  | "RESOLVED"
  | "CLOSED";

type TicketReason =
  | "BILLING"
  | "SYNC_ISSUE"
  | "DATA_ERROR"
  | "FEATURE_REQUEST"
  | "ACCOUNT_ACCESS"
  | "INTEGRATION_PROBLEM"
  | "OTHER";

interface SupportTicket {
  id: string;
  status: TicketStatus;
  reason: TicketReason;
  subject?: string;
  description: string;
  userChatLocked: boolean;
  userMessagesRemaining: number;
  createdAt: string;
  updatedAt: string;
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

const REASON_LABELS: Record<TicketReason, string> = {
  BILLING: "Faturamento",
  SYNC_ISSUE: "Problema de sincronização",
  DATA_ERROR: "Dados incorretos",
  FEATURE_REQUEST: "Sugestão de funcionalidade",
  ACCOUNT_ACCESS: "Acesso à conta",
  INTEGRATION_PROBLEM: "Problema de integração",
  OTHER: "Outro",
};

export default function SuportePage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/support/tickets");
      if (res.ok) {
        const data = await res.json();
        setTickets(Array.isArray(data) ? data : []);
      }
    } catch {
      // silently ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <div>
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Suporte</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Abra tickets e acompanhe seu atendimento
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={load} title="Atualizar">
            <RefreshCw className="w-4 h-4" />
          </Button>
          <Link href="/dashboard/suporte/novo">
            <Button size="sm">
              <Plus className="w-4 h-4 mr-1.5" />
              Novo ticket
            </Button>
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="p-4 border-b border-border last:border-0 animate-pulse">
              <div className="h-4 bg-muted rounded w-1/3 mb-2" />
              <div className="h-3 bg-muted rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <LifeBuoy className="w-12 h-12 text-muted-foreground/40" />
          <div>
            <p className="text-foreground font-medium">Nenhum ticket aberto</p>
            <p className="text-muted-foreground text-sm mt-1">
              Abra um ticket para falar com nossa equipe de suporte
            </p>
          </div>
          <Link href="/dashboard/suporte/novo">
            <Button>
              <Plus className="w-4 h-4 mr-1.5" />
              Abrir ticket
            </Button>
          </Link>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          {tickets.map((ticket) => (
            <Link
              key={ticket.id}
              href={`/dashboard/suporte/${ticket.id}`}
              className="flex items-center justify-between p-4 border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
            >
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${STATUS_COLORS[ticket.status]}`}
                  >
                    {STATUS_LABELS[ticket.status]}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {REASON_LABELS[ticket.reason]}
                  </span>
                </div>
                <p className="text-sm text-foreground truncate">
                  {ticket.subject ?? ticket.description.slice(0, 80)}
                </p>
                <p className="text-xs text-muted-foreground font-mono">
                  #{ticket.id.slice(-8).toUpperCase()}
                </p>
              </div>
              <div className="text-xs text-muted-foreground whitespace-nowrap ml-4 shrink-0">
                {new Date(ticket.updatedAt).toLocaleDateString("pt-BR")}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
