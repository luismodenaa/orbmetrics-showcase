import {
  BILLING_PLAN_LABELS,
  BILLING_PLAN_CODES,
  type BillingFeature,
  type BillingAccessPlan as BillingAccessPlanCode,
  type BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";

export type BillingPlan = BillingPlanCode;
/** Plano de acesso efetivo devolvido pela API; "FREE" é um estado derivado, nunca um plano de checkout. */
export type BillingAccessPlan = BillingAccessPlanCode;
export type BillingInterval = "MONTHLY" | "ANNUAL";

export const BILLING_PLAN_VALUES: BillingPlan[] = [...BILLING_PLAN_CODES];

export { BILLING_PLAN_LABELS };

export const BILLING_FEATURE_LABELS: Record<BillingFeature, string> = {
  CORE_ANALYTICS: "Análises da operação",
  ADS_BASIC: "Visão básica de anúncios",
  ADS_ADVANCED: "Métricas completas de anúncios",
  PROMOTIONS_CAMPAIGNS: "Promoções e campanhas",
  FREIGHT_MANAGEMENT: "Gestão de fretes",
  FINANCIAL_DRE: "DRE financeiro",
  SALES_ABC_CURVE: "Curva ABC",
  CUSTOMER_MCP: "Conexões MCP",
  MARKET_INTELLIGENCE: "Inteligência de mercado",
};

export const BILLING_PLAN_CATALOG: Record<
  BillingPlan,
  {
    label: string;
    monthlyPriceBrl: number;
    annualPriceBrl: number;
    annualSavingsPercent: number;
  }
> = {
  START: {
    label: "Start",
    monthlyPriceBrl: 49.9,
    annualPriceBrl: 538.92,
    annualSavingsPercent: 10,
  },
  PRO: {
    label: "Pro",
    monthlyPriceBrl: 97.9,
    annualPriceBrl: 998.58,
    annualSavingsPercent: 15,
  },
  SCALE: {
    label: "Scale",
    monthlyPriceBrl: 197.9,
    annualPriceBrl: 1899.84,
    annualSavingsPercent: 20,
  },
};

export function billingPrice(
  plan: BillingPlan,
  billingInterval: BillingInterval,
): number {
  const prices = BILLING_PLAN_CATALOG[plan];
  return billingInterval === "ANNUAL"
    ? prices.annualPriceBrl
    : prices.monthlyPriceBrl;
}

export function formatBillingPrice(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatBillingMoney(value: string): string | null {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value as `${number}`);
}

export function billingIntervalLabel(billingInterval: BillingInterval): string {
  return billingInterval === "ANNUAL" ? "Anual" : "Mensal";
}

export function billingIntervalPriceSuffix(
  billingInterval: BillingInterval,
): string {
  return billingInterval === "ANNUAL" ? "/ano" : "/30 dias";
}

export function billingIntervalRenewalText(
  billingInterval: BillingInterval,
): string {
  return billingInterval === "ANNUAL" ? "renovação anual" : "renovação a cada 30 dias";
}

export function billingIntervalTrackingValue(
  billingInterval: BillingInterval,
): "monthly" | "annual" {
  return billingInterval === "ANNUAL" ? "annual" : "monthly";
}
