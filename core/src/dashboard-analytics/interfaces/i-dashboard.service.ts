import { Marketplace } from "@prisma/client";

export type DashboardPeriod = "1d" | "yesterday" | "7d" | "14d" | "30d";
export type DashboardAbcMetric = "revenue" | "soldQty";

/** Objeto runtime para uso com ParseEnumPipe do NestJS (GAP 17/19). */
export const DASHBOARD_PERIOD_VALUES = {
  "1d": "1d",
  yesterday: "yesterday",
  "7d": "7d",
  "14d": "14d",
  "30d": "30d",
} as const;

export interface DashboardFilters {
  companyId?: string;
  marketplace?: Marketplace;
  /** Filter by a specific connected account — takes priority over marketplace */
  marketplaceAccountId?: string;
  /** Resolved by DashboardService via MarketplaceAccountScopeService — do not set manually */
  accountIds?: string[];
  period?: DashboardPeriod;
  abcMetric?: DashboardAbcMetric;
  /** Timezone do usuário (IANA) — ex: "America/Sao_Paulo" */
  timezone?: string;
  /** Range customizado — quando presente, tem prioridade sobre period */
  dateFrom?: string; // ISO date string ex: "2025-01-01"
  dateTo?: string; // ISO date string ex: "2025-12-31"
}

export interface RevenueForecastResult {
  status: "ready" | "no_sales" | "no_accounts";
  asOfDate: string;
  monthStart: string;
  monthEnd: string;
  sampleFrom: string;
  sampleTo: string;
  sampleDays: number;
  remainingDays: number;
  realized: number;
  sampleRevenue: number;
  dailyAverage: number;
  projectedRemaining: number;
  projectedTotal: number;
  channels: Array<{
    marketplaceAccountId: string;
    marketplace: string;
    label: string;
    realized: number;
    projectedTotal: number;
  }>;
  chart: Array<{ date: string; actual: number | null; projected: number | null }>;
}

/** KPIs do período com comparação vs período anterior */
export interface DashboardSummary {
  // ── Faturamento ─────────────────────────────────────────────────
  totalRevenue: number | null;
  totalRevenueDelta: number;

  // ── Pedidos ──────────────────────────────────────────────────────
  totalOrders: number; // pedidos aprovados no período
  totalOrdersDelta: number;
  cancelledOrders: number; // pedidos cancelados no período
  returnedOrders: number; // pedidos com devolução registrada no período de venda
  returnedRevenue: number; // valor bruto das vendas devolvidas no período
  refundedOrders: number; // alias legado de returnedOrders
  totalUnits: number;
  totalUnitsDelta: number;
  avgTicket: number | null;
  avgTicketDelta: number;

  // ── Custos ───────────────────────────────────────────────────────
  taxes: number | null; // Impostos
  taxesDelta: number;
  fees: number | null; // Taxas Mercado Livre (Taxas / sale_fee)
  feesDelta: number;
  shippingCosts: number | null; // Fretes / Custos Logísticos
  shippingCostsDelta: number;
  adSpend: number | null; // Ads / Publicidade
  adSpendDelta: number;
  cmv: number | null; // CMV — custo da mercadoria vendida (0 até cadastro de custos)
  cmvDelta: number;

  // ── Resultado ────────────────────────────────────────────────────
  contributionProfit: number | null; // Lucro após contribuição = receita − taxas − fretes − CMV − imposto
  contributionProfitDelta: number;
  contributionMargin: number | null; // contributionProfit ÷ receita × 100
  contributionMarginDelta: number;
  netProfitAfterAds: number | null; // Lucro após Ads = receita − taxas − fretes − Ads − CMV − imposto
  netProfitAfterAdsDelta: number;
  netMarginAfterAds: number | null; // netProfitAfterAds ÷ receita × 100
  netMarginAfterAdsDelta: number;
  grossProfit: number | null; // Lucro Bruto = receita − todos os custos
  grossProfitDelta: number;
  profitMargin: number | null; // Margem de Lucro %
  profitMarginDelta: number;

  // ── Outros ───────────────────────────────────────────────────────
  conversionRate: number;
  conversionRateDelta: number;
  /** Visitas aos anúncios no período (ItemPerformanceSnapshot) */
  totalVisits: number;
  totalVisitsDelta: number;
}

export interface DashboardChartPoint {
  date: string;
  revenue: number;
  profit: number;
}

export interface DashboardTopItem {
  externalId: string;
  marketplace: Marketplace;
  title: string;
  thumbnail: string;
  sku: string | null;
  revenue: number;
  soldQty: number;
  profit: number;
  profitMargin: number;
}

export interface ABCItem extends DashboardTopItem {
  abcClass: "A" | "B" | "C";
  cumulativeSharePercent: number;
  abcMetric: DashboardAbcMetric;
}

export interface SalesHeatmapCell {
  dayOfWeek: number; // 0=Dom, 1=Seg, ..., 6=Sáb
  hour: number; // 0-23
  orders: number; // contagem real ou média por semana
}

export interface SalesHeatmapResult {
  cells: SalesHeatmapCell[];
  totalOrders: number;
  avgDailyOrders: number;
  bestDay: number; // dayOfWeek com mais pedidos
  bestHourStart: number; // início da janela de 6h mais movimentada
  bestHourEnd: number; // (bestHourStart + 6) % 24
  isAveraged: boolean; // true quando período > 7 dias
}

export interface SalesByStateEntry {
  stateCode: string;
  revenue: number;
  orders: number;
  totalUnits: number;
}

export interface SalesByStateResult {
  states: SalesByStateEntry[];
  totals: {
    revenue: number;
    orders: number;
    totalUnits: number;
  };
  unidentifiedOrders: Array<{
    marketplace: Marketplace;
    orders: number;
  }>;
}

export interface MarketplaceRevenueSummary {
  marketplaceAccountId: string;
  sellerName: string | null;
  externalId: string;
  marketplace: Marketplace;
  revenue: number;
  orders: number;
  avgTicket: number;
  cancelledOrders: number;
}

export interface MarketplaceRevenueGroup {
  marketplace: Marketplace;
  revenue: number;
  orders: number;
  avgTicket: number;
  cancelledOrders: number;
  accounts: MarketplaceRevenueSummary[];
}

export interface DashboardAccountAward {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  sellerName: string | null;
  externalId: string;
  lifetimeRevenue: number;
  currentTier: number | null;
  nextTier: number | null;
  progressRatio: number;
}

export interface DashboardMissingProductCostsNotice {
  count: number;
  soldQty: number;
  revenue: number;
}

export interface DashboardShippingCostAlert {
  count: number;
  estimatedMonthlyImpactCents: number;
  dateFrom: string;
  dateTo: string;
}

export interface DashboardOverviewResult {
  summary: DashboardSummary;
  chartData: DashboardChartPoint[];
  topItems: DashboardTopItem[];
  abcItems: ABCItem[];
  byMarketplace: MarketplaceRevenueGroup[];
}

export interface IDashboardService {
  getRevenueForecast(
    userId: string,
    filters: DashboardFilters,
  ): Promise<RevenueForecastResult>;
  getOverview(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardOverviewResult>;
  getSalesHeatmap(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesHeatmapResult>;
  getSalesByState(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesByStateResult>;
  getAccountAwards(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardAccountAward[]>;
  getMissingProductCostsNotice(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardMissingProductCostsNotice>;
  getShippingCostAlert(
    userId: string,
    filters: DashboardFilters,
  ): Promise<DashboardShippingCostAlert>;
}
