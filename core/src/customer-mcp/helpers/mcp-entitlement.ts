import { SubscriptionStatus, type BillingPlan } from "@prisma/client";
import { resolveBillingEntitlement } from "../../billing/billing-entitlement";
import {
  evaluateOrderQuota,
  orderQuotaPeriodKeyOf,
  type OrderQuotaUsage,
} from "../../billing/billing-order-quota";
import type { IMcpAccessRepository } from "../interfaces/i-mcp-access.repository";
import {
  BILLING_FEATURES,
  billingPlanIncludesFeature,
} from "../../billing/billing-features";

export type McpIneligibleReason =
  | "NO_SUBSCRIPTION"
  | "PLAN_REQUIRED"
  | "TRIAL_EXPIRED"
  | "ACCESS_EXPIRED"
  | "SUBSCRIPTION_INACTIVE"
  | "ORDER_QUOTA_EXCEEDED"
  | "ORDER_QUOTA_UNAVAILABLE";

export type McpEntitlementSource = "MANUAL" | "PAID" | "TRIAL" | "FREE";

export interface McpEntitlementInput {
  plan: BillingPlan;
  status: SubscriptionStatus;
  trialEndsAt: Date;
  accessEndsAt: Date | null;
  pricingTermsVersion?: string | null;
  freePlanEligible?: boolean | null;
  firstMarketplaceConnectedAt?: Date | null;
  manualAccess?: {
    plan: BillingPlan;
    endsAt: Date | null;
    revokedAt: Date | null;
  } | null;
}

export type McpEntitlement =
  | {
      eligible: true;
      plan: "PRO" | "SCALE" | "FREE";
      source: McpEntitlementSource;
      endsAt: Date | null;
    }
  | { eligible: false; reason: McpIneligibleReason };

function includesMcp(plan: BillingPlan): boolean {
  return billingPlanIncludesFeature(plan, BILLING_FEATURES.CUSTOMER_MCP);
}

function resolveMcpBillingEntitlement(
  subscription: McpEntitlementInput,
  now: Date,
  freePlanAvailable: boolean,
) {
  const entitlement = resolveBillingEntitlement(subscription, "PAID", now, freePlanAvailable);
  const manual = subscription.manualAccess;
  if (entitlement.manualActive && manual && !includesMcp(manual.plan)) {
    return resolveBillingEntitlement({ ...subscription, manualAccess: null }, "PAID", now);
  }
  return entitlement;
}

/**
 * Commercial gate of the customer MCP. It evaluates the same pure entitlement source as the API guard
 * (`resolveBillingEntitlement`) from the real subscription facts, never from a synthesized plan, so BETA mode
 * alone grants nothing (mode is deliberately not an input: a proven entitlement counts in either mode and its
 * absence is never offset by the mode). The MCP is a PRO feature (FREE and SCALE include it); a manual grant
 * of a plan without it does not mask a valid paid or trial entitlement. `orderUsage` is the measured monthly order
 * usage of the owner: a limited contract above its limit is blocked like every product surface (never collection).
 * Missing or incomplete usage (limit without usage) is not proof of consumption: it is denied as temporarily unavailable,
 * never granted. Callers fetch the usage with `resolveMcpEntitlement`.
 */
export function evaluateMcpEntitlement(
  subscription: McpEntitlementInput | null,
  now: Date,
  options: { orderUsage?: OrderQuotaUsage | null; freePlanAvailable?: boolean } = {},
): McpEntitlement {
  if (!subscription) {
    return { eligible: false, reason: "NO_SUBSCRIPTION" };
  }

  const manual = subscription.manualAccess;
  const entitlement = resolveMcpBillingEntitlement(
    subscription,
    now,
    options.freePlanAvailable ?? subscription.freePlanEligible === true,
  );

  let granted: McpEntitlement | null = null;
  if (entitlement.entitlementSource === "MANUAL" && manual) {
    granted = {
      eligible: true,
      plan: manual.plan as "PRO" | "SCALE",
      source: "MANUAL",
      endsAt: manual.endsAt,
    };
  } else if (entitlement.entitlementSource === "TRIAL") {
    // The trial grants PRO in the current domain, whatever the chosen plan is.
    granted = { eligible: true, plan: "PRO", source: "TRIAL", endsAt: subscription.trialEndsAt };
  } else if (entitlement.entitlementSource === "CAKTO") {
    if (!includesMcp(subscription.plan)) {
      return { eligible: false, reason: "PLAN_REQUIRED" };
    }
    granted = {
      eligible: true,
      plan: subscription.plan as "PRO" | "SCALE",
      source: "PAID",
      endsAt: subscription.accessEndsAt,
    };
  } else if (entitlement.entitlementSource === "FREE") {
    granted = { eligible: true, plan: "FREE", source: "FREE", endsAt: null };
  }

  if (granted) {
    const quota = evaluateOrderQuota({
      limit: entitlement.orderLimit,
      usage: options.orderUsage,
      now,
      trialEndsAt: entitlement.orderQuotaTrialEndsAt,
    });
    if (quota.blocked) return { eligible: false, reason: "ORDER_QUOTA_EXCEEDED" };
    if (quota.unavailable) return { eligible: false, reason: "ORDER_QUOTA_UNAVAILABLE" };
    return granted;
  }

  if (subscription.status === SubscriptionStatus.TRIALING) {
    return { eligible: false, reason: "TRIAL_EXPIRED" };
  }
  if (
    subscription.status === SubscriptionStatus.ACTIVE ||
    subscription.status === SubscriptionStatus.CANCELED
  ) {
    return { eligible: false, reason: "ACCESS_EXPIRED" };
  }
  return { eligible: false, reason: "SUBSCRIPTION_INACTIVE" };
}

/** Order limit that applies to the MCP gate for this subscription (same source as the API); null = no quota. */
export function mcpOrderLimit(
  subscription: McpEntitlementInput | null,
  now: Date,
  freePlanAvailable = subscription?.freePlanEligible === true,
): number | null {
  if (!subscription) return null;
  return resolveMcpBillingEntitlement(subscription, now, freePlanAvailable).orderLimit;
}

/**
 * Evaluates the MCP entitlement with the real order usage: the usage is read only when the contract has a limit,
 * so unlimited and legacy contracts never touch the quota tables. Database errors propagate (fail closed).
 */
export async function resolveMcpEntitlement(
  access: Pick<IMcpAccessRepository, "findOrderUsage" | "findFreePlanAvailable">,
  ownerId: string,
  subscription: McpEntitlementInput | null,
  now: Date,
): Promise<McpEntitlement> {
  // A marca de cadastro só é gravada depois da ativação persistida e a ativação é irreversível.
  // Planos vigentes seguem independentes da leitura adicional de configuração.
  const freePlanAvailable = subscription?.freePlanEligible === true ||
    Boolean(subscription && !resolveBillingEntitlement(subscription, "PAID", now).allowed &&
      await access.findFreePlanAvailable());
  const limit = mcpOrderLimit(subscription, now, freePlanAvailable);
  const orderUsage =
    limit === null ? null : await access.findOrderUsage(ownerId, orderQuotaPeriodKeyOf(now));
  return evaluateMcpEntitlement(subscription, now, { orderUsage, freePlanAvailable });
}
