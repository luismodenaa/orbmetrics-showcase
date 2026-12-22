import type { LucideIcon } from "lucide-react";
import { PLAN_OFFER_ORDER, getPlanOffer, planOfferLines } from "@/lib/plan-offer";
import {
  BadgePercent,
  LayoutDashboard,
  LockKeyhole,
  Megaphone,
  Package,
  Scale,
  ShoppingCart,
  SlidersHorizontal,
  UserCog,
  Wallet,
} from "lucide-react";

export type FloatingMetricTone = "default" | "success" | "warning" | "danger" | "muted";

export type FloatingMetric = {
  label: string;
  value: string;
  tone?: FloatingMetricTone;
  positionClass: string;
  floatDelay?: string;
  mobileVisible?: boolean;
  desktopOnly?: boolean;
};

export const FLOATING_METRICS: FloatingMetric[] = [
  {
    label: "Faturamento Bruto",
    value: "R$ 34.600",
    tone: "success",
    positionClass: "left-0 top-[8%] -translate-x-[108%]",
    floatDelay: "0s",
    mobileVisible: true,
  },
  {
    label: "Visitas",
    value: "5.916",
    tone: "default",
    positionClass: "right-0 top-[6%] translate-x-[108%]",
    floatDelay: "0.8s",
    mobileVisible: true,
  },
  {
    label: "Custo Ads",
    value: "R$ 2.517",
    tone: "warning",
    positionClass: "left-0 top-[42%] -translate-x-[108%]",
    floatDelay: "1.2s",
    desktopOnly: true,
  },
  {
    label: "Reembolsos",
    value: "4 pedidos",
    tone: "danger",
    positionClass: "right-0 top-[38%] translate-x-[108%]",
    floatDelay: "0.4s",
    desktopOnly: true,
  },
  {
    label: "Relatório exportado",
    value: "PDF/XLS",
    tone: "muted",
    positionClass: "left-0 bottom-[18%] -translate-x-[108%]",
    floatDelay: "1.6s",
    desktopOnly: true,
  },
  {
    label: "ROI da campanha",
    value: "3,8×",
    tone: "success",
    positionClass: "right-0 bottom-[16%] translate-x-[108%]",
    floatDelay: "1.4s",
    mobileVisible: true,
  },
];

export const CLARITY_PILLARS = [
  {
    title: "Pare de fechar o dia no escuro",
    desc: "Centralize vendas, margem, taxas, frete e custo em uma leitura prática da operação.",
  },
  {
    title: "Enxergue o que realmente performa",
    desc: "Descubra quais produtos puxam resultado, quais anúncios merecem investimento e onde a rentabilidade está caindo.",
  },
  {
    title: "Decida mais rápido com contexto",
    desc: "Use comparativos e métricas de anúncios para escolher o que escalar, corrigir ou pausar.",
  },
];

export const BEFORE_AFTER = {
  before: {
    title: "Antes",
    text: "Planilhas, dados soltos, anúncio sem contexto e margem desaparecendo sem ninguém perceber a tempo.",
  },
  after: {
    title: "Depois",
    text: "Um painel que mostra o que vender, o que ajustar e onde sua operação realmente está ganhando dinheiro.",
  },
};

export type LandingModule = {
  title: string;
  desc: string;
  icon: LucideIcon;
  screenshot?: { light: string; dark: string };
};

