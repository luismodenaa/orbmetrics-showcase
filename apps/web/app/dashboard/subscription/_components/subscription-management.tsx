"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CircleDollarSign,
  CreditCard,
  Gift,
  History,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  WalletCards,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BillingIntervalToggle } from "@/components/billing/billing-interval-toggle";
import {
  BILLING_PLAN_CATALOG,
  billingIntervalLabel,
  billingIntervalPriceSuffix,
  billingIntervalRenewalText,
  billingPrice,
  formatBillingMoney,
  formatBillingPrice,
  type BillingInterval,
  type BillingAccessPlan,
  type BillingPlan,
} from "@/lib/billing-plans";
import { getPricingPlanBenefits } from "@/lib/pricing-feature-matrix";
import type { SubscriptionAccessView } from "@/lib/billing-access";
import { OrderQuotaSummary } from "../../_components/order-quota-summary";
import { cn } from "@/lib/utils";
import { PageHeader } from "../../_components/page-header";

type BillingCycle = {
  id: string;
  cycleNumber: number;
  dueDate: string;
  amount: string;
  status: string;
  totalAttempts: number;
  completedAt: string | null;
};

export type SubscriptionManagementOverview = {
  allowed: boolean;
  billingMode: "BETA" | "PAID";
  paidModeActivatedAt: string | null;
  plan: BillingPlan;
  accessPlan: BillingAccessPlan;
  billingInterval: BillingInterval;
  status: string;
  trialStartedAt: string;
  trialEndsAt: string;
  accessEndsAt: string | null;
  daysRemaining: number;
  entitlementSource: "TRIAL" | "CAKTO" | "MANUAL" | "FREE" | null;
  accessFeatures?: SubscriptionAccessView["accessFeatures"];
  productAccessAllowed?: boolean;
  collectionAllowed?: boolean;
  termsVersion?: "LEGACY" | "V2";
  orderQuota?: SubscriptionAccessView["orderQuota"];
  manualAccess: {
    plan: BillingPlan;
    grantedAt: string;
    endsAt: string | null;
    permanent: boolean;
  } | null;
  affiliateCode: string | null;
  paymentMethod: string | null;
  lastPaymentAt: string | null;
  canceledAt: string | null;
  checkoutConfiguredOptions: Array<{
    plan: BillingPlan;
    billingInterval: BillingInterval;
  }>;
  hasCaktoSubscription: boolean;
  providerManagementConfigured: boolean;
  providerSyncError: boolean;
  providerSubscription: {
    id: string;
    status: string;
    amount: string;
    paymentMethod: string | null;
    nextPaymentDate: string | null;
    paidPaymentsQuantity: number;
    canceledAt: string | null;
  } | null;
  billingCycles: BillingCycle[];
  timezone: string;
  isMember: boolean;
  ownerName: string | null;
};

const plans: Array<{
  value: BillingPlan;
  label: string;
  description: string;
}> = [
  {
    value: "START",
    label: "Start",
    description: "Controle essencial da operação.",
  },
  {
    value: "PRO",
    label: "Pro",
    description: "Operação completa com anúncios.",
  },
  {
    value: "SCALE",
    label: "Scale",
    description: "Operação completa sem limite de pedidos.",
  },
];

const statusLabels: Record<string, string> = {
  TRIALING: "Período gratuito",
  ACTIVE: "Ativa",
  PAST_DUE: "Pagamento pendente",
  CANCELED: "Cancelada",
  EXPIRED: "Expirada",
  REFUNDED: "Reembolsada",
};

const cycleStatusLabels: Record<string, string> = {
  paid: "Pago",
  pending: "Pendente",
  failed: "Falhou",
  canceled: "Cancelado",
};

function formatDate(value: string | null, timeZone: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
}

function paymentMethodLabel(value: string | null): string {
  if (!value) return "Não informado";
  if (["pix", "pix_auto", "pix_automatic"].includes(value)) return "Pix Automático";
  if (["credit_card", "card"].includes(value)) return "Cartão de crédito";
  return value;
}

