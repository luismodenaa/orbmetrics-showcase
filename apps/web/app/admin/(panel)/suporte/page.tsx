"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";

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

interface Ticket {
  id: string;
  userId: string;
  requesterUserId?: string | null;
  status: TicketStatus;
  reason: TicketReason;
  subject?: string;
  description: string;
  assignedAdminId?: string;
  userChatLocked: boolean;
  userMessagesRemaining: number;
  createdAt: string;
  updatedAt: string;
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

interface Stats {
  open: number;
  waitingAdmin: number;
  waitingUser: number;
  resolved: number;
  closed: number;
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

const REASON_LABELS: Record<TicketReason, string> = {
  BILLING: "Faturamento",
  SYNC_ISSUE: "Sincronização",
  DATA_ERROR: "Dados incorretos",
  FEATURE_REQUEST: "Sugestão",
  ACCOUNT_ACCESS: "Acesso",
  INTEGRATION_PROBLEM: "Integração",
  OTHER: "Outro",
};

const STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "OPEN", label: "Abertos" },
  { value: "WAITING_ADMIN", label: "Aguardando suporte" },
  { value: "WAITING_USER", label: "Aguardando usuário" },
  { value: "RESOLVED", label: "Resolvidos" },
  { value: "CLOSED", label: "Encerrados" },
];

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

function marketplaceSummary(accounts: MarketplaceAccount[]) {
  if (accounts.length === 0) return "Nenhuma conta conectada";

  const visible = accounts.slice(0, 2).map((account) =>
    account.sellerName
      ? `${marketplaceLabel(account.marketplace)}: ${account.sellerName}`
      : marketplaceLabel(account.marketplace),
  );
  const remaining = accounts.length - visible.length;
  return remaining > 0
    ? `${visible.join(", ")} +${remaining}`
    : visible.join(", ");
}

export default function AdminSuportePage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("WAITING_ADMIN");
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: "50" });
    if (statusFilter) params.set("status", statusFilter);

    try {
      const [ticketsRes, statsRes] = await Promise.all([
        fetch(`/api/admin/support/tickets?${params}`),
        fetch("/api/admin/support/stats"),
      ]);

      if (ticketsRes.ok) {
        const d = await ticketsRes.json();
        setTickets(d.tickets ?? []);
        setTotal(d.total ?? 0);
      }
      if (statsRes.ok) setStats(await statsRes.json());
    } catch {
      // silently ignore
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    setLoading(true);
    load();
    const interval = setInterval(load, 2 * 60 * 1000);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <div className="min-h-screen bg-[#0b1219] text-[#d9e6ed] p-6">
      <div className="max-w-[1400px] mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-white">Suporte</h1>
            <p className="text-sm text-[#7e919d]">Gerenciamento de tickets de suporte</p>
          </div>
          <button
            onClick={load}
            className="p-2 rounded-lg bg-[#132028] hover:bg-[#183342] text-[#7e919d] hover:text-white transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
            {[
              { label: "Abertos", value: stats.open, color: "text-blue-400" },
              { label: "Aguard. suporte", value: stats.waitingAdmin, color: "text-amber-400" },
              { label: "Aguard. usuário", value: stats.waitingUser, color: "text-emerald-400" },
              { label: "Resolvidos", value: stats.resolved, color: "text-[#7e919d]" },
              { label: "Encerrados", value: stats.closed, color: "text-[#7e919d]" },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl border border-[#24313a] bg-[#111a21] p-4"
              >
                <p className="text-xs text-[#7e919d] mb-1">{s.label}</p>
                <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Filters */}
        <div className="mb-4 flex gap-2 flex-wrap">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setStatusFilter(opt.value)}
              className={`rounded-full px-4 py-1.5 text-sm transition-colors ${
                statusFilter === opt.value
                  ? "bg-[#183342] text-white"
                  : "bg-[#132028] text-[#7e919d] hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="rounded-xl border border-[#24313a] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#24313a] bg-[#0f1b23]">
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  ID
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Solicitante
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Dono / contas
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Motivo
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Status
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Chat
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-[#7e919d]">
                  Atualizado
                </th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i} className="border-b border-[#1a2830] animate-pulse">
                    <td colSpan={8} className="px-4 py-3">
                      <div className="h-4 bg-[#183342] rounded w-3/4" />
                    </td>
                  </tr>
                ))
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#7e919d]">
                    Nenhum ticket encontrado
                  </td>
                </tr>
              ) : (
                tickets.map((ticket) => (
                  <tr
                    key={ticket.id}
                    className="border-b border-[#1a2830] last:border-0 hover:bg-[#132028] transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-[#7e919d]">
                      #{ticket.id.slice(-8).toUpperCase()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs text-[#d9e6ed] font-medium leading-tight">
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
                      <p className="text-[10px] text-[#7e919d] leading-tight">
                        {requesterLabel(ticket).email}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-[#d9e6ed] font-medium leading-tight">
                        {ticket.user.name}
                      </p>
                      <p className="text-[10px] text-[#7e919d] leading-tight">
                        {marketplaceSummary(ticket.marketplaceAccounts)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-[#d9e6ed]">
                      {REASON_LABELS[ticket.reason]}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[ticket.status]}`}
                      >
                        {STATUS_LABELS[ticket.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#7e919d]">
                      {ticket.userChatLocked ? (
                        "Bloqueado"
                      ) : (
                        <span className="text-emerald-400">
                          {ticket.userMessagesRemaining} msg restante
                          {ticket.userMessagesRemaining !== 1 ? "s" : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#7e919d]">
                      {new Date(ticket.updatedAt).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/suporte/${ticket.id}`}
                        className="text-xs text-[#4e94b5] hover:text-white transition-colors"
                      >
                        Abrir →
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <p className="mt-3 text-xs text-[#7e919d]">
            {total} ticket{total !== 1 ? "s" : ""} encontrado{total !== 1 ? "s" : ""}
          </p>
        )}
      </div>
    </div>
  );
}