export const LANDING_MODULES: LandingModule[] = [
  {
    title: "Dashboard unificada",
    desc: "Acompanhe faturamento, pedidos, margem e saúde da operação em um único painel.",
    icon: LayoutDashboard,
    screenshot: {
      light: "/lp-hero/img-hero-dark1.png",
      dark: "/lp-hero/img-hero-dark1.png",
    },
  },
  {
    title: "Análise de vendas",
    desc: "Leia períodos, produtos, contas e tendências sem depender de relatórios fragmentados.",
    icon: ShoppingCart,
    screenshot: {
      light: "/lp-hero/img-hero-dark1.png",
      dark: "/lp-hero/img-hero-dark1.png",
    },
  },
  {
    title: "Análise de produtos",
    desc: "Descubra quais SKUs puxam resultado, quais drenam margem e onde vale concentrar estoque.",
    icon: Package,
    screenshot: {
      light: "/lp-hero/img-hero-dark1.png",
      dark: "/lp-hero/img-hero-dark1.png",
    },
  },
  {
    title: "Métricas de anúncios e campanhas",
    desc: "Veja cliques, impressões, CTR, conversão e rentabilidade dos anúncios e campanhas com contexto real de negócio.",
    icon: Megaphone,
    screenshot: {
      light: "/lp-hero/img-hero-dark2.png",
      dark: "/lp-hero/img-hero-dark2.png",
    },
  },
  {
    title: "Gestão de custos",
    desc: "Centralize CMV, taxas, frete e impacto na margem para entender o lucro real da operação.",
    icon: Wallet,
    screenshot: {
      light: "/lp-hero/img-hero-dark1.png",
      dark: "/lp-hero/img-hero-dark1.png",
    },
  },
  {
    title: "Central de promoções",
    desc: "Replique campanhas vencedoras e acompanhe lucro e ROI com cupons e carrinhos abandonados.",
    icon: BadgePercent,
    screenshot: {
      light: "/lp-hero/img-hero-dark2.png",
      dark: "/lp-hero/img-hero-dark2.png",
    },
  },
];

export const PROBLEM_PIPELINE = [
  { label: "Faturamento", value: "R$ 128.400", tone: "neutral" as const },
  { label: "Taxas marketplace", value: "− R$ 18.200", tone: "negative" as const },
  { label: "Fretes", value: "− R$ 9.840", tone: "negative" as const },
  { label: "Custos de produtos", value: "− R$ 45.000", tone: "negative" as const },
  { label: "Impostos", value: "− R$ 4.280", tone: "negative" as const },
  {
    label: "Margem de contribuição",
    value: "R$ 51.880",
    pct: "40,4%",
    tone: "neutral" as const,
  },
  { label: "Ads", value: "− R$ 6.720", tone: "negative" as const },
  {
    label: "Margem após Ads",
    value: "R$ 45.160",
    pct: "35,2%",
    tone: "positive" as const,
  },
];

export const DECISIONS = [
  {
    question: "Qual produto devo escalar?",
    hint: "Ranking por margem e volume, não só por faturamento.",
  },
  {
    question: "Qual anúncio está queimando margem?",
    hint: "ROI com custo real — não só cliques e impressões.",
  },
  {
    question: "Qual SKU parece vender bem, mas dá pouco lucro?",
    hint: "Cruze CMV, taxas e frete por produto.",
  },
  {
    question: "Onde meu frete está destruindo resultado?",
    hint: "Impacto na margem por pedido e por região.",
  },
  {
    question: "Qual campanha merece mais verba?",
    hint: "Compare ROI entre campanhas com o mesmo período.",
  },
  {
    question: "O que devo pausar hoje?",
    hint: "Sinais de dreno: margem negativa, ads sem retorno, estoque parado.",
  },
];

export type LandingStat = {
  value: string;
  label: string;
};

export const LANDING_STATS: LandingStat[] = [
  {
    value: "R$ 10M+",
    label: "processados em pedidos de marketplace",
  },
  {
    value: "Margem real",
    label: "com taxas, frete, CMV e Ads no cálculo",
  },
  {
    value: "24/7",
    label: "sincronização contínua de vendas e métricas",
  },
];

export type LandingTestimonial = {
  quote: string;
  name: string;
  role: string;
  avatarInitials: string;
};

