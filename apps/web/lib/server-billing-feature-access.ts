import { cookies } from "next/headers";
import {
  getMinimumPlanForFeature,
  type BillingFeature,
  type BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";
import {
  subscriptionIncludesFeature,
  type SubscriptionAccessView,
} from "@/lib/billing-access";

type SubscriptionAccess = SubscriptionAccessView & { allowed: boolean };

export type ServerBillingFeatureAccess =
  | { allowed: true }
  | { allowed: false; requiredPlan: BillingPlanCode };

export async function getServerBillingFeatureAccess(
  feature: BillingFeature,
): Promise<ServerBillingFeatureAccess> {
  const token = (await cookies()).get("orbmetrics_token")?.value;
  if (!token) return { allowed: true };

  try {
    const response = await fetch(`${process.env.BACKEND_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok) return { allowed: true };

    const user = (await response.json()) as {
      subscription?: SubscriptionAccess | null;
    };
    const subscription = user.subscription;
    // Só o recurso decide aqui; cota excedida ou medição pendente são tratadas pelo guard de rota e pela API.
    if (subscription?.allowed && subscriptionIncludesFeature(subscription, feature)) {
      return { allowed: true };
    }

    return { allowed: false, requiredPlan: getMinimumPlanForFeature(feature) };
  } catch {
    // O backend continua protegendo o endpoint durante falhas transitórias.
    return { allowed: true };
  }
}
