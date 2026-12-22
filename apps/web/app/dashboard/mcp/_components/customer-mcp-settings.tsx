"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  CircleCheck,
  Copy,
  ExternalLink,
  Loader2,
  LockKeyhole,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/store/auth.store";

type Overview = {
  eligible: boolean;
  ineligibleReason: string | null;
  entitlement: { plan: "PRO" | "SCALE" | string; source: string; endsAt: string | null } | null;
  isMember: boolean;
  ownerName: string | null;
  endpointUrl: string | null;
  limits: { maxActiveConnections: number; maxExpiryDays: number; defaultExpiryDays: number; maxAccounts: number };
  tools: Array<{ name: string; group: string; requiredPermissions: string[]; allowed: boolean }>;
  accounts: Array<{ id: string; marketplace: string; label: string }>;
  canRevokeTeamConnections: boolean;
  copy: { freshness: string; revocation: string };
};
type Connection = {
  id: string; name: string; status: "ACTIVE" | "EXPIRED" | "REVOKED";
  createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null;
  tokenHint: string;
  accounts: Array<{ id: string; marketplace: string; label: string }>;
  owner?: { userId: string; name: string | null; isOwner: boolean } | null;
};
type ConnectionList = { items: Connection[] };
type CreateResult = { connection: Connection; token: string };
type SetupClient = "codex" | "claude";

const TOOL_LABELS: Record<string, string> = {
  list_accounts: "Listar contas", get_sales_overview: "Resumo de vendas",
  get_sales_trend: "Tendência de vendas", get_top_products: "Produtos mais vendidos",
  get_ads_overview: "Resumo de publicidade", list_ad_campaigns: "Listar campanhas",
  get_ad_campaign_detail: "Detalhe da campanha", get_ad_items_performance: "Desempenho de anúncios",
  get_financial_dre: "Demonstrativo financeiro", list_financial_entries: "Lançamentos financeiros",
};
const FRESHNESS_COPY = "A OrbMetrics sincroniza os dados de forma recorrente. Esta resposta usa os dados disponíveis na última sincronização ou apuração aplicável e não representa necessariamente o estado do marketplace em tempo real.";
const REVOKE_COPY = "Revogar interrompe novas consultas imediatamente.";
const CLIENT_DOCS: Record<SetupClient, string> = {
  codex: "https://developers.openai.com/resources/docs-mcp",
  claude: "https://code.claude.com/docs/en/mcp",
};

async function readJson<T>(response: Response): Promise<T> {
  const value = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof value?.code === "string" ? value.code : null;
    const message = typeof value?.message === "string" ? value.message : "Não foi possível concluir a solicitação.";
    throw Object.assign(new Error(message), { code });
  }
  return value as T;
}

function date(value: string | null, timezone: string) {
  if (!value) return "Ainda não utilizada";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return "Indisponível";
  try { return parsed.toLocaleString("pt-BR", { timeZone: timezone }); }
  catch { return parsed.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }); }
}

function marketplaceLabel(value: string) {
  return ({
    MERCADO_LIVRE: "Mercado Livre",
    SHOPEE: "Shopee",
    AMAZON: "Amazon",
    MAGALU: "Magalu",
  } as Record<string, string>)[value] ?? value;
}

function setupCommand(client: SetupClient, endpointUrl: string, token: string) {
  if (client === "codex") {
    return `export ORBMETRICS_MCP_TOKEN='${token}'\ncodex mcp add orbmetrics --url '${endpointUrl}' --bearer-token-env-var ORBMETRICS_MCP_TOKEN`;
  }
  return `claude mcp add --transport http --scope user orbmetrics '${endpointUrl}' --header 'Authorization: Bearer ${token}'`;
}

