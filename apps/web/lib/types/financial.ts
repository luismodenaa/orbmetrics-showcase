export type FinancialCategoryType = "REVENUE" | "EXPENSE";
export type FinancialDreGroup =
  | "REVENUE"
  | "DEDUCTION"
  | "COGS"
  | "VARIABLE_COST"
  | "OPERATING_EXPENSE"
  | "FINANCIAL_EXPENSE"
  | "WITHDRAWAL"
  | "OTHER";

export type FinancialEntryType = "REVENUE" | "EXPENSE" | "WITHDRAWAL" | "ADJUSTMENT";
export type FinancialEntryOrigin = "MANUAL" | "IMPORTED";
export type FinancialEntryStatus = "PENDING" | "PAID" | "CANCELLED";
export type FinancialRecurrenceFrequency = "MONTHLY";
export type FinancialStatementGranularity = "MONTH";
export type FinancialStatementStatus = "COMPLETE" | "PARTIAL" | "STALE";

export interface FinancialCategory {
  id: string;
  userId: string | null;
  name: string;
  type: FinancialCategoryType;
  dreGroup: FinancialDreGroup;
  isSystem: boolean;
  active: boolean;
  sortOrder: number;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialEntry {
  id: string;
  userId: string;
  marketplaceAccountId: string | null;
  categoryId: string;
  category: FinancialCategory;
  type: FinancialEntryType;
  origin: FinancialEntryOrigin;
  competenceDate: string;
  cashDate: string | null;
  dueDate: string | null;
  amount: number;
  status: FinancialEntryStatus;
  description: string | null;
  notes: string | null;
  recurrenceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialEntrySummary {
  salesRevenue: number;
  marketplaceContributionAfterAds: number;
  manualRevenue: number;
  totalRevenue: number;
  totalExpenses: number;
  balance: number;
  count: number;
  pendingCount: number;
}

export interface PaginatedFinancialEntries {
  rows: FinancialEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: FinancialEntrySummary;
}

export interface FinancialEntryFilters {
  companyId?: string;
  periodStart?: string;
  periodEnd?: string;
  type?: FinancialEntryType;
  status?: FinancialEntryStatus;
  categoryId?: string;
  dreGroup?: FinancialDreGroup;
  marketplaceAccountId?: string;
  /** Filtro por marketplace quando nenhuma conta específica está selecionada */
  marketplace?: string;
  origin?: FinancialEntryOrigin;
  search?: string;
  page?: number;
  limit?: number;
}

export interface FinancialRecurrence {
  id: string;
  userId: string;
  marketplaceAccountId: string | null;
  categoryId: string;
  category: FinancialCategory;
  type: FinancialEntryType;
  amount: number;
  description: string;
  frequency: FinancialRecurrenceFrequency;
  dayOfMonth: number;
  startDate: string;
  endDate: string | null;
  nextRunAt: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialRecurrenceFilters {
  active?: boolean;
  marketplaceAccountId?: string;
  type?: FinancialEntryType;
  categoryId?: string;
  search?: string;
}

export interface FinancialOverviewResponse {
  period: {
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
  };
  kpis: {
    netRevenue: number;
    contributionMargin: number;
    operationalExpenses: number;
    netProfit: number;
    netMarginPercent: number;
    netRevenueDelta: number | null;
    contributionMarginDelta: number | null;
    operationalExpensesDelta: number | null;
    netProfitDelta: number | null;
  };
  series: Array<{
    periodStart: string;
    periodEnd: string;
    netRevenue: number;
    expenses: number;
    netProfit: number;
  }>;
  expenseComposition: Array<{
    key: string;
    label: string;
    amount: number;
    percent: number;
  }>;
  statement: {
    status: FinancialStatementStatus | "MISSING";
    computedAt: string | null;
  };
}

export interface FinancialOverviewAttentionResponse {
  overdueEntries: number;
  upcomingEntries: number;
  pausedRecurrences: number;
  endingRecurrences: number;
  upcoming: Array<{
    id: string;
    description: string | null;
    amount: number;
    dueDate: string;
    type: FinancialEntryType;
    category: { id: string; name: string };
  }>;
}

export interface FinancialOverviewFilters {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  periodStart: string;
  periodEnd: string;
}

export interface DreLine {
  key: string;
  label: string;
  amount: number;
  percentOfRevenue: number;
  level: number;
  kind: "section" | "line" | "total";
  children?: DreLine[];
}

export interface FinancialStatementSnapshot {
  id: string;
  userId: string;
  marketplaceAccountId: string | null;
  periodStart: string;
  periodEnd: string;
  monthKey: string;
  granularity: FinancialStatementGranularity;
  sourceVersion: string;
  status: FinancialStatementStatus;
  computedAt: string;
  grossRevenue: number;
  salesDeductions: number;
  netRevenue: number;
  marketplaceFees: number;
  shippingCosts: number;
  adsSpend: number;
  cogs: number;
  taxes: number;
  grossProfit: number;
  operationalExpenses: number;
  financialExpenses: number;
  otherIncome: number;
  otherExpenses: number;
  manualIncome: number;
  manualExpenses: number;
  importedAdjustments: number;
  netProfit: number;
  contributionMarginPercent: number;
  netMarginPercent: number;
  statementJson: {
    sourceVersion: string;
    statusReasons: string[];
    lines: DreLine[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface DreResponse {
  snapshot: FinancialStatementSnapshot | null;
  kpis: {
    grossRevenue: number;
    netRevenue: number;
    contributionMargin: number;
    operationalExpenses: number;
    netProfit: number;
    contributionMarginPercent: number;
    netMarginPercent: number;
  };
  lines: DreLine[];
  status: FinancialStatementStatus | "MISSING";
  computedAt: string | null;
  shouldRecompute: boolean;
  recomputeReason: "MISSING" | "STALE" | null;
}

export interface DreFilters {
  companyId?: string;
  marketplace?: string;
  monthKey?: string;
  periodStart?: string;
  periodEnd?: string;
  marketplaceAccountId?: string;
}
