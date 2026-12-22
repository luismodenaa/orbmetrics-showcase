import { SubscriptionStatus, type BillingPlan } from "@prisma/client";
import {
  BILLING_PLAN_ORDER_LIMITS,
  billingAccessFeatures,
  type BillingAccessPlan,
  type BillingFeature,
} from "./billing-features";
import { freeOrderQuotaTrialEndsAt } from "./billing-order-quota";
import {
  normalizeBillingTermsVersion,
  type BillingTermsVersion,
} from "./billing-terms";

export type BillingEntitlementMode = "BETA" | "PAID";
export type BillingEntitlementSourceCode = "TRIAL" | "CAKTO" | "MANUAL" | "FREE";

export interface BillingEntitlementInput {
  plan: BillingPlan;
  status: SubscriptionStatus;
  trialEndsAt: Date;
  accessEndsAt: Date | null;
  pricingTermsVersion?: string | null;
  /** Marca cadastros iniciados sem trial após a ativação. */
  freePlanEligible?: boolean | null;
  /** Primeira conexão de marketplace do cadastro Free elegível; nula quando não há histórico gratuito. */
  firstMarketplaceConnectedAt?: Date | null;
  manualAccess?: {
    plan: BillingPlan;
    endsAt: Date | null;
    revokedAt: Date | null;
  } | null;
}

export interface BillingEntitlement {
  /** O owner tem direito de acesso (inclui Free). É o que o guard usa para responder 402. */
  allowed: boolean;
  /** As contas de marketplace continuam coletando. Nunca depende da cota de pedidos. */
  collectionAllowed: boolean;
  entitlementSource: BillingEntitlementSourceCode | null;
  accessPlan: BillingAccessPlan;
  termsVersion: BillingTermsVersion;
  features: BillingFeature[];
  /** Limite mensal de pedidos do contrato; null = ilimitado ou legado/BETA (sem cota). */
  orderLimit: number | null;
  /** Fim da degustação de 15 dias da cota do Free; null fora do acesso Free ou antes da primeira conexão. */
  orderQuotaTrialEndsAt: Date | null;
  trialAllowed: boolean;
  activePaidAllowed: boolean;
  paidAllowed: boolean;
  manualActive: boolean;
}

function activeManualAccess(
  manualAccess: BillingEntitlementInput["manualAccess"],
  now: Date,
): NonNullable<BillingEntitlementInput["manualAccess"]> | null {
  if (!manualAccess || manualAccess.revokedAt) return null;
  if (manualAccess.endsAt && manualAccess.endsAt.getTime() <= now.getTime()) return null;
  return manualAccess;
}

/**
 * Fonte única e pura de entitlement. Precedência preservada: cortesia MANUAL, depois TRIAL, depois pago
 * (CAKTO). Depois da ativação, o Free é o acesso padrão quando nenhuma dessas fontes está vigente.
 * Os termos do contrato são preservados e a cota do Free se aplica ao plano efetivo.
 */
export function resolveBillingEntitlement(
  subscription: BillingEntitlementInput,
  mode: BillingEntitlementMode,
  now: Date,
  freePlanAvailable = false,
): BillingEntitlement {
  const termsVersion = normalizeBillingTermsVersion(subscription.pricingTermsVersion);
  const legacyTerms = termsVersion === "LEGACY";
  const manual = activeManualAccess(subscription.manualAccess, now);
  const manualActive = manual !== null;
  const manualPlan = manual ? manual.plan : null;
  const nowMs = now.getTime();

  const trialAllowed =
    subscription.freePlanEligible !== true &&
    subscription.status === SubscriptionStatus.TRIALING &&
    subscription.trialEndsAt.getTime() > nowMs;
  const activePaidAllowed =
    subscription.status === SubscriptionStatus.ACTIVE &&
    Boolean(subscription.accessEndsAt && subscription.accessEndsAt.getTime() > nowMs);
  const canceledPaidAllowed =
    subscription.status === SubscriptionStatus.CANCELED &&
    Boolean(subscription.accessEndsAt && subscription.accessEndsAt.getTime() > nowMs);
  const paidAllowed = activePaidAllowed || canceledPaidAllowed;

  const build = (
    allowed: boolean,
    entitlementSource: BillingEntitlementSourceCode | null,
    accessPlan: BillingAccessPlan,
    enforceQuota: boolean,
  ): BillingEntitlement => ({
    allowed,
    collectionAllowed: allowed,
    entitlementSource,
    accessPlan,
    termsVersion,
    features: billingAccessFeatures(accessPlan, legacyTerms),
    orderLimit: enforceQuota && (!legacyTerms || accessPlan === "FREE")
      ? BILLING_PLAN_ORDER_LIMITS[accessPlan]
      : null,
    orderQuotaTrialEndsAt:
      accessPlan === "FREE" && entitlementSource === "FREE"
        ? freeOrderQuotaTrialEndsAt(subscription.firstMarketplaceConnectedAt)
        : null,
    trialAllowed,
    activePaidAllowed,
    paidAllowed,
    manualActive,
  });

  if (mode === "BETA") {
    return build(true, manualActive ? "MANUAL" : null, manualPlan ?? "PRO", false);
  }
  if (manualPlan) return build(true, "MANUAL", manualPlan, true);
  if (trialAllowed) return build(true, "TRIAL", "PRO", true);
  if (paidAllowed) return build(true, "CAKTO", subscription.plan, true);
  if (freePlanAvailable) return build(true, "FREE", "FREE", true);
  return build(false, null, subscription.plan, false);
}