export function CustomerMcpSettings() {
  const user = useAuthStore((state) => state.user);
  const supportAccess = user?.authPurpose === "support_access";
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const [overview, setOverview] = useState<Overview | null>(null);
  const [items, setItems] = useState<Connection[]>([]);
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("30");
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [setupClient, setSetupClient] = useState<SetupClient>("codex");
  const [copiedTarget, setCopiedTarget] = useState<"token" | "command" | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [pendingRevocation, setPendingRevocation] = useState<Connection | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const listRequestSequence = useRef(0);

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  const loadOverview = useCallback(async () => {
    if (supportAccess) { setLoading(false); setOverview(null); return; }
    setLoading(true); setOverviewError(null);
    setOverview(null);
    try {
      const result = await readJson<Overview>(await fetch("/api/mcp-connections/overview", { cache: "no-store" }));
      setOverview(result);
      setExpiresInDays(String(result.limits.defaultExpiryDays));
    } catch (cause) {
      setOverviewError(cause instanceof Error ? cause.message : "Não foi possível carregar as conexões.");
    } finally { setLoading(false); }
  }, [supportAccess]);

  const loadItems = useCallback(async (targetScope = scope) => {
    if (supportAccess) {
      listRequestSequence.current += 1;
      setItems([]);
      setListLoading(false);
      return;
    }
    const requestSequence = ++listRequestSequence.current;
    setListLoading(true);
    setListError(null);
    setItems([]);
    try {
      const result = await readJson<ConnectionList>(await fetch(`/api/mcp-connections?scope=${targetScope}`, { cache: "no-store" }));
      if (requestSequence === listRequestSequence.current) setItems(result.items);
    } catch (cause) {
      if (requestSequence === listRequestSequence.current) {
        setItems([]);
        setListError(cause instanceof Error ? cause.message : "Não foi possível carregar a lista.");
      }
    } finally {
      if (requestSequence === listRequestSequence.current) setListLoading(false);
    }
  }, [scope, supportAccess]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => { void loadItems(scope); }, [loadItems, scope]);

  const accountCount = accountIds.length;
  const hasReadableTool = Boolean(overview?.tools.some((tool) => tool.requiredPermissions.length > 0 && tool.allowed));
  const expiryChoices = overview
    ? [...new Set([7, 30, 60, 90, overview.limits.defaultExpiryDays])]
        .filter((days) => days <= overview.limits.maxExpiryDays)
        .sort((left, right) => left - right)
    : [];

  async function createConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setActionError(null); setNotice(null);
    if (!overview?.eligible || !overview.endpointUrl || !consent || accountCount === 0 || accountCount > overview.limits.maxAccounts) return;
    setCreating(true);
    setNewToken(null);
    try {
      const result = await readJson<CreateResult>(await fetch("/api/mcp-connections", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), expiresInDays: Number(expiresInDays), accountIds, consent: true }),
      }));
      setNewToken(result.token);
      setCopiedTarget(null);
      setName(""); setConsent(false); setAccountIds([]);
      if (scope === "mine") await loadItems("mine");
      else setScope("mine");
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Não foi possível criar a conexão.");
    } finally { setCreating(false); }
  }

  async function revoke(connection: Connection) {
    setRevokingId(connection.id); setActionError(null);
    try {
      const response = await fetch(`/api/mcp-connections/${encodeURIComponent(connection.id)}`, { method: "DELETE" });
      if (!response.ok) await readJson(response);
      setPendingRevocation(null);
      await loadItems(scope);
      setNotice(`${connection.name} foi revogada.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Não foi possível revogar a conexão.");
    } finally { setRevokingId(null); }
  }

  async function copySetupValue(target: "token" | "command", value: string) {
    try { await navigator.clipboard.writeText(value); setCopiedTarget(target); }
    catch {
      setActionError(target === "token"
        ? "Não foi possível copiar. Selecione o token e copie manualmente."
        : "Não foi possível copiar o comando. Selecione o conteúdo e copie manualmente.");
    }
  }

  if (supportAccess) return <p role="status" className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">A gestão de conexões MCP não fica disponível durante o acesso de suporte.</p>;

  const canCreate = Boolean(overview?.eligible && overview.endpointUrl && hasReadableTool);
  const clientCommand = newToken && overview?.endpointUrl
    ? setupCommand(setupClient, overview.endpointUrl, newToken)
    : null;

  return (
    <div className="space-y-5" aria-busy={loading || creating || listLoading}>
      {loading ? <div role="status" className="flex min-h-20 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Carregando disponibilidade e conexões…</div> : null}
      {overviewError || (actionError && !pendingRevocation) ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <p>{overviewError ?? actionError}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => { void loadOverview(); void loadItems(scope); }}><RefreshCw className="size-4" aria-hidden="true" />Tentar novamente</Button>
        </div>
      ) : null}
      {notice ? <p ref={noticeRef} tabIndex={-1} role="status" className="border-l-2 border-success pl-3 text-sm text-success">{notice}</p> : null}

      {overview ? (
        <>
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/60 py-4 sm:px-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 id="mcp-setup-title" className="text-base font-semibold text-foreground">
                    {newToken ? "Conexão criada. Finalize no seu assistente" : "Como conectar"}
                  </h2>
                  <p className="mt-1 text-sm leading-5 text-muted-foreground">
                    {newToken
                      ? "O token aparece somente agora. Copie o comando do cliente que você usa."
                      : "Crie uma conexão e a OrbMetrics prepara o comando para Codex ou Claude Code."}
                  </p>
                </div>
                {newToken ? <Button type="button" variant="ghost" className="min-h-11 sm:min-h-9" onClick={() => setNewToken(null)}>Fechar</Button> : null}
              </div>
            </CardHeader>
            {newToken && clientCommand ? (
              <CardContent className="space-y-5 p-4 sm:p-5">
                <div className="space-y-2">
                  <Label htmlFor="mcp-created-token">Token da conexão</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input id="mcp-created-token" readOnly aria-label="Token MCP, exibido uma vez" value={newToken} className="min-h-11 font-mono text-sm" onFocus={(event) => event.currentTarget.select()} />
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => void copySetupValue("token", newToken)}>
                      {copiedTarget === "token" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                      {copiedTarget === "token" ? "Token copiado" : "Copiar token"}
                    </Button>
                  </div>
                </div>
                <div className="space-y-3">
                  <div role="group" aria-label="Cliente MCP" className="flex w-fit max-w-full rounded-lg bg-muted p-1">
                    <Button type="button" variant={setupClient === "codex" ? "secondary" : "ghost"} aria-pressed={setupClient === "codex"} className="min-h-11 sm:min-h-9" onClick={() => { setSetupClient("codex"); setCopiedTarget(null); }}>Codex</Button>
                    <Button type="button" variant={setupClient === "claude" ? "secondary" : "ghost"} aria-pressed={setupClient === "claude"} className="min-h-11 sm:min-h-9" onClick={() => { setSetupClient("claude"); setCopiedTarget(null); }}>Claude Code</Button>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-border bg-background">
                    <textarea
                      aria-label="Comando de configuração MCP"
                      className="block min-h-24 w-full resize-y break-all bg-transparent px-4 py-3 font-mono text-xs leading-5 text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                      readOnly
                      value={clientCommand}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <div className="flex flex-col gap-2 border-t border-border p-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="px-2 text-xs leading-5 text-muted-foreground">O comando contém seu token. Use apenas no seu computador e não compartilhe.</p>
                      <Button type="button" variant="outline" className="min-h-11 shrink-0 sm:min-h-9" onClick={() => void copySetupValue("command", clientCommand)}>
                        {copiedTarget === "command" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                        {copiedTarget === "command" ? "Comando copiado" : "Copiar comando"}
                      </Button>
                    </div>
                  </div>
                  {setupClient === "codex" ? <p className="text-xs leading-5 text-muted-foreground">Mantenha a variável <code className="font-mono">ORBMETRICS_MCP_TOKEN</code> disponível no ambiente em que o Codex é aberto.</p> : null}
                </div>
                <Button
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  render={<a href={CLIENT_DOCS[setupClient]} target="_blank" rel="noreferrer" />}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Abrir guia oficial do {setupClient === "codex" ? "Codex" : "Claude Code"}
                </Button>
              </CardContent>
            ) : (
              <CardContent className="p-0">
                <ol className="grid md:grid-cols-3">
                  {[
                    ["Crie a conexão", "Escolha o nome, a validade e as contas que o assistente poderá consultar."],
                    ["Copie o token", "A credencial é exibida uma única vez, logo após a criação."],
                    ["Execute o comando", "Selecione Codex ou Claude Code e copie a configuração pronta."],
                  ].map(([title, description], index) => (
                    <li key={title} className="flex gap-3 border-b border-border px-4 py-4 last:border-b-0 sm:px-5 md:border-b-0 md:border-r md:last:border-r-0">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border text-xs font-semibold tabular-nums text-muted-foreground" aria-hidden="true">{index + 1}</span>
                      <span><span className="block text-sm font-medium text-foreground">{title}</span><span className="mt-1 block text-sm leading-5 text-muted-foreground">{description}</span></span>
                    </li>
                  ))}
                </ol>
                <div className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                  <p className="text-xs leading-5 text-muted-foreground sm:mr-auto">A finalização acontece no seu computador para que a credencial não seja enviada por links externos.</p>
                  <Button variant="ghost" className="min-h-11 justify-start sm:min-h-9" render={<a href={CLIENT_DOCS.codex} target="_blank" rel="noreferrer" />}><ExternalLink className="size-4" aria-hidden="true" />Guia do Codex</Button>
                  <Button variant="ghost" className="min-h-11 justify-start sm:min-h-9" render={<a href={CLIENT_DOCS.claude} target="_blank" rel="noreferrer" />}><ExternalLink className="size-4" aria-hidden="true" />Guia do Claude Code</Button>
                </div>
              </CardContent>
            )}
          </Card>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
            <Card className="gap-0 py-0 xl:col-start-1 xl:row-start-1">
              <CardHeader className="border-b border-border/60 py-4 sm:px-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 id="mcp-connections-title" className="text-base font-semibold text-foreground">Conexões</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Revise o acesso e o último uso de cada cliente.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="Escopo das conexões" className="flex rounded-lg bg-muted p-1">
                      <Button type="button" variant={scope === "mine" ? "secondary" : "ghost"} aria-pressed={scope === "mine"} className="min-h-11 sm:min-h-9" onClick={() => setScope("mine")}>Minhas conexões</Button>
                      {overview.canRevokeTeamConnections ? <Button type="button" variant={scope === "team" ? "secondary" : "ghost"} aria-pressed={scope === "team"} className="min-h-11 sm:min-h-9" onClick={() => setScope("team")}>Equipe</Button> : null}
                    </div>
                    <Button type="button" variant="outline" size="icon-lg" className="size-11 sm:size-9" onClick={() => void loadItems(scope)} aria-label="Atualizar conexões"><RefreshCw className="size-4" aria-hidden="true" /></Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {listLoading ? <p role="status" className="flex min-h-32 items-center justify-center gap-2 px-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Atualizando conexões…</p> : null}
                {listError ? <div className="px-4 py-5 sm:px-5"><p role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">{listError}</p></div> : null}
                {!listLoading && !listError && items.length === 0 ? <div className="px-4 py-10 text-center sm:px-5"><p className="text-sm font-medium text-foreground">Nenhuma conexão encontrada.</p><p className="mt-1 text-sm text-muted-foreground">Use o formulário desta página para autorizar seu primeiro assistente.</p></div> : null}
                {items.length > 0 ? <ul className="divide-y divide-border">
                  {items.map((connection) => <li key={connection.id} className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="font-medium text-foreground">{connection.name}</h3><span className={connection.status === "ACTIVE" ? "inline-flex h-5 items-center rounded-full border border-success/30 bg-success/10 px-2 text-xs font-medium text-success" : "inline-flex h-5 items-center rounded-full border border-border px-2 text-xs font-medium text-muted-foreground"}>{connection.status === "ACTIVE" ? "Ativa" : connection.status === "EXPIRED" ? "Expirada" : "Revogada"}</span></div>
                      {connection.owner ? <p className="text-sm text-muted-foreground">{connection.owner.name ? `Criada por ${connection.owner.name}${connection.owner.isOwner ? " (titular)" : ""}` : connection.owner.isOwner ? "Criada pelo titular" : "Criada por membro da equipe"}</p> : null}
                      <p className="break-all font-mono text-xs text-muted-foreground">{connection.tokenHint}</p>
                      <p className="text-sm text-muted-foreground">Expira em {date(connection.expiresAt, timezone)} · Último uso: {date(connection.lastUsedAt, timezone)}</p>
                      {connection.revokedAt ? <p className="text-sm text-muted-foreground">Revogada em {date(connection.revokedAt, timezone)}</p> : null}
                      <p className="text-sm text-muted-foreground">{connection.accounts.map((account) => `${account.label} (${marketplaceLabel(account.marketplace)})`).join(", ")}</p>
                    </div>
                    {connection.status === "ACTIVE" ? <Button type="button" variant="destructive" className="min-h-11 self-start sm:min-h-9" disabled={revokingId === connection.id} onClick={() => setPendingRevocation(connection)}><Trash2 className="size-4" aria-hidden="true" />Revogar</Button> : null}
                  </li>)}
                </ul> : null}
                {items.length > 0 ? <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">O horário do último uso pode atrasar até cinco minutos.</p> : null}
              </CardContent>
            </Card>

            <Card className="h-fit gap-0 py-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
              <CardHeader className="border-b border-border/60 py-4">
                <h2 id="mcp-create-title" className="text-base font-semibold text-foreground">Criar conexão</h2>
                <p className="text-sm leading-5 text-muted-foreground">Defina o cliente, o prazo e as contas autorizadas.</p>
              </CardHeader>
              <CardContent className="p-4">
                {canCreate ? <form onSubmit={createConnection} className="space-y-5">
                  <div className="space-y-2"><Label htmlFor="mcp-name">Nome da conexão</Label><Input id="mcp-name" className="min-h-11" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Claude Code no notebook" required disabled={creating} /></div>
                  <div className="space-y-2"><Label htmlFor="mcp-expiry">Expiração</Label><select id="mcp-expiry" value={expiresInDays} onChange={(event) => setExpiresInDays(event.target.value)} disabled={creating} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50">{expiryChoices.map((days) => <option key={days} value={days}>{days} dias</option>)}</select></div>
                  <fieldset className="space-y-3" disabled={creating}>
                    <legend className="text-sm font-medium text-foreground">Contas autorizadas</legend>
                    <p id="mcp-accounts-help" className="text-sm leading-5 text-muted-foreground">Escolha de 1 a {overview.limits.maxAccounts} contas. Contas futuras não entram automaticamente.</p>
                    {overview.accounts.length ? <div className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">{overview.accounts.map((account) => {
                      const checkboxId = `mcp-account-${account.id}`;
                      return <div key={account.id} className="flex min-h-12 items-center gap-3 px-3 py-2"><Checkbox id={checkboxId} checked={accountIds.includes(account.id)} onCheckedChange={(checked) => setAccountIds((previous) => checked ? previous.length < overview.limits.maxAccounts ? [...previous, account.id] : previous : previous.filter((id) => id !== account.id))} aria-describedby="mcp-accounts-help" /><Label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer justify-between leading-5"><span className="min-w-0 break-words">{account.label}</span><span className="shrink-0 text-xs font-normal text-muted-foreground">{marketplaceLabel(account.marketplace)}</span></Label></div>;
                    })}</div> : <p className="rounded-lg border border-border px-3 py-4 text-sm text-muted-foreground">Nenhuma conta está disponível para autorizar.</p>}
                    <p className="text-xs tabular-nums text-muted-foreground">{accountCount} de {overview.limits.maxAccounts} selecionadas</p>
                  </fieldset>
                  <div className="flex items-start gap-3">
                    <Checkbox id="mcp-consent" checked={consent} onCheckedChange={setConsent} disabled={creating} required />
                    <Label htmlFor="mcp-consent" className="cursor-pointer items-start text-sm font-normal leading-5">Autorizo este cliente a consultar as ferramentas listadas e as contas selecionadas. Posso revogar a conexão a qualquer momento.</Label>
                  </div>
                  <Button type="submit" className="min-h-11 w-full" disabled={creating || !consent || !name.trim() || accountCount < 1 || accountCount > overview.limits.maxAccounts}>
                    {creating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}{creating ? "Criando conexão…" : "Criar conexão"}
                  </Button>
                </form> : <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/5 p-3">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-medium text-foreground">Criação indisponível</h3>
                      {!overview.eligible ? <p className="text-sm leading-5 text-muted-foreground">{ineligibleCopy(overview.ineligibleReason)}</p> : !overview.endpointUrl ? <p role="status" className="text-sm leading-5 text-muted-foreground">Não foi possível liberar novas conexões agora. Tente novamente mais tarde.</p> : <p role="status" className="text-sm leading-5 text-muted-foreground">Seu perfil não tem permissão de leitura para criar conexões.</p>}
                    </div>
                  </div>
                  <Button type="button" disabled className="min-h-11 w-full">Criar conexão</Button>
                </div>}
              </CardContent>
            </Card>

            <Card className="gap-0 py-0 xl:col-start-1 xl:row-start-2">
              <CardHeader className="border-b border-border/60 py-4 sm:px-5">
                <h2 id="mcp-tools-title" className="text-base font-semibold text-foreground">Ferramentas disponíveis</h2>
                <p className="text-sm leading-5 text-muted-foreground">As consultas respeitam as permissões do seu perfil e não alteram dados no marketplace.</p>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="grid gap-px bg-border sm:grid-cols-2 2xl:grid-cols-5">{overview.tools.map((tool) => <li key={tool.name} className="flex min-h-16 items-center gap-3 bg-card px-4 py-3"><span className={tool.allowed ? "flex size-8 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success" : "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"}>{tool.allowed ? <CircleCheck className="size-4" aria-hidden="true" /> : <LockKeyhole className="size-4" aria-hidden="true" />}</span><span className="min-w-0"><span className="block text-sm font-medium text-foreground">{TOOL_LABELS[tool.name] ?? tool.name}</span><span className={tool.allowed ? "mt-0.5 block text-xs text-success" : "mt-0.5 block text-xs text-muted-foreground"}>{tool.allowed ? "Disponível" : "Sem permissão"}</span></span></li>)}</ul>
                <p className="border-t border-border px-4 py-3 text-xs leading-5 text-muted-foreground sm:px-5">{overview.copy.freshness ?? FRESHNESS_COPY}</p>
              </CardContent>
            </Card>
          </div>
          <ConfirmDialog
            open={Boolean(pendingRevocation)}
            title="Revogar conexão?"
            description={<>{overview.copy.revocation ?? REVOKE_COPY} {pendingRevocation ? `A conexão “${pendingRevocation.name}” não poderá fazer novas consultas.` : null}{actionError ? <span className="mt-2 block text-destructive" role="alert">{actionError}</span> : null}</>}
            confirmLabel="Revogar conexão"
            variant="destructive"
            busy={Boolean(revokingId)}
            onOpenChange={(open) => { if (!open) setPendingRevocation(null); }}
            onConfirm={() => { if (pendingRevocation) void revoke(pendingRevocation); }}
          />
        </>
      ) : null}
    </div>
  );
}

function ineligibleCopy(reason: string | null) {
  switch (reason) {
    case "TRIAL_EXPIRED": return "Seu período de avaliação terminou. Atualize o acesso para criar novas conexões.";
    case "ACCESS_EXPIRED": return "Seu acesso terminou. Atualize-o para criar novas conexões.";
    case "SUBSCRIPTION_INACTIVE": return "Seu acesso não está ativo para criar novas conexões.";
    case "PLAN_REQUIRED": case "NO_SUBSCRIPTION": return "Seu acesso atual não permite criar novas conexões.";
    default: return "Não foi possível confirmar seu acesso para criar novas conexões.";
  }
}
