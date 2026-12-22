import type {
  FinancialStatementGranularity,
  FinancialStatementSnapshot,
  FinancialStatementStatus,
} from "@prisma/client";

export const FINANCIAL_STATEMENT_SOURCE_VERSION = "dre:v4-simple-item-cost";

export interface FinancialStatementScope {
  userId: string;
  marketplaceAccountId?: string | null;
  monthKey: Date;
  granularity?: FinancialStatementGranularity;
  sourceVersion?: string;
}

export interface FinancialStatementSnapshotData {
  userId: string;
  marketplaceAccountId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  monthKey: Date;
  granularity: FinancialStatementGranularity;
  sourceVersion: string;
  status: FinancialStatementStatus;
  computedAt: Date;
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
  statementJson: FinancialStatementJson;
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

export interface FinancialStatementJson {
  sourceVersion: string;
  statusReasons: string[];
  lines: DreLine[];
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
  computedAt: Date | null;
  shouldRecompute: boolean;
  recomputeReason: "MISSING" | "STALE" | null;
}

export interface ManualStatementTotals {
  salesDeductions: number;
  operationalExpenses: number;
  financialExpenses: number;
  otherIncome: number;
  otherExpenses: number;
  manualIncome: number;
  manualExpenses: number;
  importedAdjustments: number;
  cogs: number;
  taxes: number;
}
