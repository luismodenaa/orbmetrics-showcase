import {
  billingPlanIncludesFeature,
  type BillingAccessPlan,
  type BillingFeature,
} from "@orbmetrics/core/billing/billing-features";
import { OFFER_FEATURE_ROWS, getPlanOffer, planOfferLines } from "@/lib/plan-offer";

/** Linhas da tabela comparativa pública, derivadas do catálogo (recursos fora da oferta não aparecem). */
export const PRICING_FEATURE_MATRIX: ReadonlyArray<{
  label: string;
  feature: BillingFeature;
}> = OFFER_FEATURE_ROWS;

export function pricingPlanIncludesFeature(
  plan: BillingAccessPlan,
  feature: BillingFeature,
): boolean {
  return billingPlanIncludesFeature(plan, feature);
}

/** Benefícios de um plano para listas curtas: limite de pedidos, herança, destaques e itens em breve. */
export function getPricingPlanBenefits(plan: BillingAccessPlan): ReadonlyArray<string> {
  return planOfferLines(getPlanOffer(plan)).map(({ label, comingSoon }) =>
    comingSoon ? `${label} (em breve)` : label,
  );
}
