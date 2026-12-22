export type DashboardPeriod = "1d" | "yesterday" | "7d" | "14d" | "30d";
export type DashboardAbcMetric = "revenue" | "soldQty";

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

export interface DashboardSummary {
  // ── Faturamento ─────────────────────────────────────────────────
  totalRevenue: number | null;
  totalRevenueDelta: number;

  // ── Pedidos ──────────────────────────────────────────────────────
  totalOrders: number;
  totalOrdersDelta: number;
  cancelledOrders: number;
  returnedOrders: number;
  returnedRevenue: number;
  refundedOrders: number;
  totalUnits: number;
  totalUnitsDelta: number;
  avgTicket: number | null;
  avgTicketDelta: number;

  // ── Custos ───────────────────────────────────────────────────────
  taxes: number | null;
  taxesDelta: number;
  fees: number | null;
  feesDelta: number;
  shippingCosts: number | null;
  shippingCostsDelta: number;
  adSpend: number | null;
  adSpendDelta: number;
  cmv: number | null;
  cmvDelta: number;

  // ── Resultado ────────────────────────────────────────────────────
  contributionProfit: number | null;
  contributionProfitDelta: number;
  contributionMargin: number | null;
  contributionMarginDelta: number;
  netProfitAfterAds: number | null;
  netProfitAfterAdsDelta: number;
  netMarginAfterAds: number | null;
  netMarginAfterAdsDelta: number;
  grossProfit: number | null;
  grossProfitDelta: number;
  profitMargin: number | null;
  profitMarginDelta: number;

  // ── Outros ───────────────────────────────────────────────────────
  conversionRate: number;
  conversionRateDelta: number;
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
  marketplace: string;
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
  cumulativeSharePercent?: number;
  cumulativeRevenuePercent?: number;
  abcMetric?: DashboardAbcMetric;
}

export interface SalesHeatmapCell {
  dayOfWeek: number; // 0=Dom, 1=Seg, ..., 6=Sáb
  hour: number; // 0-23
  orders: number;
}

export interface SalesHeatmapResult {
  cells: SalesHeatmapCell[];
  totalOrders: number;
  avgDailyOrders: number;
  bestDay: number;
  bestHourStart: number;
  bestHourEnd: number;
  isAveraged: boolean;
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
    marketplace: string;
    orders: number;
  }>;
}

export interface MarketplaceRevenueSummary {
  marketplaceAccountId: string;
  sellerName: string | null;
  externalId: string;
  marketplace: string;
  revenue: number;
  orders: number;
  avgTicket: number;
  cancelledOrders: number;
}

export interface MarketplaceRevenueGroup {
  marketplace: string;
  revenue: number;
  orders: number;
  avgTicket: number;
  cancelledOrders: number;
  accounts: MarketplaceRevenueSummary[];
}

export interface DashboardOverview {
  summary: DashboardSummary;
  chartData: DashboardChartPoint[];
  topItems: DashboardTopItem[];
  abcItems: ABCItem[];
  byMarketplace: MarketplaceRevenueGroup[];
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

export interface DashboardAccountAward {
  marketplaceAccountId: string;
  marketplace: string;
  sellerName: string | null;
  externalId: string;
  lifetimeRevenue: number;
  currentTier: number | null;
  nextTier: number | null;
  progressRatio: number;
}

export interface SellerReputationData {
  id: string;
  marketplace: string;
  sellerName: string | null;
  reputation: {
    levelId: string | null;
    powerSellerStatus: string | null;
    positiveRate: number | null;
    negativeRate: number | null;
    neutralRate: number | null;
    claimsRate: number | null;
    delayedHandlingTimeRate: number | null;
    cancellationsRate: number | null;
    totalSales: number | null;
    completedSales: number | null;
    sales60d: number | null;
    lastSyncedAt: string | null;
  } | null;
}

export interface SyncStatusRow {
  id: string;
  marketplace: string;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  actionRequiredReason: string | null;
  actionRequiredAt: string | null;
  syncStatus: string; // pending | syncing | completed | error | action_required
  syncProgress: number;
  requiresTaxConfiguration: boolean;
  onboardingState:
    "core_ready" | "history_in_progress" | "history_done" | "not_started";
  onboardingPhase: string | null;
  lastSyncAt: string | null;
}