function mutationError(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const body = data as { message?: string | string[]; error?: string };
  if (Array.isArray(body.message)) return body.message[0] ?? fallback;
  return body.message ?? body.error ?? fallback;
}

function StatusBadge({ status }: { status: string }) {
  const warning = ["PAST_DUE", "EXPIRED"].includes(status);
  const danger = ["REFUNDED"].includes(status);
  return (
    <Badge
      variant="outline"
      className={cn(
        status === "ACTIVE" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        status === "TRIALING" && "border-primary/30 bg-primary/10 text-primary",
        warning && "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
        status === "CANCELED" && "border-muted-foreground/25 bg-muted text-muted-foreground",
        danger && "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      {statusLabels[status] ?? status}
    </Badge>
  );
}

function PlanTiles({
  selectedPlan,
  selectedBillingInterval,
  currentPlan,
  currentBillingInterval,
  disabled,
  onSelect,
}: {
  selectedPlan: BillingPlan;
  selectedBillingInterval: BillingInterval;
  currentPlan: BillingPlan | null;
  currentBillingInterval: BillingInterval;
  disabled?: boolean;
  onSelect: (plan: BillingPlan) => void;
}) {
  const groupId = useId();

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">Escolha um plano</legend>
      <div className="grid gap-3 lg:grid-cols-3">
        {plans.map((plan) => {
          const selected = selectedPlan === plan.value;
          const current =
            currentPlan === plan.value &&
            currentBillingInterval === selectedBillingInterval;
          const price = billingPrice(plan.value, selectedBillingInterval);
          const annualSavings =
            BILLING_PLAN_CATALOG[plan.value].annualSavingsPercent;
          const benefits = getPricingPlanBenefits(plan.value);
          const inputId = `${groupId}-${plan.value.toLowerCase()}`;
          const descriptionId = `${inputId}-description`;
          const benefitsId = `${inputId}-benefits`;

          return (
            <div
              key={plan.value}
              className={cn("group relative", disabled && "opacity-60")}
            >
              <input
                id={inputId}
                type="radio"
                name={groupId}
                value={plan.value}
                checked={selected}
                disabled={disabled}
                aria-describedby={`${descriptionId} ${benefitsId}`}
                onChange={() => onSelect(plan.value)}
                className="peer sr-only"
              />
              <label
                htmlFor={inputId}
                className={cn(
                  "absolute inset-0 z-10 rounded-xl",
                  disabled ? "cursor-not-allowed" : "cursor-pointer",
                )}
              >
                <span className="sr-only">Selecionar plano {plan.label}</span>
              </label>
              <div
                className={cn(
                  "flex h-full flex-col rounded-xl border bg-background p-4 text-left transition-colors",
                  "peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background",
                  selected
                    ? "border-primary bg-primary/5 ring-1 ring-primary/25"
                    : "border-border",
                  !disabled &&
                    !selected &&
                    "group-hover:border-foreground/25",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-foreground">{plan.label}</p>
                    <p
                      id={descriptionId}
                      className="mt-0.5 text-xs text-muted-foreground"
                    >
                      {plan.description}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border",
                    )}
                  >
                    {selected ? <Check className="size-3" /> : null}
                  </span>
                </div>

                <p className="mt-4 text-lg font-bold tabular-nums text-foreground">
                  R$ {formatBillingPrice(price)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {billingIntervalPriceSuffix(selectedBillingInterval)}
                </p>
                {selectedBillingInterval === "ANNUAL" ? (
                  <p className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Economize {annualSavings}%
                  </p>
                ) : null}

                <ul
                  id={benefitsId}
                  className="mt-4 flex-1 space-y-2.5 border-t border-border pt-4"
                >
                  {benefits.map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-2 text-xs leading-5 text-muted-foreground"
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-primary"
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>

                {current ? (
                  <Badge variant="secondary" className="mt-4">
                    Plano atual
                  </Badge>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function CancelDialog({
  open,
  recovering,
  accessEndsAt,
  timezone,
  loading,
  onClose,
  onConfirm,
}: {
  open: boolean;
  recovering: boolean;
  accessEndsAt: string | null;
  timezone: string;
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [loading, onClose, open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fechar confirmação"
        tabIndex={-1}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cancel-subscription-title"
        aria-describedby="cancel-subscription-description"
        className="relative z-10 w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="flex gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <AlertTriangle className="size-5" />
            </div>
            <div>
              <h2 id="cancel-subscription-title" className="font-semibold text-foreground">
                {recovering ? "Cancelar assinatura em atraso" : "Cancelar renovação"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {recovering
                  ? "Esta ação encerra as tentativas de cobrança na Cakto."
                  : "Esta ação encerra as próximas cobranças na Cakto."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </div>
        <div
          id="cancel-subscription-description"
          className="px-6 py-5 text-sm text-muted-foreground"
        >
          {recovering ? (
            "Após o cancelamento, escolha um plano e conclua uma nova assinatura com o método de pagamento desejado."
          ) : (
            <>
              Seu acesso continuará disponível até{" "}
              <strong className="text-foreground">
                {formatDate(accessEndsAt, timezone)}
              </strong>
              , correspondente ao período já pago. Depois dessa data, a equipe perderá o
              acesso.
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading} autoFocus>
            Manter assinatura
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={loading}>
            {loading ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Confirmar cancelamento
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SubscriptionManagement({
  initialOverview,
}: {
  initialOverview: SubscriptionManagementOverview;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [overview, setOverview] = useState(initialOverview);
  const [selectedPlan, setSelectedPlan] = useState<BillingPlan>(initialOverview.plan);
  const [selectedBillingInterval, setSelectedBillingInterval] =
    useState<BillingInterval>(initialOverview.billingInterval);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [paymentPending, setPaymentPending] = useState(
    searchParams.get("payment") === "processing",
  );

  useEffect(() => {
    setOverview(initialOverview);
    setSelectedPlan(initialOverview.plan);
    setSelectedBillingInterval(initialOverview.billingInterval);
  }, [initialOverview]);

  useEffect(() => {
    if (searchParams.get("payment") !== "processing") return;
    let attempts = 0;
    const poll = window.setInterval(async () => {
      attempts += 1;
      const response = await fetch("/api/users/me", { cache: "no-store" });
      if (response.ok) {
        const current = (await response.json()) as {
          subscription?: { status?: string };
        };
        if (current.subscription?.status === "ACTIVE") {
          window.clearInterval(poll);
          setPaymentPending(false);
          toast.success("Pagamento confirmado. Sua assinatura está ativa.");
          router.replace("/dashboard/subscription", { scroll: false });
          router.refresh();
        }
      }
      if (attempts >= 40) {
        window.clearInterval(poll);
        setPaymentPending(false);
      }
    }, 3_000);
    return () => window.clearInterval(poll);
  }, [router, searchParams]);

  const activeManualAccess =
    overview.entitlementSource === "MANUAL" ? overview.manualAccess : null;
  const manualAccessActive = activeManualAccess !== null;
  const betaOpen = overview.billingMode !== "PAID" && !manualAccessActive;
  // Free é um acesso válido (status pode ser EXPIRED ou PAST_DUE): não é falta de pagamento nem de acesso.
  const freeAccess = overview.entitlementSource === "FREE";
  const activePaid = overview.status === "ACTIVE";
  const recoveringExistingSubscription =
    overview.status === "PAST_DUE" && overview.hasCaktoSubscription;
  const canUseProviderActions =
    overview.hasCaktoSubscription && overview.providerManagementConfigured;
  const selectionChanged =
    selectedPlan !== overview.plan ||
    selectedBillingInterval !== overview.billingInterval;
  const selectedPlanConfigured = overview.checkoutConfiguredOptions.some(
    (option) =>
      option.plan === selectedPlan &&
      option.billingInterval === selectedBillingInterval,
  );
  const currentPlan = plans.find((plan) => plan.value === overview.plan) ?? plans[1];
  const selectedPlanMeta = plans.find((plan) => plan.value === selectedPlan) ?? currentPlan;
  const currentPrice = billingPrice(overview.plan, overview.billingInterval);
  const selectedPrice = billingPrice(selectedPlan, selectedBillingInterval);
  const nextBillingDate =
    overview.providerSubscription?.nextPaymentDate ?? overview.accessEndsAt;
  const displayPaymentMethod =
    overview.providerSubscription?.paymentMethod ?? overview.paymentMethod;
  const showCheckoutFlow =
    !manualAccessActive && !activePaid && !recoveringExistingSubscription;
  const showBillingHistory = overview.billingCycles.length > 0;
  const showPaymentSummary =
    overview.hasCaktoSubscription && overview.status !== "TRIALING";

  async function refreshOverview() {
    const response = await fetch("/api/billing/me", { cache: "no-store" });
    if (response.ok) setOverview((await response.json()) as SubscriptionManagementOverview);
    router.refresh();
  }

  async function changePlan() {
    setLoadingAction("plan");
    try {
      const response = await fetch("/api/billing/plan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: selectedPlan,
          billingInterval: selectedBillingInterval,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as unknown;
      if (!response.ok) throw new Error(mutationError(data, "Não foi possível alterar o plano."));
      toast.success(
        betaOpen
          ? "Plano e periodicidade escolhidos para o beta atualizados."
          : activePaid
          ? "Plano e periodicidade alterados na Cakto com sucesso."
          : "Plano e periodicidade do período gratuito atualizados.",
      );
      await refreshOverview();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Não foi possível alterar o plano.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function goToCheckout() {
    setLoadingAction("checkout");
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: selectedPlan,
          billingInterval: selectedBillingInterval,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        checkoutUrl?: string;
      };
      if (!response.ok || !data.checkoutUrl) {
        throw new Error(mutationError(data, "Não foi possível abrir o checkout."));
      }
      window.location.assign(data.checkoutUrl);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir o checkout.");
      setLoadingAction(null);
    }
  }

  async function cancelSubscription() {
    setLoadingAction("cancel");
    try {
      const response = await fetch("/api/billing/cancel", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as unknown;
      if (!response.ok) throw new Error(mutationError(data, "Não foi possível cancelar."));
      setCancelOpen(false);
      toast.success(
        recoveringExistingSubscription
          ? "Assinatura cancelada. Escolha um plano para fazer uma nova assinatura."
          : "Renovação cancelada. Seu acesso segue até o fim do período pago.",
      );
      await refreshOverview();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Não foi possível cancelar.");
    } finally {
      setLoadingAction(null);
    }
  }

  const summaryItems = useMemo(() => {
    if (activeManualAccess) {
      return [
        {
          label: activeManualAccess.permanent ? "Vigência" : "Acesso até",
          value: activeManualAccess.permanent
            ? "Permanente"
            : formatDate(activeManualAccess.endsAt, overview.timezone),
          icon: CalendarDays,
        },
      ];
    }
    if (betaOpen || freeAccess) return [];

    const items: Array<{
      label: string;
      value: string;
      icon: typeof CalendarDays;
    }> = [
      {
        label:
          overview.status === "TRIALING"
            ? "Fim do período gratuito"
            : overview.status === "CANCELED"
              ? "Acesso até"
              : "Próxima cobrança",
        value: formatDate(
          overview.status === "TRIALING" ? overview.trialEndsAt : nextBillingDate,
          overview.timezone,
        ),
        icon: CalendarDays,
      },
    ];

    if (showPaymentSummary) {
      items.push(
        {
          label: "Método de pagamento",
          value: paymentMethodLabel(displayPaymentMethod),
          icon: CreditCard,
        },
        {
          label: "Último pagamento",
          value: formatDate(overview.lastPaymentAt, overview.timezone),
          icon: CircleDollarSign,
        },
      );
    }

    return items;
  }, [
    betaOpen,
    freeAccess,
    displayPaymentMethod,
    manualAccessActive,
    nextBillingDate,
    overview.lastPaymentAt,
    activeManualAccess,
    overview.status,
    overview.timezone,
    overview.trialEndsAt,
    showPaymentSummary,
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={WalletCards}
        title="Assinatura"
        description="Gerencie plano, cobranças e renovação da sua conta."
      />

      {paymentPending ? (
        <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
          <div>
            <p className="font-medium text-foreground">Confirmando pagamento</p>
            <p className="mt-0.5 text-muted-foreground">
              A página será atualizada automaticamente após a confirmação de pagamento.
            </p>
          </div>
        </div>
      ) : null}

      {overview.providerSyncError && !manualAccessActive ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-sm">
          <RefreshCw className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-muted-foreground">
            Não foi possível sincronizar os detalhes mais recentes da Cakto. Os dados locais
            continuam disponíveis.
          </p>
        </div>
      ) : null}

      <Card>
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-xl",
                  overview.allowed
                    ? "bg-emerald-500/10 text-emerald-600"
                    : "bg-destructive/10 text-destructive",
                )}
              >
                {overview.allowed ? (
                  <ShieldCheck className="size-5" />
                ) : (
                  <LockKeyhole className="size-5" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-foreground">
                    Plano {freeAccess ? "Free" : currentPlan.label}
                  </h2>
                  {manualAccessActive ? (
                    <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                      Cortesia
                    </Badge>
                  ) : freeAccess ? (
                    <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                      Free
                    </Badge>
                  ) : !betaOpen ? <StatusBadge status={overview.status} /> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {activeManualAccess
                    ? activeManualAccess.permanent
                      ? "Cortesia OrbMetrics permanente, sem cobrança."
                      : `Cortesia OrbMetrics válida até ${formatDate(activeManualAccess.endsAt, overview.timezone)}, sem cobrança.`
                    : betaOpen
                    ? "A plataforma está liberada durante o beta."
                    : freeAccess
                    ? "Você usa todos os recursos disponíveis, com limite de 50 pedidos por mês e sem cobrança. Escolha um plano para aumentar o limite."
                    : overview.status === "TRIALING"
                    ? `${overview.daysRemaining} dia(s) restantes no período gratuito com os recursos do Pro.`
                    : overview.status === "CANCELED" && overview.allowed
                      ? `Renovação encerrada; acesso disponível até ${formatDate(overview.accessEndsAt, overview.timezone)}.`
                      : overview.allowed
                        ? `Sua conta está liberada com ${billingIntervalRenewalText(overview.billingInterval)}.`
                        : "Escolha um plano e conclua o pagamento para recuperar o acesso."}
                </p>
              </div>
            </div>
            <div className="shrink-0 text-left lg:text-right">
              <p className="whitespace-nowrap text-2xl font-bold text-foreground">
                {manualAccessActive
                  ? "Cortesia"
                  : betaOpen
                    ? "Beta aberto"
                    : freeAccess
                      ? "R$ 0,00"
                      : `R$ ${formatBillingPrice(currentPrice)}`}
              </p>
              <p className="text-xs text-muted-foreground">
                {manualAccessActive
                  ? "nenhuma cobrança será realizada"
                  : freeAccess
                  ? "sem cobrança"
                  : betaOpen
                  ? "sem cobrança durante o beta"
                  : overview.status === "TRIALING"
                  ? `após o período gratuito · ${billingIntervalRenewalText(overview.billingInterval)}`
                  : billingIntervalRenewalText(overview.billingInterval)}
              </p>
            </div>
          </div>

          {!overview.isMember && summaryItems.length > 0 ? (
            <div
              className={cn(
                "mt-6 grid gap-3 border-t border-border pt-5",
                summaryItems.length > 1 ? "sm:grid-cols-3" : "sm:grid-cols-1 sm:max-w-xs",
              )}
            >
              {summaryItems.map(({ label, value, icon: Icon }) => (
                <div key={label} className="rounded-lg bg-muted/50 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Icon className="size-3.5" />
                    {label}
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-foreground">{value}</p>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {!overview.isMember ? (
        <OrderQuotaSummary
          subscription={overview}
          timeZone={overview.timezone}
          onRetry={() => router.refresh()}
        />
      ) : null}

      {overview.isMember ? (
        <Card>
          <CardContent className="flex items-start gap-3 p-5 sm:p-6">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <h2 className="font-semibold text-foreground">
                Assinatura gerenciada pelo dono da conta
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Somente {overview.ownerName ?? "o dono da conta"} pode gerenciar plano e
                renovação. Para trocar o método de pagamento, é necessário cancelar e criar uma
                nova assinatura.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {manualAccessActive ? (
            <Card>
              <CardContent className="flex items-start gap-3 p-5 sm:p-6">
                <Gift className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <h2 className="font-semibold text-foreground">Cortesia OrbMetrics</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Seu acesso ao plano {currentPlan.label} foi concedido pela OrbMetrics e não gera cobrança. Enquanto a cortesia estiver válida, checkout e alterações da assinatura ficam indisponíveis.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : betaOpen ? (
            <Card id="planos" className="scroll-mt-20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-primary" />
                  Plano e periodicidade escolhidos para o beta
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm">
                  <p className="font-medium text-foreground">Nenhuma cobrança está ativa</p>
                  <p className="mt-1 text-muted-foreground">
                    Você pode guardar o plano e a periodicidade agora. O checkout fica disponível quando a plataforma entrar no modo pago.
                  </p>
                </div>

                <BillingIntervalToggle
                  value={selectedBillingInterval}
                  onChange={setSelectedBillingInterval}
                />

                <PlanTiles
                  selectedPlan={selectedPlan}
                  selectedBillingInterval={selectedBillingInterval}
                  currentPlan={freeAccess ? null : overview.plan}
                  currentBillingInterval={overview.billingInterval}
                  onSelect={setSelectedPlan}
                />

                <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-muted-foreground">
                    Esta escolha não gera cobrança nem inicia o período gratuito.
                  </p>
                  <Button
                    type="button"
                    onClick={() => void changePlan()}
                    disabled={!selectionChanged || loadingAction !== null}
                  >
                    {loadingAction === "plan" ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    Salvar {selectedPlanMeta.label} {billingIntervalLabel(selectedBillingInterval).toLowerCase()}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : showCheckoutFlow ? (
            <Card id="planos" className="scroll-mt-20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-primary" />
                  Assinar OrbMetrics
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <BillingIntervalToggle
                  value={selectedBillingInterval}
                  onChange={setSelectedBillingInterval}
                />

                <PlanTiles
                  selectedPlan={selectedPlan}
                  selectedBillingInterval={selectedBillingInterval}
                  currentPlan={freeAccess ? null : overview.plan}
                  currentBillingInterval={overview.billingInterval}
                  onSelect={setSelectedPlan}
                />

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
                  <Button
                    type="button"
                    size="lg"
                    className="shrink-0"
                    onClick={() => void goToCheckout()}
                    disabled={loadingAction !== null || !selectedPlanConfigured}
                  >
                    {loadingAction === "checkout" ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    {overview.status === "TRIALING"
                      ? `Assinar ${selectedPlanMeta.label} — R$ ${formatBillingPrice(selectedPrice)}${billingIntervalPriceSuffix(selectedBillingInterval)}`
                      : `Pagar ${selectedPlanMeta.label} — R$ ${formatBillingPrice(selectedPrice)}${billingIntervalPriceSuffix(selectedBillingInterval)}`}
                  </Button>
                  {!selectedPlanConfigured ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400 sm:order-first sm:mr-auto">
                      O checkout desse plano ainda não foi configurado.
                    </p>
                  ) : null}
                </div>

                {overview.status === "TRIALING" && selectionChanged ? (
                  <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">
                      Prefere só guardar o plano escolhido sem ir ao checkout agora?
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void changePlan()}
                      disabled={loadingAction !== null}
                    >
                      {loadingAction === "plan" ? (
                        <Loader2 className="mr-2 size-4 animate-spin" />
                      ) : null}
                      Salvar plano sem cobrar
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Card id="planos" className="scroll-mt-20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-primary" />
                  Alterar plano e periodicidade
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <BillingIntervalToggle
                  value={selectedBillingInterval}
                  onChange={setSelectedBillingInterval}
                  disabled={recoveringExistingSubscription}
                />

                <PlanTiles
                  selectedPlan={selectedPlan}
                  selectedBillingInterval={selectedBillingInterval}
                  currentPlan={freeAccess ? null : overview.plan}
                  currentBillingInterval={overview.billingInterval}
                  disabled={recoveringExistingSubscription}
                  onSelect={setSelectedPlan}
                />

                {activePaid ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">
                      A nova oferta será aplicada à assinatura existente, sem criar outra
                      recorrência.
                    </p>
                    <Button
                      type="button"
                      onClick={() => void changePlan()}
                      disabled={!selectionChanged || loadingAction !== null || !canUseProviderActions}
                    >
                      {loadingAction === "plan" ? (
                        <Loader2 className="mr-2 size-4 animate-spin" />
                      ) : null}
                      Alterar para {selectedPlanMeta.label} {billingIntervalLabel(selectedBillingInterval).toLowerCase()}
                    </Button>
                  </div>
                ) : null}

                {activePaid && !overview.providerManagementConfigured ? (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                    A troca automática ficará disponível quando as credenciais da API Cakto forem
                    configuradas.
                  </p>
                ) : null}

                {recoveringExistingSubscription ? (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                    Para usar outro método de pagamento, cancele a assinatura atual. Depois do
                    cancelamento, um novo checkout será liberado.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          )}

          {showBillingHistory ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <History className="size-4 text-primary" />
                  Histórico de cobranças
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[620px] text-sm">
                    <thead className="bg-muted/20 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Ciclo</th>
                        <th className="px-4 py-3 font-medium">Vencimento</th>
                        <th className="px-4 py-3 font-medium">Valor</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 text-right font-medium">Tentativas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {overview.billingCycles.map((cycle) => (
                        <tr key={cycle.id}>
                          <td className="px-4 py-3 font-medium text-foreground">
                            #{cycle.cycleNumber}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {formatDate(cycle.dueDate, overview.timezone)}
                          </td>
                          <td className="px-4 py-3 text-foreground">
                            {formatBillingMoney(cycle.amount) ?? "—"}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">
                              {cycleStatusLabels[cycle.status] ?? cycle.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right text-muted-foreground">
                            {cycle.totalAttempts}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {!manualAccessActive && (activePaid || recoveringExistingSubscription) ? (
            <Card className="border-destructive/25">
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div>
                  <h2 className="font-semibold text-foreground">
                    {recoveringExistingSubscription
                      ? "Cancelar assinatura em atraso"
                      : "Cancelar renovação"}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {recoveringExistingSubscription
                      ? "Cancele a assinatura atual para interromper as tentativas e liberar um novo checkout."
                      : "Para usar outro método de pagamento, cancele esta assinatura e conclua um novo checkout. O acesso atual permanece até o fim do período pago."}
                  </p>
                  {!overview.providerManagementConfigured ? (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                      O cancelamento automático ficará disponível quando as credenciais da API
                      Cakto forem configuradas.
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setCancelOpen(true)}
                  disabled={!canUseProviderActions || loadingAction !== null}
                >
                  Cancelar assinatura
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      <CancelDialog
        open={cancelOpen}
        recovering={recoveringExistingSubscription}
        accessEndsAt={overview.accessEndsAt}
        timezone={overview.timezone}
        loading={loadingAction === "cancel"}
        onClose={() => setCancelOpen(false)}
        onConfirm={() => void cancelSubscription()}
      />
    </div>
  );
}