export const LANDING_TESTIMONIALS: LandingTestimonial[] = [
  {
    quote:
      "Descobri que 3 dos meus produtos mais vendidos tinham margem negativa depois do Ads.",
    name: "Camila Ribeiro",
    role: "Vendedor Mercado Livre · SP",
    avatarInitials: "CR",
  },
  {
    quote:
      "A parte de gestão de promoções é sensacional. No meu caso, que tenho mais de 1 mil SKUs, é perfeita!",
    name: "Rafael Mendes",
    role: "Operação multicanal · ML + Shopee",
    avatarInitials: "RM",
  },
  {
    quote:
      "A configuração de meta de publicidade, putz... me ajudou demais!",
    name: "Juliana Costa",
    role: "Vendedor Shopee · PR",
    avatarInitials: "JC",
  },
  {
    quote:
      "Tinha certo preconceito, já usei alguns e os números não batiam, rs. Mas até o momento tudo certo — e olha que já conectei mais de 5 contas!",
    name: "Bruno Almeida",
    role: "Vendedor Mercado Livre · MG",
    avatarInitials: "BA",
  },
  {
    quote:
      "Parabéns ao suporte, sempre dispostos a ajudar. Na apresentação, entraram na call super-rápido! Isso faz toda diferença.",
    name: "Fernanda Oliveira",
    role: "Gestora de marketplace · RJ",
    avatarInitials: "FO",
  },
  {
    quote: "Aguardando ansiosamente a liberação do TikTok Shop!!",
    name: "Thiago Nunes",
    role: "Vendedor Mercado Livre e TikTok Shop",
    avatarInitials: "TN",
  },
];

