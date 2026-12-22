import { PRICING_FEATURE_MATRIX, pricingPlanIncludesFeature } from "@/lib/pricing-feature-matrix";
import { BILLING_PLAN_CATALOG } from "@/lib/billing-plans";
import { billingAccessFeatures, BILLING_PLAN_ORDER_LIMITS } from "@orbmetrics/core/billing/billing-features";
import { PLAN_OFFER_ORDER, getPlanOffer } from "@/lib/plan-offer";

export const SITE_URL = "https://orbmetrics.example";

export const comparison = PRICING_FEATURE_MATRIX.map(({ label, feature }) => ({
  feature: label,
  free: pricingPlanIncludesFeature("FREE", feature),
  start: pricingPlanIncludesFeature("START", feature),
  legacyStart: billingAccessFeatures("START", true).includes(feature),
  pro: pricingPlanIncludesFeature("PRO", feature),
  scale: pricingPlanIncludesFeature("SCALE", feature),
}));

/** Linha de limite de pedidos da tabela comparativa, na ordem Free, Start, Pro e Scale. */
export const orderLimitComparison = PLAN_OFFER_ORDER.map((plan) => {
  const limit = BILLING_PLAN_ORDER_LIMITS[plan];
  return { plan, value: limit === null ? "Ilimitados" : new Intl.NumberFormat("pt-BR").format(limit) };
});

function offerDescription(plan: (typeof PLAN_OFFER_ORDER)[number], plansV2Available: boolean): string {
  const offer = getPlanOffer(plan, !plansV2Available);
  const parts = [
    ...(plansV2Available ? [offer.orderLimit] : []),
    ...(offer.inherits ? [`Tudo do ${offer.inherits}`] : []),
    ...offer.highlights,
  ];
  const soon = offer.comingSoon.length > 0 ? ` Em breve: ${offer.comingSoon.join(", ")}.` : "";
  return `${parts.join(", ")}.${soon}`;
}

function paidOffer(plan: "START" | "PRO" | "SCALE", interval: "MONTHLY" | "ANNUAL", plansV2Available: boolean) {
  const catalog = BILLING_PLAN_CATALOG[plan];
  const price = (interval === "ANNUAL" ? catalog.annualPriceBrl : catalog.monthlyPriceBrl).toFixed(2);
  return {
    "@type": "Offer",
    name: `${catalog.label} — ${interval === "ANNUAL" ? "recorrência anual" : "recorrência de 30 dias"}`,
    price,
    priceCurrency: "BRL",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price,
      priceCurrency: "BRL",
      unitText: interval === "ANNUAL" ? "YEAR" : "MONTH",
    },
    ...(interval === "MONTHLY" ? { description: offerDescription(plan, plansV2Available) } : {}),
    url: `${SITE_URL}/pricing`,
  };
}

const plansV2Faqs = [
  {
    q: "Como funciona o plano Free?",
    a: `Novas contas começam no Free, com até ${BILLING_PLAN_ORDER_LIMITS.FREE} pedidos por mês, sem cartão ou cobrança automática.`,
  },
  {
    q: "O que acontece se eu passar do limite de pedidos?",
    a: "Seus pedidos continuam sendo coletados e seus dados são preservados, sem cobrança extra. O acesso ao produto fica bloqueado até o início do mês seguinte (horário de São Paulo) ou até você mudar para um plano com limite maior; Assinatura, Suporte e Perfil continuam acessíveis.",
  },
];

const paidPlansFaqs = [
  {
    q: "Posso mudar de plano depois de contratar?",
    a: "Sim. Na área Assinatura é possível trocar o plano e alternar entre renovação mensal e anual pela integração com a Cakto.",
  },
  {
    q: "Qual plano faz mais sentido para a maioria dos sellers?",
    a: "O Pro tende a ser o ponto de equilíbrio entre operação, performance e profundidade analítica. Por isso ele aparece como o plano mais escolhido.",
  },
];

export function getPricingFaqs(plansV2Available: boolean) {
  return plansV2Available ? [...plansV2Faqs, ...paidPlansFaqs] : paidPlansFaqs;
}

export function getPricingJsonLd(plansV2Available: boolean) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "OrbMetrics",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url: SITE_URL,
        description:
          "Dashboard unificada para sellers de marketplace. Gerencie faturamento, lucro, anúncios e promoções em um só lugar.",
        offers: [
          ...(plansV2Available ? [{
            "@type": "Offer",
            name: "Free",
            price: "0",
            priceCurrency: "BRL",
            description: `${offerDescription("FREE", true)} Disponível para contas novas e existentes.`,
            url: `${SITE_URL}/pricing`,
          }] : []),
          ...(["MONTHLY", "ANNUAL"] as const).flatMap((interval) =>
            (["START", "PRO", "SCALE"] as const).map((plan) => paidOffer(plan, interval, plansV2Available)),
          ),
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: getPricingFaqs(plansV2Available).map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: { "@type": "Answer", text: faq.a },
        })),
      },
    ],
  };
}
