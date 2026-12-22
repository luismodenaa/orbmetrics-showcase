import {
  BILLING_COMING_SOON_BY_PLAN,
  BILLING_FEATURES,
  billingAccessFeatures,
  BILLING_PLAN_ORDER_LIMITS,
  type BillingAccessPlan,
  type BillingComingSoonOfferItem,
  type BillingFeature,
  type BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";

/** Ordem de apresentação dos quatro planos de acesso. */
export const PLAN_OFFER_ORDER: ReadonlyArray<BillingAccessPlan> = ["FREE", "START", "PRO", "SCALE"];

export const PLAN_OFFER_NAMES: Record<BillingAccessPlan, string> = {
  FREE: "Free",
  START: "Start",
  PRO: "Pro",
  SCALE: "Scale",
};

/**
 * Texto público de cada recurso que o plano libera. Recursos sem linha própria na oferta (ex.: inteligência de
 * mercado, fora da oferta por decisão de produto) não aparecem em nenhum plano.
 */
const FEATURE_OFFER_LINES: Partial<Record<BillingFeature, ReadonlyArray<string>>> = {
  [BILLING_FEATURES.CORE_ANALYTICS]: [
    "Dashboard geral",
    "Análise de vendas",
    "Análise de produtos",
    "Lucro, custos e margem",
  ],
  [BILLING_FEATURES.ADS_BASIC]: ["Visão básica de anúncios"],
  [BILLING_FEATURES.ADS_ADVANCED]: ["Métricas completas de anúncios", "Gestão de campanhas Ads"],
  [BILLING_FEATURES.PROMOTIONS_CAMPAIGNS]: ["Gestão de promoções"],
  [BILLING_FEATURES.FREIGHT_MANAGEMENT]: ["Gestão de fretes"],
  [BILLING_FEATURES.FINANCIAL_DRE]: ["DRE financeiro"],
  [BILLING_FEATURES.SALES_ABC_CURVE]: ["Curva ABC"],
  [BILLING_FEATURES.CUSTOMER_MCP]: ["Conexão com clientes de IA (MCP)"],
};

/** Uma linha por recurso listado na oferta, na ordem de apresentação (base da tabela comparativa). */
export const OFFER_FEATURE_ROWS: ReadonlyArray<{ label: string; feature: BillingFeature }> = (
  Object.entries(FEATURE_OFFER_LINES) as Array<[BillingFeature, ReadonlyArray<string>]>
).flatMap(([feature, labels]) => labels.map((label) => ({ label, feature })));

const COMING_SOON_LABELS: Record<BillingComingSoonOfferItem, string> = {
  INVENTORY_MANAGEMENT: "Gestão de estoque",
  AI_AGENT: "Agente de IA integrado",
};

/** Linhas de atendimento e de operação que fazem parte da oferta, sem gate de produto. */
const SUPPORT_LINES: Record<BillingAccessPlan, ReadonlyArray<string>> = {
  FREE: [],
  START: ["Suporte humanizado"],
  PRO: [],
  SCALE: [
    "Gerente de contas dedicado",
    "Prioridade nos pedidos de melhoria",
    "Atendimento prioritário",
  ],
};

const MULTI_ACCOUNT_LINE: Record<BillingAccessPlan, string | null> = {
  FREE: "Multiconta",
  START: "Multicontas: Mercado Livre e Shopee",
  PRO: null,
  SCALE: null,
};

const DESCRIPTIONS: Record<BillingAccessPlan, string> = {
  FREE: "Para novos vendedores que querem conhecer a plataforma e acompanhar a operação com mais clareza.",
  START: "Para sellers que querem sair das planilhas e ter controle real da operação.",
  PRO: "Para quem já otimiza performance e precisa unir operação com anúncios.",
  SCALE: "Para operações maduras que precisam crescer sem limite de pedidos e com acompanhamento próximo.",
};

const CTAS: Record<BillingAccessPlan, string> = {
  FREE: "Criar conta",
  START: "Começar com Start",
  PRO: "Escolher Pro",
  SCALE: "Ir para Scale",
};

const numberFormat = new Intl.NumberFormat("pt-BR");

export function orderLimitLabel(plan: BillingAccessPlan): string {
  const limit = BILLING_PLAN_ORDER_LIMITS[plan];
  return limit === null ? "Pedidos ilimitados" : `Até ${numberFormat.format(limit)} pedidos por mês`;
}

const PAID_ORDER: ReadonlyArray<BillingPlanCode> = ["START", "PRO", "SCALE"];

function featureLines(features: ReadonlyArray<BillingFeature>): string[] {
  return features.flatMap((feature) => FEATURE_OFFER_LINES[feature] ?? []);
}

export interface PlanOffer {
  plan: BillingAccessPlan;
  name: string;
  description: string;
  cta: string;
  orderLimit: string;
  /** Plano pago anterior cujos recursos este plano inclui ("Tudo do Start"). */
  inherits: string | null;
  /** Só o que este plano acrescenta (Free: todos os recursos disponíveis). */
  highlights: string[];
  /** Recursos anunciados que ainda não existem como produto. Nunca são apresentados como disponíveis. */
  comingSoon: string[];
}

/**
 * Oferta pública derivada do catálogo de planos. Recursos listados vêm de BILLING_PLAN_FEATURES (mapa explícito,
 * não ranking); itens "em breve" vêm de BILLING_COMING_SOON_BY_PLAN.
 */
export function getPlanOffer(plan: BillingAccessPlan, legacyTerms = false): PlanOffer {
  const paidIndex = PAID_ORDER.indexOf(plan as BillingPlanCode);
  const previous = paidIndex > 0 ? PAID_ORDER[paidIndex - 1] : null;
  const previousFeatures = previous ? billingAccessFeatures(previous, legacyTerms) : [];
  const own =
    plan === "FREE"
      ? []
      : featureLines(
          billingAccessFeatures(plan, legacyTerms).filter(
            (feature) => !previousFeatures.includes(feature),
          ),
        );
  const multiAccount = MULTI_ACCOUNT_LINE[plan];
  const highlights =
    plan === "FREE"
      ? ["Todas as funcionalidades disponíveis", multiAccount ?? ""]
      : [...own, ...(multiAccount ? [multiAccount] : []), ...SUPPORT_LINES[plan]];
  const comingSoon =
    plan === "FREE" ? [] : BILLING_COMING_SOON_BY_PLAN[plan as BillingPlanCode].map((item) => COMING_SOON_LABELS[item]);

  return {
    plan,
    name: PLAN_OFFER_NAMES[plan],
    description: DESCRIPTIONS[plan],
    cta: CTAS[plan],
    orderLimit: orderLimitLabel(plan),
    inherits: previous ? PLAN_OFFER_NAMES[previous] : null,
    highlights: highlights.filter(Boolean),
    comingSoon,
  };
}

/** Linhas para listas de benefícios: limite de pedidos, herança, destaques e itens em breve (com o rótulo). */
export function planOfferLines(offer: PlanOffer, showOrderLimit = true): Array<{ label: string; comingSoon: boolean }> {
  return [
    ...(showOrderLimit ? [{ label: offer.orderLimit, comingSoon: false }] : []),
    ...(offer.inherits ? [{ label: `Tudo do ${offer.inherits}`, comingSoon: false }] : []),
    ...offer.highlights.map((label) => ({ label, comingSoon: false })),
    ...offer.comingSoon.map((label) => ({ label, comingSoon: true })),
  ];
}
