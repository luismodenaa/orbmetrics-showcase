export const BILLING_PLAN_CODES = ["START", "PRO", "SCALE"] as const;

/** Planos que existem como contrato pago (checkout, Cakto, cortesia manual). */
export type BillingPlanCode = (typeof BILLING_PLAN_CODES)[number];

/**
 * Planos de acesso. FREE nunca é um plano de assinatura: é um estado derivado de acesso
 * (sem cobrança, sem checkout, sem oferta Cakto) e por isso fica fora de BILLING_PLAN_CODES
 * e do enum BillingPlan do Prisma.
 */
export const BILLING_ACCESS_PLAN_CODES = ["FREE", ...BILLING_PLAN_CODES] as const;

export type BillingAccessPlan = (typeof BILLING_ACCESS_PLAN_CODES)[number];

export const BILLING_FEATURES = {
  CORE_ANALYTICS: "CORE_ANALYTICS",
  ADS_BASIC: "ADS_BASIC",
  ADS_ADVANCED: "ADS_ADVANCED",
  PROMOTIONS_CAMPAIGNS: "PROMOTIONS_CAMPAIGNS",
  FREIGHT_MANAGEMENT: "FREIGHT_MANAGEMENT",
  FINANCIAL_DRE: "FINANCIAL_DRE",
  SALES_ABC_CURVE: "SALES_ABC_CURVE",
  CUSTOMER_MCP: "CUSTOMER_MCP",
  MARKET_INTELLIGENCE: "MARKET_INTELLIGENCE",
} as const;

export type BillingFeature =
  (typeof BILLING_FEATURES)[keyof typeof BILLING_FEATURES];

/**
 * Recursos de cada plano de acesso, listados explicitamente (não por posição).
 * FREE libera todos os recursos existentes e é limitado apenas por pedidos; não é um degrau
 * inferior de recursos.
 */
export const BILLING_PLAN_FEATURES: Record<
  BillingAccessPlan,
  ReadonlyArray<BillingFeature>
> = {
  FREE: Object.values(BILLING_FEATURES),
  START: [BILLING_FEATURES.CORE_ANALYTICS, BILLING_FEATURES.ADS_BASIC],
  PRO: [
    BILLING_FEATURES.CORE_ANALYTICS,
    BILLING_FEATURES.ADS_BASIC,
    BILLING_FEATURES.ADS_ADVANCED,
    BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
    BILLING_FEATURES.FREIGHT_MANAGEMENT,
    BILLING_FEATURES.FINANCIAL_DRE,
    BILLING_FEATURES.SALES_ABC_CURVE,
    BILLING_FEATURES.CUSTOMER_MCP,
  ],
  SCALE: Object.values(BILLING_FEATURES),
};

/**
 * Direitos que o Start tinha antes dos termos v2 (DRE e Curva ABC). Contratos legados os mantêm
 * até cancelarem ou trocarem de plano; contratos v2 seguem BILLING_PLAN_FEATURES.
 */
export const LEGACY_START_GRANDFATHERED_FEATURES: ReadonlyArray<BillingFeature> =
  [BILLING_FEATURES.FINANCIAL_DRE, BILLING_FEATURES.SALES_ABC_CURVE];

/** Pedidos por mês civil de São Paulo (soma de todas as contas do owner). null = ilimitado. */
export const BILLING_PLAN_ORDER_LIMITS: Record<
  BillingAccessPlan,
  number | null
> = {
  FREE: 50,
  START: 200,
  PRO: 1500,
  SCALE: null,
};

/**
 * Recursos anunciados na oferta que ainda não existem como produto. São somente metadado de
 * oferta ("em breve"): não existe gate de backend para eles e nenhum plano os libera.
 */
export const BILLING_COMING_SOON_OFFER_ITEMS = [
  "INVENTORY_MANAGEMENT",
  "AI_AGENT",
] as const;

export type BillingComingSoonOfferItem =
  (typeof BILLING_COMING_SOON_OFFER_ITEMS)[number];

/** Itens de oferta "em breve" por plano pago (Free não os promete). */
export const BILLING_COMING_SOON_BY_PLAN: Record<
  BillingPlanCode,
  ReadonlyArray<BillingComingSoonOfferItem>
> = {
  START: [],
  PRO: ["INVENTORY_MANAGEMENT"],
  SCALE: ["AI_AGENT"],
};

export const BILLING_PLAN_LABELS: Record<BillingPlanCode, string> = {
  START: "Start",
  PRO: "Pro",
  SCALE: "Scale",
};

export const BILLING_ACCESS_PLAN_LABELS: Record<BillingAccessPlan, string> = {
  FREE: "Free",
  ...BILLING_PLAN_LABELS,
};

export const BILLING_FEATURE_MINIMUM_PLAN: Record<
  BillingFeature,
  BillingPlanCode
> = {
  CORE_ANALYTICS: "START",
  ADS_BASIC: "START",
  ADS_ADVANCED: "PRO",
  PROMOTIONS_CAMPAIGNS: "PRO",
  FREIGHT_MANAGEMENT: "PRO",
  FINANCIAL_DRE: "PRO",
  SALES_ABC_CURVE: "PRO",
  CUSTOMER_MCP: "PRO",
  MARKET_INTELLIGENCE: "SCALE",
};

export function isBillingPlanCode(value: unknown): value is BillingPlanCode {
  return (
    typeof value === "string" &&
    BILLING_PLAN_CODES.includes(value as BillingPlanCode)
  );
}

export function isBillingAccessPlan(value: unknown): value is BillingAccessPlan {
  return (
    typeof value === "string" &&
    BILLING_ACCESS_PLAN_CODES.includes(value as BillingAccessPlan)
  );
}

export function getMinimumPlanForFeature(
  feature: BillingFeature,
): BillingPlanCode {
  return BILLING_FEATURE_MINIMUM_PLAN[feature];
}

/** Recursos do plano nos termos v2, sem direitos legados. */
export function billingPlanIncludesFeature(
  plan: BillingAccessPlan,
  feature: BillingFeature,
): boolean {
  return BILLING_PLAN_FEATURES[plan].includes(feature);
}

/**
 * Recursos efetivos de um acesso. `legacyTerms` preserva DRE e Curva ABC do Start para
 * contratos anteriores aos termos v2.
 */
export function billingAccessFeatures(
  plan: BillingAccessPlan,
  legacyTerms: boolean,
): BillingFeature[] {
  const features = new Set(BILLING_PLAN_FEATURES[plan]);
  if (legacyTerms && plan === "START") {
    for (const feature of LEGACY_START_GRANDFATHERED_FEATURES) {
      features.add(feature);
    }
  }
  return Object.values(BILLING_FEATURES).filter((feature) =>
    features.has(feature),
  );
}