export const INTEGRATIONS = [
  {
    name: "Mercado Livre",
    logo: "/marketplaces/mercadolivre-logo.png",
    status: "Já disponível",
    statusClass: "text-emerald-700 dark:text-emerald-400",
    dotClass: "bg-emerald-500",
    opacity: "opacity-100",
    cardClass:
      "ring-2 ring-emerald-300/70 dark:ring-emerald-500/50 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]",
    logoClass: "bg-transparent",
  },
  {
    name: "Shopee",
    logo: "/marketplaces/shoppe-logo.png",
    status: "Já disponível",
    statusClass: "text-emerald-700 dark:text-emerald-400",
    dotClass: "bg-emerald-500",
    opacity: "opacity-100",
    cardClass:
      "ring-2 ring-emerald-300/70 dark:ring-emerald-500/50 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]",
    logoClass: "bg-white",
  },
  {
    name: "Amazon",
    logo: "/marketplaces/amazon-logo.png",
    status: "Em breve",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
  {
    name: "Shein",
    logo: "/marketplaces/shein-logo.png",
    status: "Em breve",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
  {
    name: "TikTok Shop",
    logo: "/marketplaces/tiktokshop-logo.png",
    status: "Em breve",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
];

export const SECURITY_FEATURE_CARD = {
  title: "Segurança que acompanha o seu dia a dia",
  description:
    "Você centraliza vendas e indicadores em um só lugar. Por trás disso, há camadas de proteção para manter sua conta e os dados da operação sob controle.",
  bullets: [
    "Infraestrutura com boas práticas de segurança",
    "Sem venda ou compartilhamento dos seus dados com terceiros",
    "Política de privacidade clara e acessível",
  ],
  ctaLabel: "Ler política de privacidade",
};

export const SECURITY_PILLARS: {
  icon: LucideIcon;
  title: string;
  description: string;
}[] = [
  {
    icon: LockKeyhole,
    title: "Seus dados protegidos",
    description:
      "Informações da conta e da operação trafegam com criptografia e acesso restrito à equipe autorizada.",
  },
  {
    icon: SlidersHorizontal,
    title: "Alterações com seu controle",
    description:
      "Sincronizamos vendas e métricas o tempo todo. Mudanças na conta do marketplace — promoções, SKU e gestão de anúncios — só quando você usa essas funções aqui, com permissões claras por pessoa.",
  },
  {
    icon: Scale,
    title: "Em conformidade com a LGPD",
    description:
      "Tratamos dados pessoais com transparência. Você pode consultar, corrigir ou solicitar exclusão quando precisar.",
  },
  {
    icon: UserCog,
    title: "Quem vê o quê, você define",
    description:
      "Convide colaboradores com permissões por área — cada pessoa acessa só o que precisa para trabalhar.",
  },
];

export type FaqItem = {
  q: string;
  a: string;
  guideSlug?: string;
};

export const FAQ_ITEMS: FaqItem[] = [
  {
    q: "Qual a diferença do OrbMetrics para o painel nativo do Mercado Livre?",
    a: "O painel nativo do Mercado Livre mostra dados isolados de uma conta, sem cruzar custos, taxas e frete. O OrbMetrics une vendas, CMV, taxas do marketplace, custo de frete e anúncios em uma leitura consolidada. Assim, você acompanha margem real e comparativos de período no mesmo contexto.",
  },
  {
    q: "Como o OrbMetrics calcula a margem real das vendas?",
    a: "O OrbMetrics organiza o CMV cadastrado pelo seller, as taxas do marketplace, os custos de frete e os impostos para calcular o lucro líquido real por produto e por período. Tudo é atualizado automaticamente conforme os pedidos chegam, sem soma manual.",
    guideSlug: "como-calcular-lucro-mercado-livre",
  },
  {
    q: "Dá para usar o OrbMetrics com mais de uma conta de marketplace?",
    a: "Sim. O OrbMetrics foi construído para multi-contas. Você pode conectar mais de uma conta do Mercado Livre ou da Shopee e ter uma visão consolidada ou separada da operação de cada uma.",
  },
  {
    q: "O OrbMetrics substitui as planilhas de controle de vendas?",
    a: "Sim. O objetivo central do OrbMetrics é eliminar a dependência de planilhas para controle de vendas, margem, anúncios e rentabilidade. Os dados chegam diretamente do marketplace e ficam organizados em um painel atualizado automaticamente.",
    guideSlug: "como-substituir-planilha-controle-vendas",
  },
  {
    q: "Preciso informar cartão para criar uma conta?",
    a: "Você pode criar sua conta sem cartão. Consulte a página de planos para ver as opções disponíveis e escolher a que atende à sua operação.",
  },
  {
    q: "Como funciona a renovação?",
    a: "A assinatura é renovada automaticamente a cada 30 dias ou anualmente pela Cakto, conforme a periodicidade escolhida, usando Cartão de Crédito ou Pix Automático. Se a renovação não for concluída, o acesso é pausado.",
  },
  {
    q: "Quais marketplaces são suportados?",
    a: "Hoje as integrações ativas são Mercado Livre e Shopee. Amazon, Shein e TikTok Shop seguem no roadmap e ainda não estão disponíveis para conexão.",
  },
  {
    q: "Consigo acompanhar vendas e anúncios no mesmo lugar?",
    a: "Sim. Esse é um dos diferenciais do OrbMetrics: unir operação, rentabilidade, anúncios, ranking e leitura de produtos no mesmo contexto — sem precisar alternar entre ferramentas.",
    guideSlug: "como-controlar-campanhas-product-ads",
  },
  {
    q: "Preciso instalar alguma coisa?",
    a: "Não. O OrbMetrics é uma plataforma web. Basta criar sua conta, conectar seu marketplace e acompanhar sua operação pelo navegador.",
  },
];

export const PRICING_PLANS = landingPricingPlans(true);

export function landingPricingPlans(plansV2Available: boolean) {
  return PLAN_OFFER_ORDER.map((plan) => {
    const offer = getPlanOffer(plan, !plansV2Available);
    return {
      value: plan,
      name: offer.name,
      description: offer.description,
      cta: offer.cta,
      featured: plan === "PRO",
      badge: plan === "PRO" ? "Mais escolhido" : undefined,
      features: planOfferLines(offer),
    };
  });
}
