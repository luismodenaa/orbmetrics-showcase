"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  Send,
  Smartphone,
} from "lucide-react";

type AdminPushUser = {
  id: string;
  name: string;
  email: string;
  isMember: boolean;
  pwaDetected: boolean;
  lastDisplayMode: string | null;
  platform: "IOS" | "ANDROID" | "DESKTOP" | "UNKNOWN" | null;
  pushPermission: "DEFAULT" | "GRANTED" | "DENIED" | "UNSUPPORTED" | null;
  pushEligible: boolean;
  activeSubscriptions: number;
  lastSeenAt: string | null;
};

type UsersResponse = {
  users: AdminPushUser[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    pwaDetected: number;
    pushEligible: number;
  };
};

type SendResponse = {
  requestId: string;
  requested: number;
  notificationsCreated: number;
  duplicates: number;
  pushEligible: number;
  notPushEligible: number;
};

type Filter = "all" | "push" | "pwa";

export default function AdminNotificationsPage() {
  const [users, setUsers] = useState<AdminPushUser[]>([]);
  const [selected, setSelected] = useState<AdminPushUser[]>([]);
  const [summary, setSummary] = useState({ pwaDetected: 0, pushEligible: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [actionUrl, setActionUrl] = useState("/dashboard");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResponse | null>(null);
  const requestIdRef = useRef<{ id: string; signature: string } | null>(null);

  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const selectedPushEligible = useMemo(
    () => selected.filter((user) => user.pushEligible).length,
    [selected],
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search.trim()) params.set("search", search.trim());
      if (filter === "push") params.set("pushEligible", "true");
      if (filter === "pwa") params.set("pwaDetected", "true");
      const response = await fetch(
        `/api/admin/notifications/users?${params.toString()}`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? data.error ?? "Falha ao buscar usuários");
      }
      const parsed = data as UsersResponse;
      setUsers(parsed.users);
      setTotal(parsed.total);
      setSummary(parsed.summary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao buscar usuários");
    } finally {
      setLoading(false);
    }
  }, [filter, page, search]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void loadUsers(), 250);
    return () => window.clearTimeout(timeout);
  }, [loadUsers]);

  function toggleUser(user: AdminPushUser) {
    setSelected((current) =>
      current.some((item) => item.id === user.id)
        ? current.filter((item) => item.id !== user.id)
        : [...current, user],
    );
  }

  async function sendNotification() {
    setError(null);
    setResult(null);
    if (selected.length === 0) {
      setError("Selecione pelo menos um usuário.");
      return;
    }
    if (!title.trim() || !body.trim()) {
      setError("Preencha o título e a mensagem.");
      return;
    }
    const withoutPush = selected.length - selectedPushEligible;
    const warning =
      withoutPush > 0
        ? ` ${withoutPush} receberá(ão) apenas na central interna porque não possui(em) push ativo.`
        : "";
    if (
      !window.confirm(
        `Enviar esta notificação para ${selected.length} usuário(s)?${warning}`,
      )
    ) {
      return;
    }

    setSending(true);
    try {
      const signature = JSON.stringify({
        userIds: selected.map((user) => user.id).sort(),
        title: title.trim(),
        body: body.trim(),
        actionUrl: actionUrl.trim() || "/dashboard",
      });
      if (requestIdRef.current?.signature !== signature) {
        requestIdRef.current = {
          id: crypto.randomUUID(),
          signature,
        };
      }
      const response = await fetch("/api/admin/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestIdRef.current.id,
          userIds: selected.map((user) => user.id),
          title: title.trim(),
          body: body.trim(),
          actionUrl: actionUrl.trim() || "/dashboard",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const message = Array.isArray(data.message)
          ? data.message[0]
          : (data.message ?? data.error);
        throw new Error(message ?? "Falha ao enviar notificação");
      }
      setResult(data as SendResponse);
      requestIdRef.current = null;
      setTitle("");
      setBody("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao enviar notificação");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#d95f3f]">
            Web Push
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-white">
            Notificações
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#7e919d]">
            Envie para um ou mais usuários e acompanhe a capacidade observada
            de cada dispositivo. “PWA detectada” significa uso recente em modo
            instalado, não confirmação permanente do ícone.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <SummaryCard
            icon={<Smartphone className="h-4 w-4" />}
            label="PWA detectada"
            value={summary.pwaDetected}
          />
          <SummaryCard
            icon={<BellRing className="h-4 w-4" />}
            label="Push ativo"
            value={summary.pushEligible}
          />
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_430px]">
        <section className="overflow-hidden rounded-2xl border border-[#24313a] bg-[#111820]">
          <div className="border-b border-[#24313a] p-4">
            <div className="flex flex-wrap gap-2">
              <label className="relative min-w-64 flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#667b88]" />
                <span className="sr-only">Buscar usuário</span>
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar por nome ou e-mail"
                  className="w-full rounded-lg border border-[#293844] bg-[#0b1014] py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-[#526572] focus:border-[#d95f3f]/70"
                />
              </label>
              {([
                ["all", "Todos"],
                ["push", "Push ativo"],
                ["pwa", "PWA detectada"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setFilter(value);
                    setPage(1);
                  }}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    filter === value
                      ? "border-[#d95f3f] bg-[#2a1510] text-white"
                      : "border-[#293844] bg-[#0b1014] text-[#94a7b3] hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-[460px] overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="border-b border-[#24313a] bg-[#0d1419] text-[10px] uppercase tracking-[0.16em] text-[#667b88]">
                <tr>
                  <th className="w-12 px-4 py-3" />
                  <th className="px-3 py-3">Usuário</th>
                  <th className="px-3 py-3">Uso como app</th>
                  <th className="px-3 py-3">Push</th>
                  <th className="px-3 py-3">Última observação</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-20 text-center text-sm text-[#7e919d]">
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                      Carregando usuários…
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-20 text-center text-sm text-[#7e919d]">
                      Nenhum usuário encontrado.
                    </td>
                  </tr>
                ) : (
                  users.map((user) => {
                    const checked = selected.some((item) => item.id === user.id);
                    return (
                      <tr
                        key={user.id}
                        className="border-b border-[#1b252d] last:border-0 hover:bg-[#142029]"
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${user.name}`}
                            checked={checked}
                            onChange={() => toggleUser(user)}
                            className="h-4 w-4 accent-[#d95f3f]"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <p className="max-w-64 truncate text-sm font-medium text-white">
                            {user.name}
                          </p>
                          <p className="max-w-64 truncate text-xs text-[#7e919d]">
                            {user.email}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge
                            active={user.pwaDetected}
                            activeLabel={`Detectada · ${platformLabel(user.platform)}`}
                            inactiveLabel="Não detectada"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge
                            active={user.pushEligible}
                            activeLabel={`${user.activeSubscriptions} dispositivo(s)`}
                            inactiveLabel={permissionLabel(user.pushPermission)}
                          />
                        </td>
                        <td className="px-3 py-3 text-xs text-[#7e919d]">
                          {formatLastSeen(user.lastSeenAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <footer className="flex items-center justify-between border-t border-[#24313a] px-4 py-3 text-xs text-[#7e919d]">
            <span>{total} usuário(s)</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                className="rounded-md border border-[#293844] p-1.5 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span>{page} / {totalPages}</span>
              <button
                type="button"
                aria-label="Próxima página"
                disabled={page >= totalPages}
                onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                className="rounded-md border border-[#293844] p-1.5 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </footer>
        </section>

        <section className="h-fit rounded-2xl border border-[#24313a] bg-[#111820] p-5 xl:sticky xl:top-20">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#d95f3f]">
            Envio manual
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Criar notificação
          </h2>
          <p className="mt-1 text-xs text-[#7e919d]">
            {selected.length} selecionado(s) · {selectedPushEligible} com push ativo
          </p>

          <div className="mt-4 max-h-24 overflow-auto">
            <div className="flex flex-wrap gap-1.5">
              {selected.length === 0 ? (
                <span className="text-xs text-[#667b88]">Nenhum destinatário.</span>
              ) : (
                selected.map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => toggleUser(user)}
                    className="rounded-full border border-[#28414f] bg-[#11202a] px-2 py-1 text-[11px] text-[#d9e6ed]"
                  >
                    {user.email} ×
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <Field label="Título" count={`${title.length}/80`}>
              <input
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex.: Novidade na OrbMetrics"
                className={inputClassName}
              />
            </Field>
            <Field label="Mensagem" count={`${body.length}/240`}>
              <textarea
                value={body}
                maxLength={240}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Escreva uma mensagem curta e objetiva."
                className={`${inputClassName} min-h-28 resize-y`}
              />
            </Field>
            <Field label="Destino ao tocar">
              <input
                value={actionUrl}
                maxLength={500}
                onChange={(event) => setActionUrl(event.target.value)}
                placeholder="/dashboard"
                className={inputClassName}
              />
            </Field>

            {error && (
              <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                {error}
              </div>
            )}
            {result && (
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-3 text-sm text-emerald-300">
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  Notificação registrada
                </p>
                <p className="mt-1 text-xs leading-relaxed text-emerald-200/80">
                  {result.notificationsCreated} criada(s), {result.pushEligible} com
                  push ativo e {result.notPushEligible} apenas na central interna.
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={sending || selected.length === 0}
              onClick={() => void sendNotification()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#d95f3f] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#c65337] disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? "Registrando…" : "Enviar notificação"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

const inputClassName =
  "w-full rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-sm text-white outline-none placeholder:text-[#526572] focus:border-[#d95f3f]/70";

function SummaryCard(props: {
  icon: React.ReactNode;
  label: string;
  value: number;
}) {
  return (
    <div className="min-w-36 rounded-xl border border-[#24313a] bg-[#111820] px-3 py-2">
      <div className="flex items-center gap-2 text-[#7e919d]">
        {props.icon}
        <span className="text-[10px] uppercase tracking-wide">{props.label}</span>
      </div>
      <p className="mt-1 text-xl font-semibold text-white">{props.value}</p>
    </div>
  );
}

function StatusBadge(props: {
  active: boolean;
  activeLabel: string;
  inactiveLabel: string;
}) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-1 text-[11px] ${
      props.active
        ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
        : "border-[#33414b] bg-[#10171c] text-[#7e919d]"
    }`}>
      {props.active ? props.activeLabel : props.inactiveLabel}
    </span>
  );
}

function Field(props: {
  label: string;
  count?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
        {props.label}
        {props.count && <span className="font-normal normal-case">{props.count}</span>}
      </span>
      {props.children}
    </label>
  );
}

function platformLabel(platform: AdminPushUser["platform"]): string {
  if (platform === "IOS") return "iOS";
  if (platform === "ANDROID") return "Android";
  if (platform === "DESKTOP") return "Desktop";
  return "Outro";
}

function permissionLabel(permission: AdminPushUser["pushPermission"]): string {
  if (permission === "DENIED") return "Permissão negada";
  if (permission === "DEFAULT") return "Não solicitado";
  if (permission === "UNSUPPORTED") return "Sem suporte";
  return "Push inativo";
}

function formatLastSeen(value: string | null): string {
  if (!value) return "Nunca";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}
