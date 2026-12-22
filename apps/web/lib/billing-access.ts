import {
  billingPlanIncludesFeature,
  type BillingAccessPlan,
  type BillingFeature,
} from "@orbmetrics/core/billing/billing-features";
import type { BillingPlan } from "@/lib/billing-plans";

/** Medição da cota mensal de pedidos, como a API devolve em `subscription.orderQuota`. */
export type BillingOrderQuotaView = {
  limit: number | null;
  /** Nulo fora de `ACTIVE`: medição desconhecida nunca é tratada como zero. */
  used: number | null;
  remaining: number | null;
  periodKey: string;
  resetsAt: string;
  metering: "NOT_ACTIVE" | "NOT_READY" | "ACTIVE";
  /** Cota excedida. */
  blocked: boolean;
  /** Medição ainda não pronta: indisponibilidade transitória, não é cota excedida. */
  unavailable: boolean;
  /** Fim da degustação de 15 dias do Free, só enquanto vigente; dentro dela a cota informa o consumo sem bloquear. */
  trialEndsAt?: string | null;
};

export type BillingEntitlementSourceView = "TRIAL" | "CAKTO" | "MANUAL" | "FREE" | null;

/** Campos de acesso de `subscription` em `/users/me`. Todos os campos aditivos são opcionais para respostas antigas. */
export interface SubscriptionAccessView {
  allowed?: boolean;
  plan?: BillingPlan;
  accessPlan?: BillingAccessPlan;
  accessFeatures?: BillingFeature[];
  productAccessAllowed?: boolean;
  collectionAllowed?: boolean;
  entitlementSource?: BillingEntitlementSourceView;
  termsVersion?: "LEGACY" | "V2";
  orderQuota?: BillingOrderQuotaView;
}

/**
 * Recursos efetivos do acesso. A lista da API prevalece (inclui direitos legados, como DRE e Curva ABC no Start
 * antigo); sem ela, vale o plano de acesso. Nunca deduzir recursos por posição de plano.
 */
export function subscriptionIncludesFeature(
  subscription: SubscriptionAccessView | null | undefined,
  feature: BillingFeature,
): boolean {
  if (!subscription) return false;
  if (subscription.accessFeatures) return subscription.accessFeatures.includes(feature);
  return subscription.accessPlan
    ? billingPlanIncludesFeature(subscription.accessPlan, feature)
    : false;
}

export function isFreeAccess(subscription: SubscriptionAccessView | null | undefined): boolean {
  return subscription?.entitlementSource === "FREE";
}

export type OrderQuotaState = "unlimited" | "available" | "exceeded" | "preparing";

export function orderQuotaState(
  subscription: SubscriptionAccessView | null | undefined,
): OrderQuotaState {
  const quota = subscription?.orderQuota;
  if (!quota || quota.limit === null) return "unlimited";
  if (quota.unavailable) return "preparing";
  if (quota.blocked) return "exceeded";
  return "available";
}

/** Direito de acesso válido, mas o produto está fechado por cota excedida ou medição ainda não pronta. */
export function isProductAccessBlockedByQuota(
  subscription: SubscriptionAccessView | null | undefined,
): boolean {
  return subscription?.allowed !== false && subscription?.productAccessAllowed === false;
}

export function isQuotaExceeded(subscription: SubscriptionAccessView | null | undefined): boolean {
  return isProductAccessBlockedByQuota(subscription) && orderQuotaState(subscription) === "exceeded";
}

export function isQuotaPreparing(subscription: SubscriptionAccessView | null | undefined): boolean {
  return isProductAccessBlockedByQuota(subscription) && orderQuotaState(subscription) === "preparing";
}
