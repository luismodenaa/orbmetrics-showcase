import type { FinancialStatementStatus, Marketplace } from "@prisma/client";

export interface FinancialOverviewQueryInput {
  companyId?: string;
  marketplace?: Marketplace;
  marketplaceAccountId?: string;
  periodStart: Date;
  periodEnd: Date;
  timezone?: string;
}

export interface FinancialOverviewSeriesPoint {
  periodStart: Date;
  periodEnd: Date;
  netRevenue: number;
  expenses: number;
  netProfit: number;
}

export interface FinancialOverviewExpenseGroup {
  key: string;
  label: string;
  amount: number;
  percent: number;
}

export interface FinancialOverviewPendingEntry {
  id: string;
  description: string | null;
  amount: number;
  dueDate: Date;
  type: string;
  category: { id: string; name: string };
}

export interface FinancialOverviewResponse {
  period: {
    start: Date;
    end: Date;
    previousStart: Date;
    previousEnd: Date;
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
  series: FinancialOverviewSeriesPoint[];
  expenseComposition: FinancialOverviewExpenseGroup[];
  statement: {
    status: FinancialStatementStatus | "MISSING";
    computedAt: Date | null;
  };
}

export interface FinancialOverviewAttentionResponse {
  overdueEntries: number;
  upcomingEntries: number;
  pausedRecurrences: number;
  endingRecurrences: number;
  upcoming: FinancialOverviewPendingEntry[];
}
