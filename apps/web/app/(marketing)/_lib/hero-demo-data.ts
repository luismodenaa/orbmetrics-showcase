export type HeroKpiTone = "blue" | "emerald" | "violet" | "cyan" | "indigo";

export type HeroProfitPoint = {
  date: string;
  profit: number;
};

export type HeroDreLine = {
  label: string;
  amount: number;
  percentOfRevenue: number;
  kind?: "line" | "section" | "total";
};

export type HeroCampaign = {
  name: string;
  spend: number;
  roas: number;
};

export type HeroChannel = {
  name: string;
  revenue: number;
  share: number;
  color: string;
};

export const HERO_SCENES = [
  { id: "overview", label: "Visão geral" },
  { id: "finance", label: "Financeiro" },
  { id: "ads", label: "Publicidade" },
  { id: "channels", label: "Vendas por canal" },
] as const;

export type HeroSceneId = (typeof HERO_SCENES)[number]["id"];

export const HERO_OVERVIEW = {
  revenue: 34_600,
  orders: 412,
  contributionMarginPct: 29.8,
  profitAfterAds: 8_420,
  contributionProfit: 10_312,
};

export const HERO_PROFIT_CHART: HeroProfitPoint[] = [
  { date: "24/05", profit: 420 },
  { date: "25/05", profit: 580 },
  { date: "26/05", profit: 310 },
  { date: "27/05", profit: 720 },
  { date: "28/05", profit: 640 },
  { date: "29/05", profit: 890 },
  { date: "30/05", profit: 760 },
  { date: "31/05", profit: 520 },
  { date: "01/06", profit: 680 },
  { date: "02/06", profit: 940 },
  { date: "03/06", profit: 810 },
  { date: "04/06", profit: 590 },
  { date: "05/06", profit: 720 },
  { date: "06/06", profit: 860 },
];

export const HERO_DRE = {
  grossRevenue: 34_600,
  contributionMargin: 10_312,
  contributionMarginPct: 29.8,
  operationalExpenses: 1_892,
  netProfit: 8_420,
  lines: [
    { label: "Receita bruta", amount: 34_600, percentOfRevenue: 100, kind: "section" as const },
    { label: "Deduções e taxas", amount: -4_180, percentOfRevenue: 12.1, kind: "line" as const },
    { label: "CMV", amount: -12_400, percentOfRevenue: 35.8, kind: "line" as const },
    { label: "Margem de contribuição", amount: 10_312, percentOfRevenue: 29.8, kind: "section" as const },
    { label: "Despesas operacionais", amount: -1_892, percentOfRevenue: 5.5, kind: "line" as const },
    { label: "Lucro líquido", amount: 8_420, percentOfRevenue: 24.3, kind: "total" as const },
  ] satisfies HeroDreLine[],
};

export const HERO_ADS = {
  roas: 3.8,
  acos: 26.3,
  spend: 2_517,
  salesBreakdown: [
    { name: "Vendas ADS", value: 9_564, color: "#6366f1" },
    { name: "Orgânico c/ ADS", value: 4_820, color: "#22c55e" },
    { name: "Orgânico s/ ADS", value: 2_116, color: "#94a3b8" },
  ],
  campaigns: [
    { name: "Campanha Full — Verão", spend: 1_420, roas: 4.2 },
    { name: "Remarketing Carrinho", spend: 1_097, roas: 3.1 },
  ] satisfies HeroCampaign[],
};

export const HERO_CHANNELS: HeroChannel[] = [
  { name: "Mercado Livre", revenue: 23_528, share: 68, color: "#FFE600" },
  { name: "Shopee", revenue: 7_612, share: 22, color: "#EE4D2D" },
  { name: "Amazon", revenue: 3_460, share: 10, color: "#FF9900" },
];

export function formatHeroBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatHeroBRLShort(value: number): string {
  if (value >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `R$ ${(value / 1_000).toFixed(1)}k`;
  return `R$ ${value.toFixed(0)}`;
}
