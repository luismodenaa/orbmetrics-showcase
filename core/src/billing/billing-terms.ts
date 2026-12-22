export const BILLING_TERMS_VERSIONS = ["LEGACY", "V2"] as const;

export type BillingTermsVersion = (typeof BILLING_TERMS_VERSIONS)[number];

/** Valor persistido em UserSubscription.pricingTermsVersion para os termos v2. Nulo no banco = legado. */
export const BILLING_TERMS_V2_STORED = "V2";

export function normalizeBillingTermsVersion(
  stored: string | null | undefined,
): BillingTermsVersion {
  return stored === BILLING_TERMS_V2_STORED ? "V2" : "LEGACY";
}

/**
 * Termos de uma assinatura nova. Dependem somente da ativação persistida dos termos v2 (BillingConfiguration),
 * nunca de relógio ou variável de ambiente da instância: toda instância grava o mesmo valor.
 */
export function termsForNewSubscription(
  plansV2ActivatedAt: Date | null | undefined,
): typeof BILLING_TERMS_V2_STORED | null {
  return plansV2ActivatedAt ? BILLING_TERMS_V2_STORED : null;
}

/**
 * Registra a coorte de cadastro sem trial com base em User.createdAt. O acesso efetivo ao Free
 * depende da ativação persistida e da vigência das outras fontes de acesso.
 */
export function freePlanEligibility(
  plansV2ActivatedAt: Date | null | undefined,
  userCreatedAt: Date | null | undefined,
): true | null {
  if (!plansV2ActivatedAt || !userCreatedAt) return null;
  return userCreatedAt.getTime() >= plansV2ActivatedAt.getTime() ? true : null;
}

export type TermsAfterPurchaseInput = {
  currentTerms: string | null | undefined;
  plansV2ActivatedAt: Date | null | undefined;
  paidAt: Date | null;
  eventType: string;
  currentPlan: string;
  currentInterval: string;
  nextPlan: string | undefined;
  nextInterval: string | undefined;
};

/**
 * Migração de contrato legado para termos v2. Retorna "V2" somente quando um contrato legado faz uma compra
 * nova (purchase_approved) ou troca de plano/periodicidade (subscription_renewed com oferta diferente), depois
 * da ativação dos termos v2. Renovação igual, cancelamento, recusa, reembolso e chargeback nunca migram;
 * retorna null quando nada deve mudar.
 */
export function termsAfterPurchase(
  input: TermsAfterPurchaseInput,
): typeof BILLING_TERMS_V2_STORED | null {
  if (!input.plansV2ActivatedAt || !input.paidAt || input.paidAt < input.plansV2ActivatedAt) {
    return null;
  }
  if (normalizeBillingTermsVersion(input.currentTerms) === "V2") return null;
  if (input.eventType === "purchase_approved") return BILLING_TERMS_V2_STORED;
  if (input.eventType === "subscription_renewed") {
    const changedPlan = Boolean(input.nextPlan) && input.nextPlan !== input.currentPlan;
    const changedInterval =
      Boolean(input.nextInterval) && input.nextInterval !== input.currentInterval;
    return changedPlan || changedInterval ? BILLING_TERMS_V2_STORED : null;
  }
  return null;
}
