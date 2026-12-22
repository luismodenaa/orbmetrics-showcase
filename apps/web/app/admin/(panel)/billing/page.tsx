"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Gift,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBillingMoney } from "@/lib/billing-plans";
import { CaktoWebhookHistory } from "./cakto-webhook-history";

type SubscriptionRow = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  plan: "START" | "PRO" | "SCALE";
  accessPlan?: "FREE" | "START" | "PRO" | "SCALE";
  termsVersion?: "LEGACY" | "V2";
  billingInterval: "MONTHLY" | "ANNUAL";
  status: string;
  trialStartedAt: string;
  hasAccessNow: boolean;
  productAccessAllowed?: boolean;
  entitlementEndsAt?: string | null;
  orderQuota?: { limit: number | null; used: number | null; unavailable: boolean; blocked: boolean };
  entitlementSource: "TRIAL" | "CAKTO" | "MANUAL" | "FREE" | null;
  manualAccess: {
    plan: "START" | "PRO" | "SCALE";
    grantedAt: string;
    endsAt: string | null;
    permanent: boolean;
    reason: string;
    active: boolean;
    revokedAt: string | null;
    revokeReason: string | null;
  } | null;
  affiliateCode: string | null;
  checkoutReference: string | null;
  caktoSubscriptionId: string | null;
  caktoCustomerEmail: string | null;
  caktoLastOrderId: string | null;
  paymentMethod: string | null;
  lastPaymentAt: string | null;
  canceledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type OrphanPayment = {
  id: string;
  orderId: string;
  eventType: string;
  status: string;
  customerName: string | null;
  customerEmail: string | null;
  amount: string | null;
  paymentMethod: string | null;
  caktoSubscriptionId: string | null;
  checkoutReference: string | null;
  providerOrderStatus: string | null;
  paidAt: string | null;
  refundEligibleAt: string;
  refundAttemptCount: number;
  recurrenceCanceledAt: string | null;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  resolvedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

type BillingData = {
  billingMode: "BETA" | "PAID";
  automation: {
    autoRefundEnabled: boolean;
    gatewayConfigured: boolean;
    refundGraceMinutes: number;
  };
  summary: {
    totalSubscriptions: number;
    entitledUsers: number;
    usersWithPayment: number;
    subscriptionStatuses: Record<string, number>;
    orphanStatuses: Record<string, number>;
  };
  subscriptions: SubscriptionRow[];
  orphanPayments: OrphanPayment[];
  page: number;
  pageSize: number;
  total: number;
};

const subscriptionLabels: Record<string, string> = {
  TRIALING: "Trial legado",
  ACTIVE: "Ativa",
  PAST_DUE: "Pagamento pendente",
  CANCELED: "Cancelada",
  EXPIRED: "Expirada",
  REFUNDED: "Reembolsada",
};

const planLabels = { FREE: "Free", START: "Start", PRO: "Pro", SCALE: "Scale" };
const filterSelectClass = "h-11 min-w-0 w-full rounded-lg border border-input bg-card px-3 text-sm text-card-foreground focus-visible:outline-2 focus-visible:outline-ring";

const accessSourceLabels = {
  TRIAL: "Trial legado",
  CAKTO: "Assinatura paga",
  MANUAL: "Cortesia",
  FREE: "Plano gratuito",
};

const orphanLabels: Record<string, string> = {
  AWAITING_RECONCILIATION: "Aguardando carência",
  PROCESSING: "Processando",
  REFUND_REQUESTED: "Estorno solicitado",
  REFUNDED: "Estornado",
  CHARGEBACK: "Chargeback",
  RESOLVED: "Vínculo recuperado",
  MANUAL_REVIEW: "Revisão manual",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMoney(value: string | null): string {
  if (!value) return "—";
  const normalized = value.trim().replace(/\s/g, "").replace(",", ".");
  return formatBillingMoney(normalized) ?? value;
}

function statusTone(status: string): string {
  if (["ACTIVE", "RESOLVED", "REFUNDED"].includes(status)) {
    return "border-emerald-500/20 bg-emerald-500/10 text-emerald-300";
  }
  if (["TRIALING", "AWAITING_RECONCILIATION", "REFUND_REQUESTED"].includes(status)) {
    return "border-amber-500/20 bg-amber-500/10 text-amber-300";
  }
  if (["PAST_DUE", "MANUAL_REVIEW", "CHARGEBACK"].includes(status)) {
    return "border-red-500/20 bg-red-500/10 text-red-300";
  }
  return "border-[#34444e] bg-[#172129] text-[#aab9c1]";
}

function StatusBadge({ status, orphan = false }: { status: string; orphan?: boolean }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${orphan ? statusTone(status) : "border-border text-muted-foreground"}`}>
      {(orphan ? orphanLabels : subscriptionLabels)[status] ?? status}
    </span>
  );
}

function mutationError(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const body = data as { message?: string | string[]; error?: string };
  if (Array.isArray(body.message)) return body.message[0] ?? fallback;
  return body.message ?? body.error ?? fallback;
}

function toLocalDateTime(value: Date): string {
  const offset = value.getTimezoneOffset() * 60_000;
  return new Date(value.getTime() - offset).toISOString().slice(0, 16);
}

function ManualAccessDrawer({
  row,
  onClose,
  onSaved,
}: {
  row: SubscriptionRow | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const manualActive = row?.manualAccess?.active === true;
  const [plan, setPlan] = useState<"START" | "PRO" | "SCALE">("PRO");
  const [mode, setMode] = useState<"FIXED" | "PERMANENT">("FIXED");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [loading, setLoading] = useState<"save" | "revoke" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    const current = row.manualAccess?.active ? row.manualAccess : null;
    setPlan(current?.plan ?? row.plan);
    setMode(current?.permanent ? "PERMANENT" : "FIXED");
    setEndsAt(
      current?.endsAt
        ? toLocalDateTime(new Date(current.endsAt))
        : toLocalDateTime(new Date(Date.now() + 30 * 86_400_000)),
    );
    setReason(current?.reason ?? "");
    setRevokeReason("");
    setConfirmingRevoke(false);
    setLoading(null);
    setError(null);
  }, [row]);

  if (!row) return null;
  const userId = row.userId;

  const blockedByCakto =
    !manualActive &&
    Boolean(row.caktoSubscriptionId) &&
    ["ACTIVE", "PAST_DUE"].includes(row.status);

  function usePreset(days: number) {
    setMode("FIXED");
    setEndsAt(toLocalDateTime(new Date(Date.now() + days * 86_400_000)));
  }

  async function save() {
    setLoading("save");
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/billing/users/${encodeURIComponent(userId)}/manual-access`,
        {
          method: manualActive ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            plan,
            mode,
            endsAt: mode === "FIXED" ? new Date(endsAt).toISOString() : undefined,
            reason,
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as unknown;
      if (!response.ok) throw new Error(mutationError(body, "Não foi possível salvar a cortesia."));
      await onSaved(manualActive ? "Cortesia atualizada." : "Cortesia concedida.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a cortesia.");
    } finally {
      setLoading(null);
    }
  }

  async function revoke() {
    setLoading("revoke");
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/billing/users/${encodeURIComponent(userId)}/manual-access`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: revokeReason }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as unknown;
      if (!response.ok) throw new Error(mutationError(body, "Não foi possível revogar a cortesia."));
      await onSaved("Cortesia revogada.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível revogar a cortesia.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <Drawer open onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
      <DrawerContent
        title={manualActive ? "Gerenciar cortesia" : "Conceder acesso"}
        description={`${row.userName} · ${row.userEmail}`}
      >
        <div className="space-y-6">
          {blockedByCakto ? (
            <div className="flex gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-muted-foreground">
                Este usuário possui uma recorrência Cakto {row.status === "PAST_DUE" ? "em recuperação" : "ativa"}. Cancele-a antes de conceder uma cortesia.
              </p>
            </div>
          ) : null}

          <fieldset className="space-y-3" disabled={loading !== null || blockedByCakto}>
            <legend className="text-sm font-medium text-foreground">Plano da cortesia</legend>
            <div className="grid grid-cols-3 gap-2">
              {(["START", "PRO", "SCALE"] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  variant={plan === value ? "default" : "outline"}
                  onClick={() => setPlan(value)}
                >
                  {value === "START" ? "Start" : value === "PRO" ? "Pro" : "Scale"}
                </Button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-3" disabled={loading !== null || blockedByCakto}>
            <legend className="text-sm font-medium text-foreground">Vigência</legend>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={mode === "FIXED" ? "default" : "outline"} onClick={() => setMode("FIXED")}>Com data final</Button>
              <Button type="button" variant={mode === "PERMANENT" ? "default" : "outline"} onClick={() => setMode("PERMANENT")}>Permanente</Button>
            </div>
            {mode === "FIXED" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2" aria-label="Atalhos de vigência">
                  {[30, 90, 180, 365].map((days) => (
                    <Button key={days} type="button" size="sm" variant="secondary" onClick={() => usePreset(days)}>{days} dias</Button>
                  ))}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="manual-access-ends-at">Data e hora final</Label>
                  <Input id="manual-access-ends-at" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required />
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">O acesso continuará válido até ser revogado por um administrador.</p>
            )}
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="manual-access-reason">Motivo</Label>
            <textarea
              id="manual-access-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={3}
              maxLength={500}
              required
              disabled={loading !== null || blockedByCakto}
              rows={4}
              className="w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              placeholder="Descreva por que este acesso será concedido."
            />
            <p className="text-xs text-muted-foreground">Registrado na auditoria administrativa. Entre 3 e 500 caracteres.</p>
          </div>

          {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p> : null}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading !== null}>Cancelar</Button>
            <Button type="button" onClick={() => void save()} disabled={loading !== null || blockedByCakto || reason.trim().length < 3 || (mode === "FIXED" && !endsAt)}>
              {loading === "save" ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {manualActive ? "Salvar alterações" : "Conceder acesso"}
            </Button>
          </div>

          {manualActive ? (
            <div className="space-y-3 border-t border-destructive/20 pt-5">
              <div>
                <h3 className="text-sm font-medium text-foreground">Revogar cortesia</h3>
                <p className="mt-1 text-xs text-muted-foreground">O acesso pago ou de trial volta a seguir o estado original da assinatura.</p>
              </div>
              {confirmingRevoke ? (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="manual-access-revoke-reason">Motivo da revogação</Label>
                    <textarea
                      id="manual-access-revoke-reason"
                      value={revokeReason}
                      onChange={(event) => setRevokeReason(event.target.value)}
                      minLength={3}
                      maxLength={500}
                      rows={3}
                      className="w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={() => setConfirmingRevoke(false)} disabled={loading !== null}>Voltar</Button>
                    <Button type="button" variant="destructive" onClick={() => void revoke()} disabled={loading !== null || revokeReason.trim().length < 3}>
                      {loading === "revoke" ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                      Confirmar revogação
                    </Button>
                  </div>
                </div>
              ) : (
                <Button type="button" variant="outline" className="border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmingRevoke(true)}>Revogar acesso</Button>
              )}
            </div>
          ) : null}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export default function AdminBillingPage() {
  const [data, setData] = useState<BillingData | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const [billingInterval, setBillingInterval] = useState("");
  const [accessSource, setAccessSource] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [manualAccessRow, setManualAccessRow] = useState<SubscriptionRow | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (search.trim()) params.set("search", search.trim());
    if (status) params.set("status", status);
    if (plan) params.set("plan", plan);
    if (billingInterval) params.set("billingInterval", billingInterval);
    if (accessSource) params.set("accessSource", accessSource);
    try {
      const response = await fetch(`/api/admin/billing?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message ?? body.error ?? "Falha ao carregar billing");
      }
      if (!controller.signal.aborted) setData(body as BillingData);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Falha ao carregar billing");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [accessSource, billingInterval, page, plan, search, status]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 300 : 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
    };
  }, [load, search]);

  const pendingOrphans = data
    ? (data.summary.orphanStatuses.AWAITING_RECONCILIATION ?? 0) +
      (data.summary.orphanStatuses.PROCESSING ?? 0) +
      (data.summary.orphanStatuses.MANUAL_REVIEW ?? 0)
    : 0;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Assinaturas e pagamentos
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[#8ca0ab]">
            Vigência dos planos, último pagamento confirmado e ocorrências da Cakto sem vínculo com uma conta OrbMetrics.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => void load()} disabled={loading}>
            <RefreshCw aria-hidden="true" />
            Atualizar
          </Button>
          <Drawer>
            <DrawerTrigger render={<Button type="button" className="h-11" />}>
              Eventos da Cakto
            </DrawerTrigger>
            <DrawerContent
              title="Eventos da Cakto"
              description="Webhooks recebidos nos últimos 30 dias. Os horários seguem o fuso de São Paulo."
            >
              <CaktoWebhookHistory />
            </DrawerContent>
          </Drawer>
        </div>
      </div>

      {data ? (
        <div
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${
            data.automation.autoRefundEnabled && data.automation.gatewayConfigured
              ? "border-emerald-500/20 bg-emerald-500/8"
              : "border-amber-500/25 bg-amber-500/8"
          }`}
        >
          {data.automation.autoRefundEnabled && data.automation.gatewayConfigured ? (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          )}
          <div>
            <p className="text-sm font-medium text-white">
              Estorno automático{
                data.automation.autoRefundEnabled && data.automation.gatewayConfigured
                  ? " operando"
                  : data.automation.autoRefundEnabled
                    ? " aguardando credenciais"
                    : " desabilitado"
              }
            </p>
            <p className="mt-0.5 text-xs leading-5 text-[#91a5b0]">
              {data.automation.autoRefundEnabled && data.automation.gatewayConfigured
                ? `Pagamentos órfãos aguardam ${data.automation.refundGraceMinutes} minutos para nova tentativa de vínculo antes do cancelamento da recorrência e da solicitação de estorno.`
                : !data.automation.autoRefundEnabled
                  ? "As ocorrências serão registradas, mas nenhum estorno será executado até CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS=true."
                  : "As credenciais da API Cakto ainda não estão configuradas; nenhum estorno automático será executado."}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Assinaturas" value={data?.summary.totalSubscriptions ?? 0} />
        <SummaryCard label="Com direito ao plano" value={data?.summary.entitledUsers ?? 0} />
        <SummaryCard label="Com pagamento" value={data?.summary.usersWithPayment ?? 0} />
        <SummaryCard label="Ocorrências pendentes" value={pendingOrphans} alert={pendingOrphans > 0} />
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      ) : null}
      {feedback ? (
        <div role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {feedback}
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Usuários e assinaturas</h2>
            <p className="text-xs text-[#708692]">O pagamento exibido é o último confirmado pelo webhook.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              aria-label="Usuário, e-mail ou ID Cakto"
              placeholder="Usuário, e-mail ou ID Cakto"
              className="h-11 bg-card text-card-foreground"
            />
            <select aria-label="Status de cobrança" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className={filterSelectClass}>
              <option value="">Todos os status de cobrança</option>
              {Object.entries(subscriptionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="Plano contratado" value={plan} onChange={(event) => { setPlan(event.target.value); setPage(1); }} className={filterSelectClass}>
              <option value="">Todos os planos contratados</option>
              <option value="START">Start</option>
              <option value="PRO">Pro</option>
              <option value="SCALE">Scale</option>
            </select>
            <select aria-label="Periodicidade" value={billingInterval} onChange={(event) => { setBillingInterval(event.target.value); setPage(1); }} className={filterSelectClass}>
              <option value="">Mensal e anual</option>
              <option value="MONTHLY">Mensal</option>
              <option value="ANNUAL">Anual</option>
            </select>
            <select aria-label="Origem do acesso" value={accessSource} onChange={(event) => { setAccessSource(event.target.value); setPage(1); }} className={filterSelectClass}>
              <option value="">Todas as origens</option>
              <option value="FREE">Free ativo</option>
              <option value="MANUAL">Cortesia ativa</option>
            </select>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card text-card-foreground">
          <table className="block w-full text-left text-sm xl:table xl:table-fixed">
            <thead className="sr-only border-b border-border text-xs text-muted-foreground xl:not-sr-only xl:table-header-group">
              <tr>
                <th className="px-4 py-3">Usuário</th>
                <th className="px-4 py-3">Plano</th>
                <th className="px-4 py-3">Acesso</th>
                <th className="px-4 py-3">Vigência</th>
                <th className="px-4 py-3">Último pagamento</th>
                <th className="px-4 py-3">Referências e ações</th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-border xl:table-row-group">
              {data?.subscriptions.map((row) => {
                const productAccessAllowed = row.productAccessAllowed ?? row.hasAccessNow;
                const quota = row.orderQuota;
                return (
                  <tr key={row.id} className="grid grid-cols-2 align-top [overflow-wrap:anywhere] sm:grid-cols-3 xl:table-row">
                    <td className="col-span-2 px-4 py-4 sm:col-span-1">
                      <p className="font-medium">{row.userName}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{row.userEmail}</p>
                      {row.affiliateCode ? <p className="mt-1 text-xs text-muted-foreground">Afiliado {row.affiliateCode}</p> : null}
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-foreground">
                        {row.hasAccessNow ? planLabels[row.accessPlan ?? row.plan] : "Sem plano ativo"}
                      </p>
                      {row.termsVersion && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.termsVersion === "V2" ? "Termos v2" : "Contrato legado"}
                        </p>
                      )}
                      {row.entitlementSource === "CAKTO" && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.billingInterval === "ANNUAL" ? "Anual" : "Mensal"}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <p className="text-xs font-medium text-foreground">
                        {row.entitlementSource ? accessSourceLabels[row.entitlementSource] : data.billingMode === "BETA" ? "Modo beta" : "Sem direito de acesso"}
                      </p>
                      <p className={`mt-1 text-xs ${productAccessAllowed ? "text-muted-foreground" : "text-destructive"}`}>
                        {productAccessAllowed ? "Produto liberado" : "Produto bloqueado"}
                      </p>
                      {quota?.unavailable ? (
                        <p className="mt-1 text-xs text-muted-foreground">Medição de pedidos em preparo</p>
                      ) : quota && quota.limit !== null ? (
                        <p className={`mt-1 text-xs tabular-nums ${quota.blocked ? "text-destructive" : "text-muted-foreground"}`}>
                          {quota.used?.toLocaleString("pt-BR")} / {quota.limit.toLocaleString("pt-BR")} pedidos no mês
                          {quota.blocked && " · Cota excedida"}
                        </p>
                      ) : quota && row.hasAccessNow && (
                        <p className="mt-1 text-xs text-muted-foreground">Sem cota mensal</p>
                      )}
                    </td>
                    <td className="px-4 py-4 text-xs">
                      <p className="mb-1 text-muted-foreground xl:hidden">Vigência</p>
                      <p className="text-foreground">
                        {row.entitlementEndsAt === undefined ? "Vigência indisponível" : row.entitlementEndsAt ? formatDate(row.entitlementEndsAt) : row.hasAccessNow ? "Sem data de término" : "Sem vigência"}
                      </p>
                      {(row.entitlementSource === "CAKTO" || row.lastPaymentAt) && (
                        <div className="mt-2"><StatusBadge status={row.status} /></div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-xs">
                      <p className="mb-1 text-muted-foreground xl:hidden">Último pagamento</p>
                      <p>{formatDate(row.lastPaymentAt)}</p>
                      <p className="mt-1 text-muted-foreground">{row.paymentMethod ?? "Método não informado"}</p>
                      <p className="mt-1 font-mono text-muted-foreground">{row.caktoLastOrderId ?? "Sem pedido"}</p>
                    </td>
                    <td className="col-span-2 px-4 py-4 text-xs text-muted-foreground sm:col-span-1">
                      <p title={row.caktoSubscriptionId ?? undefined}>Sub: {row.caktoSubscriptionId ?? "—"}</p>
                      <p className="mt-1" title={row.checkoutReference ?? undefined}>SCK: {row.checkoutReference ?? "—"}</p>
                      <p className="mt-1 font-sans">{row.caktoCustomerEmail ?? "—"}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-3 h-11"
                        onClick={() => setManualAccessRow(row)}
                      >
                        <Gift className="mr-1.5 size-3.5" />
                        {row.manualAccess?.active ? "Gerenciar cortesia" : "Conceder acesso"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {!loading && data?.subscriptions.length === 0 ? (
                <tr className="block xl:table-row"><td colSpan={6} className="block px-4 py-12 text-center text-muted-foreground xl:table-cell">Nenhuma assinatura encontrada.</td></tr>
              ) : null}
              {loading ? (
                <tr className="block xl:table-row"><td colSpan={6} className="block px-4 py-12 text-center text-muted-foreground xl:table-cell">Carregando assinaturas...</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs text-[#708692]">
          <span>{data ? `${data.total} assinatura(s)` : "—"}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} className="rounded border border-[#2c3c46] px-3 py-1.5 text-[#b8c6ce] disabled:opacity-40">Anterior</button>
            <span>Página {page} de {totalPages}</span>
            <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} className="rounded border border-[#2c3c46] px-3 py-1.5 text-[#b8c6ce] disabled:opacity-40">Próxima</button>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Pagamentos sem vínculo</h2>
          <p className="text-xs text-[#708692]">Últimas 50 ocorrências registradas. A confirmação final do estorno vem pelo webhook de reembolso.</p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#24313a] bg-[#0e171d]">
          <table className="min-w-[1080px] w-full text-left text-sm">
            <thead className="border-b border-[#24313a] bg-[#111d24] text-[10px] uppercase tracking-wider text-[#708692]">
              <tr>
                <th className="px-4 py-3">Pedido</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Pagamento</th>
                <th className="px-4 py-3">Tratamento</th>
                <th className="px-4 py-3">Datas</th>
                <th className="px-4 py-3">Diagnóstico</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2b33]">
              {data?.orphanPayments.map((row) => (
                <tr key={row.id} className="align-top text-[#d4e0e7]">
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-white">{row.orderId}</p>
                    <p className="mt-1 text-[10px] text-[#708692]">{row.eventType}</p>
                    <p className="mt-1 font-mono text-[10px] text-[#637985]">SCK: {row.checkoutReference ?? "—"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-white">{row.customerName ?? "Não informado"}</p>
                    <p className="mt-1 text-xs text-[#8ca0ab]">{row.customerEmail ?? "—"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white">{formatMoney(row.amount)}</p>
                    <p className="mt-1 text-xs text-[#8ca0ab]">{row.paymentMethod ?? "—"}</p>
                    <p className="mt-1 text-[10px] text-[#637985]">Cakto: {row.providerOrderStatus ?? "aguardando consulta"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge status={row.status} orphan />
                    <p className="mt-2 text-[10px] text-[#708692]">{row.refundAttemptCount} tentativa(s)</p>
                    {row.recurrenceCanceledAt ? <p className="mt-1 text-[10px] text-emerald-300">Recorrência cancelada</p> : null}
                  </td>
                  <td className="px-4 py-4 text-[10px] text-[#8ca0ab]">
                    <p>Pago: {formatDate(row.paidAt)}</p>
                    <p className="mt-1">Elegível: {formatDate(row.refundEligibleAt)}</p>
                    <p className="mt-1">Solicitado: {formatDate(row.refundRequestedAt)}</p>
                    <p className="mt-1">Concluído: {formatDate(row.refundedAt ?? row.resolvedAt)}</p>
                  </td>
                  <td className="max-w-sm px-4 py-4 text-xs">
                    {row.lastError ? (
                      <p className="break-words text-red-300">{row.lastError}</p>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[#708692]"><CheckCircle2 className="h-3.5 w-3.5" /> Sem erro registrado</span>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && data?.orphanPayments.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center text-[#708692]">Nenhum pagamento sem vínculo registrado.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <ManualAccessDrawer
        row={manualAccessRow}
        onClose={() => setManualAccessRow(null)}
        onSaved={async (message) => {
          setFeedback(message);
          setManualAccessRow(null);
          await load();
        }}
      />
    </div>
  );
}

function SummaryCard({ label, value, alert = false }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className={`rounded-xl border bg-[#0e171d] p-4 ${alert ? "border-amber-500/30" : "border-[#24313a]"}`}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#708692]">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${alert ? "text-amber-300" : "text-white"}`}>{value}</p>
    </div>
  );
}
