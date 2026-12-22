"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { format, subYears } from "date-fns";
import { ChevronDown, ChevronRight } from "lucide-react";

function todayLocal(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function minDateLocal(): string {
  return format(subYears(new Date(), 1), "yyyy-MM-dd");
}

interface MarketplaceAccount {
  id: string;
  marketplace: string;
  externalId: string;
  sellerName: string | null;
  syncStatus: string;
  tokenStatus: string;
  isActive: boolean;
  lastSyncAt: string | null;
  taxConfiguredAt: string | null;
  hasProductAds: boolean;
  createdAt: string;
}

interface AdminUser {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  emailVerifiedAt: string | null;
  timezone: string;
  role: string;
  createdAt: string;
  marketplaceAccounts: MarketplaceAccount[];
  presence: AdminUserPresence | null;
}

interface UserListData {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

interface AdminUserPresence {
  isOnline: boolean;
  isMember: boolean;
  ownerId: string | null;
  ownerName: string | null;
  activeConnections: number;
  connectedAt: string;
  lastSeenAt: string;
  currentPaths: string[];
}

interface AdminPresenceUser extends AdminUserPresence {
  id: string;
  name: string;
  email: string;
  role: string;
  ownerEmail: string | null;
  ownerMarketplaces: Array<{
    id: string;
    marketplace: string;
    externalId: string;
    sellerName: string | null;
    isActive: boolean;
    syncStatus: string;
    tokenStatus: string;
  }>;
  userAgents: string[];
  ips: string[];
}

interface AdminPresenceData {
  users: AdminPresenceUser[];
  totalUsers: number;
  totalConnections: number;
  generatedAt: string;
}

interface SyncModalState {
  userId: string;
  userName: string;
  accounts: MarketplaceAccount[];
  dateFrom: string;
  dateTo: string;
}

const ALL_ACCOUNTS_VALUE = "__all__";

function marketplaceLabel(value: string): string {
  if (value === "MERCADO_LIVRE") return "Mercado Livre";
  if (value === "SHOPEE") return "Shopee";
  if (value === "AMAZON") return "Amazon";
  if (value === "MAGALU") return "Magalu";
  return value;
}

function marketplaceShort(value: string): string {
  if (value === "MERCADO_LIVRE") return "ML";
  if (value === "SHOPEE") return "Shopee";
  if (value === "AMAZON") return "Amazon";
  if (value === "MAGALU") return "Magalu";
  return value;
}

function accountLabel(account: MarketplaceAccount): string {
  const seller = account.sellerName || account.externalId;
  return `${marketplaceLabel(account.marketplace)} · ${seller}`;
}

function sellerDisplay(account: MarketplaceAccount): string {
  return account.sellerName || account.externalId;
}

function requiresTaxSetup(account: MarketplaceAccount): boolean {
  return (
    account.isActive && !account.lastSyncAt && account.taxConfiguredAt === null
  );
}

function formatDateTime(value: string | null): string {
  if (!value) return "Nunca";
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SyncModal({
  state,
  onClose,
  onConfirm,
}: {
  state: SyncModalState;
  onClose: () => void;
  onConfirm: (
    userId: string,
    dateFrom: string,
    dateTo: string,
    marketplaceAccountId?: string,
  ) => void;
}) {
  const activeAccounts = state.accounts.filter((account) => account.isActive);
  const [dateFrom, setDateFrom] = useState(state.dateFrom);
  const [dateTo, setDateTo] = useState(state.dateTo);
  const [selectedAccountId, setSelectedAccountId] = useState(
    activeAccounts[0]?.id ?? ALL_ACCOUNTS_VALUE,
  );
  const min = minDateLocal();
  const today = todayLocal();
  const hasActiveAccounts = activeAccounts.length > 0;

  function handleConfirm() {
    if (!dateFrom || !dateTo || !hasActiveAccounts) return;
    onConfirm(
      state.userId,
      dateFrom,
      dateTo,
      selectedAccountId === ALL_ACCOUNTS_VALUE ? undefined : selectedAccountId,
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-[#1a1a1a] border border-[#333] rounded-lg shadow-2xl w-96 p-5">
        <p className="text-sm font-semibold text-white mb-1">Forçar sync</p>
        <p className="text-[11px] text-neutral-500 mb-4 truncate">{state.userName}</p>

        <div className="flex flex-col gap-3 mb-5">
          <div>
            <label className="text-[10px] uppercase tracking-wide text-neutral-500 block mb-1">
              Conta
            </label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              disabled={!hasActiveAccounts}
              className="w-full bg-[#111] border border-[#333] rounded px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-indigo-500/50 disabled:opacity-50"
            >
              {!hasActiveAccounts && (
                <option value={ALL_ACCOUNTS_VALUE}>Sem contas ativas</option>
              )}
              {activeAccounts.length > 1 && (
                <option value={ALL_ACCOUNTS_VALUE}>Todas as contas ativas</option>
              )}
              {activeAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {accountLabel(account)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-wide text-neutral-500 block mb-1">
              Data inicial (GMT-3)
            </label>
            <input
              type="date"
              value={dateFrom}
              min={min}
              max={dateTo || today}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-[#111] border border-[#333] rounded px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-indigo-500/50"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-wide text-neutral-500 block mb-1">
              Data final (GMT-3)
            </label>
            <input
              type="date"
              value={dateTo}
              min={dateFrom || min}
              max={today}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full bg-[#111] border border-[#333] rounded px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-indigo-500/50"
            />
          </div>
        </div>

        <p className="text-[10px] text-neutral-600 mb-4">
          {hasActiveAccounts
            ? "Limite: até 1 ano atrás. Datas interpretadas em GMT-3."
            : "Este usuário não tem conta marketplace ativa para sincronizar."}
        </p>

        <div className="flex gap-2 justify-end">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-neutral-400 bg-[#2a2a2a] border border-[#333] rounded hover:bg-[#333]"
          >
            Cancelar
          </button>
          <button
            onClick={handleConfirm}
            disabled={!dateFrom || !dateTo || !hasActiveAccounts}
            className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Executar sync
          </button>
        </div>
      </div>
    </div>
  );
}

function formatLastSeen(value: string): string {
  const seconds = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 1000),
  );
  if (seconds < 10) return "agora";
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `há ${minutes}min`;
}

function primaryPath(paths: string[]): string {
  return paths[0] ?? "/dashboard";
}

function MarketplaceChip({ account }: { account: MarketplaceAccount }) {
  const invalid = account.tokenStatus === "invalid";
  return (
    <span
      title={accountLabel(account)}
      className={`inline-flex max-w-[180px] items-center gap-1 truncate rounded border px-1.5 py-0.5 text-[10px] ${
        !account.isActive
          ? "border-[#333] bg-[#1f1f1f] text-neutral-600"
          : invalid
            ? "border-red-500/20 bg-red-500/10 text-red-400"
            : "border-indigo-500/20 bg-indigo-500/10 text-indigo-300"
      }`}
    >
      <span className="font-semibold">{marketplaceShort(account.marketplace)}</span>
      <span className="truncate opacity-80">· {sellerDisplay(account)}</span>
    </span>
  );
}

function syncStatusLabel(status: string): string {
  switch (status) {
    case "completed":
      return "Sync ok";
    case "syncing":
      return "Sincronizando";
    case "error":
      return "Erro sync";
    case "pending":
      return "Sync pendente";
    default:
      return status;
  }
}

export default function AdminUsersPage() {
  const [data, setData] = useState<UserListData | null>(null);
  const [presence, setPresence] = useState<AdminPresenceData | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [marketplaceFilter, setMarketplaceFilter] = useState("");
  const [page, setPage] = useState(1);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [syncModal, setSyncModal] = useState<SyncModalState | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchUsers = useCallback(
    async (q: string, role: string, mp: string, p: number) => {
      const params = new URLSearchParams({ page: String(p), pageSize: "20" });
      if (q) params.append("search", q);
      if (role) params.append("role", role);
      if (mp) params.append("hasMarketplace", mp);
      try {
        const res = await fetch(`/api/admin/users?${params.toString()}`);
        if (res.ok) setData((await res.json()) as UserListData);
      } catch {
        // ignore
      }
    },
    [],
  );

  const fetchPresence = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/presence");
      if (res.ok) setPresence((await res.json()) as AdminPresenceData);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(
      () => void fetchUsers(search, roleFilter, marketplaceFilter, page),
      300,
    );
  }, [search, roleFilter, marketplaceFilter, page, fetchUsers]);

  useEffect(() => {
    void fetchPresence();
    const interval = setInterval(() => void fetchPresence(), 15000);
    return () => clearInterval(interval);
  }, [fetchPresence]);

  function openSyncModal(user: AdminUser) {
    setMenuOpen(null);
    const from = new Date();
    from.setDate(from.getDate() - 7);
    setSyncModal({
      userId: user.id,
      userName: user.name,
      accounts: user.marketplaceAccounts,
      dateFrom: format(from, "yyyy-MM-dd"),
      dateTo: todayLocal(),
    });
  }

  async function executeSync(
    userId: string,
    dateFrom: string,
    dateTo: string,
    marketplaceAccountId?: string,
  ) {
    setSyncModal(null);
    await fetch(`/api/admin/users/${userId}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dateFrom,
        dateTo,
        ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
      }),
    });
  }

  async function clearCache(userId: string) {
    await fetch(`/api/admin/users/${userId}/clear-cache`, { method: "POST" });
    setMenuOpen(null);
  }

  const totalPages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const presenceByUserId = new Map(
    presence?.users.map((user) => [user.id, user]) ?? [],
  );

  return (
    <div>
      {syncModal && (
        <SyncModal
          state={syncModal}
          onClose={() => setSyncModal(null)}
          onConfirm={executeSync}
        />
      )}

      <div className="mb-4 rounded-md border border-[#2a2a2a] bg-[#111]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242424] px-3 py-2">
          <div>
            <p className="text-sm font-semibold text-white">
              Online agora: {presence?.totalUsers ?? "..."} usuários
            </p>
            <p className="text-[10px] text-neutral-600">
              {presence
                ? `${presence.totalConnections} conexão(ões) SSE ativa(s)`
                : "Carregando presença..."}
            </p>
          </div>
          <button
            onClick={() => void fetchPresence()}
            className="rounded border border-[#333] bg-[#1a1a1a] px-2.5 py-1.5 text-xs text-neutral-300 hover:bg-[#242424]"
          >
            Atualizar
          </button>
        </div>

        {!presence ? (
          <p className="px-3 py-3 text-xs text-neutral-600">Carregando...</p>
        ) : presence.users.length === 0 ? (
          <p className="px-3 py-3 text-xs text-neutral-600">
            Nenhum usuário com aba aberta no dashboard.
          </p>
        ) : (
          <div className="grid gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
            {presence.users.slice(0, 6).map((user) => (
              <div
                key={user.id}
                className="rounded border border-[#242424] bg-[#151515] px-3 py-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">
                      {user.name}
                    </p>
                    <p className="truncate text-[10px] text-neutral-500">
                      {user.email}
                    </p>
                  </div>
                  <span className="shrink-0 rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-400">
                    Online
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] text-neutral-500">
                  <span className="rounded bg-[#202020] px-1.5 py-0.5">
                    {user.activeConnections} aba(s)
                  </span>
                  {user.isMember && (
                    <span className="rounded bg-[#202020] px-1.5 py-0.5">
                      Funcionário de {user.ownerName ?? user.ownerEmail ?? "-"}
                    </span>
                  )}
                  <span className="rounded bg-[#202020] px-1.5 py-0.5">
                    {primaryPath(user.currentPaths)}
                  </span>
                  <span className="rounded bg-[#202020] px-1.5 py-0.5">
                    {formatLastSeen(user.lastSeenAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 items-center justify-between mb-3">
        <p className="text-sm font-semibold text-white">
          {data?.total ?? "..."} usuários
        </p>
        <div className="flex gap-2 items-center">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="bg-[#1a1a1a] border border-[#2a2a2a] rounded px-2 py-1.5 text-xs text-neutral-300 outline-none"
          >
            <option value="">Todos os roles</option>
            <option value="USER">USER</option>
            <option value="ADMIN">ADMIN</option>
          </select>
          <select
            value={marketplaceFilter}
            onChange={(e) => {
              setMarketplaceFilter(e.target.value);
              setPage(1);
            }}
            className="bg-[#1a1a1a] border border-[#2a2a2a] rounded px-2 py-1.5 text-xs text-neutral-300 outline-none"
          >
            <option value="">Todos os marketplaces</option>
            <option value="true">Com marketplace</option>
            <option value="false">Sem marketplace</option>
          </select>
          <input
            type="text"
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="bg-[#1a1a1a] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-neutral-300 outline-none w-52 focus:border-indigo-500/40"
          />
        </div>
      </div>

      <div className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-md overflow-hidden">
        <div className="hidden lg:grid grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1.5fr)_minmax(0,1.8fr)_110px_90px_44px] gap-2 px-3 py-2 border-b border-[#2a2a2a] bg-[#111]">
          {[
            "",
            "Usuário",
            "Contato",
            "Marketplaces",
            "Status",
            "Cadastro",
            "",
          ].map((h) => (
            <p
              key={h || "expand"}
              className="text-[9px] uppercase tracking-wide text-neutral-600"
            >
              {h}
            </p>
          ))}
        </div>

        {!data ? (
          <p className="text-xs text-neutral-600 text-center py-6">Carregando...</p>
        ) : data.users.length === 0 ? (
          <p className="text-xs text-neutral-600 text-center py-6">
            Nenhum usuário encontrado
          </p>
        ) : (
          data.users.map((user) => {
            const isAdmin = user.role === "ADMIN";
            const online =
              user.presence ?? presenceByUserId.get(user.id) ?? null;
            const expanded = expandedId === user.id;
            const accounts = user.marketplaceAccounts;
            const activeAccounts = accounts.filter((a) => a.isActive);

            return (
              <div key={user.id} className="border-b border-[#1f1f1f]">
                <div className="grid grid-cols-1 gap-3 px-3 py-3 lg:grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1.5fr)_minmax(0,1.8fr)_110px_90px_44px] lg:items-center lg:gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedId(expanded ? null : user.id)
                    }
                    className="flex h-7 w-7 items-center justify-center rounded border border-[#333] bg-[#151515] text-neutral-400 hover:text-neutral-200"
                    aria-label={expanded ? "Recolher" : "Expandir"}
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs text-white font-medium truncate">
                        {user.name}
                      </p>
                      {isAdmin ? (
                        <span className="text-[9px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded">
                          ADMIN
                        </span>
                      ) : (
                        <span className="text-[9px] text-neutral-600 bg-[#2a2a2a] border border-[#333] px-1.5 py-0.5 rounded">
                          USER
                        </span>
                      )}
                    </div>
                    {online?.isMember && (
                      <p className="mt-0.5 truncate text-[9px] text-neutral-600">
                        Funcionário de {online.ownerName ?? "-"}
                      </p>
                    )}
                    <p className="mt-0.5 truncate text-[9px] text-neutral-600">
                      {user.timezone}
                    </p>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <p className="text-xs text-neutral-400 truncate">{user.email}</p>
                    {user.phoneNumber && (
                      <p className="text-[10px] text-neutral-500 truncate">
                        {user.phoneNumber}
                      </p>
                    )}
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] ${
                        user.emailVerifiedAt
                          ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                          : "border-amber-500/20 bg-amber-500/10 text-amber-400"
                      }`}
                    >
                      {user.emailVerifiedAt
                        ? "E-mail verificado"
                        : "E-mail pendente"}
                    </span>
                  </div>

                  <div className="min-w-0">
                    {activeAccounts.length === 0 ? (
                      <span className="text-[10px] text-neutral-600">
                        Sem marketplace ativo
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {activeAccounts.map((account) => (
                          <MarketplaceChip key={account.id} account={account} />
                        ))}
                      </div>
                    )}
                    {accounts.some((a) => !a.isActive) && (
                      <p className="mt-1 text-[9px] text-neutral-600">
                        +{accounts.filter((a) => !a.isActive).length} inativa(s)
                      </p>
                    )}
                  </div>

                  <div>
                    {online ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="inline-flex w-fit items-center gap-1 rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          Online
                        </span>
                        <span className="truncate text-[9px] text-neutral-600">
                          {online.activeConnections} aba(s)
                        </span>
                        <span className="truncate text-[9px] text-neutral-600">
                          {primaryPath(online.currentPaths)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[9px] text-neutral-600">Offline</span>
                    )}
                  </div>

                  <p className="text-[10px] text-neutral-500">
                    {new Date(user.createdAt).toLocaleDateString("pt-BR")}
                  </p>

                  <div className="flex justify-end relative">
                    {!isAdmin && (
                      <>
                        <button
                          onClick={() =>
                            setMenuOpen(menuOpen === user.id ? null : user.id)
                          }
                          className="w-7 h-7 bg-[#2a2a2a] border border-[#333] rounded flex items-center justify-center text-xs text-neutral-500 hover:text-neutral-300"
                        >
                          ⋯
                        </button>
                        {menuOpen === user.id && (
                          <div className="absolute right-0 top-8 z-10 bg-[#1a1a1a] border border-[#333] rounded shadow-lg min-w-40">
                            <button
                              onClick={() => openSyncModal(user)}
                              className="w-full text-left px-3 py-2 text-xs text-neutral-300 hover:bg-[#2a2a2a]"
                            >
                              Forçar sync
                            </button>
                            <form
                              action={`/api/admin/users/${encodeURIComponent(user.id)}/support-access`}
                              method="post"
                              target="_blank"
                              rel="noopener"
                            >
                              <button
                                type="submit"
                                className="w-full px-3 py-2 text-left text-xs text-neutral-300 hover:bg-[#2a2a2a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                              >
                                Acessar conta
                              </button>
                            </form>
                            <button
                              onClick={() => void clearCache(user.id)}
                              className="w-full text-left px-3 py-2 text-xs text-neutral-300 hover:bg-[#2a2a2a]"
                            >
                              Limpar cache
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-[#242424] bg-[#121212] px-3 py-3">
                    {accounts.length === 0 ? (
                      <p className="text-[11px] text-neutral-600">
                        Nenhuma conta marketplace vinculada.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {accounts.map((account) => (
                          <div
                            key={account.id}
                            className="rounded-lg border border-[#2a2a2a] bg-[#161616] px-3 py-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-white">
                                  {marketplaceLabel(account.marketplace)}
                                </p>
                                <p className="mt-0.5 text-[11px] text-neutral-400 truncate">
                                  {sellerDisplay(account)}
                                </p>
                                <p className="mt-0.5 text-[10px] text-neutral-600">
                                  ID externo: {account.externalId}
                                </p>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[9px] ${
                                    account.isActive
                                      ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                                      : "border-[#333] bg-[#1f1f1f] text-neutral-500"
                                  }`}
                                >
                                  {account.isActive ? "Ativa" : "Inativa"}
                                </span>
                                <span className="rounded border border-[#333] bg-[#1f1f1f] px-1.5 py-0.5 text-[9px] text-neutral-400">
                                  {syncStatusLabel(account.syncStatus)}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[9px] ${
                                    account.tokenStatus === "invalid"
                                      ? "border-red-500/20 bg-red-500/10 text-red-400"
                                      : account.tokenStatus === "healthy"
                                        ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                                        : "border-[#333] bg-[#1f1f1f] text-neutral-500"
                                  }`}
                                >
                                  Token {account.tokenStatus}
                                </span>
                                {requiresTaxSetup(account) && (
                                  <span className="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[9px] text-amber-400">
                                    Imposto pendente
                                  </span>
                                )}
                                {account.hasProductAds && (
                                  <span className="rounded border border-violet-500/20 bg-violet-500/10 px-1.5 py-0.5 text-[9px] text-violet-300">
                                    Product Ads
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-neutral-500">
                              <span>
                                Último sync: {formatDateTime(account.lastSyncAt)}
                              </span>
                              <span>
                                Conectada em:{" "}
                                {new Date(account.createdAt).toLocaleDateString(
                                  "pt-BR",
                                )}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        <div className="flex justify-between items-center px-3 py-2 bg-[#111]">
          <p className="text-[9px] text-neutral-600">
            {data
              ? `Mostrando ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.total)} de ${data.total}`
              : ""}
          </p>
          <div className="flex gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="w-6 h-5 bg-[#2a2a2a] rounded text-xs text-neutral-500 disabled:opacity-30"
            >
              ‹
            </button>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => i + 1).map(
              (p) => (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={`w-6 h-5 rounded text-xs font-medium ${
                    p === page
                      ? "bg-red-600 text-white"
                      : "bg-[#2a2a2a] text-neutral-500"
                  }`}
                >
                  {p}
                </button>
              ),
            )}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="w-6 h-5 bg-[#2a2a2a] rounded text-xs text-neutral-500 disabled:opacity-30"
            >
              ›
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
