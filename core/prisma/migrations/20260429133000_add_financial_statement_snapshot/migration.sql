CREATE TYPE "FinancialStatementGranularity" AS ENUM ('MONTH');

CREATE TYPE "FinancialStatementStatus" AS ENUM ('COMPLETE', 'PARTIAL', 'STALE');

CREATE TABLE "FinancialStatementSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "monthKey" TIMESTAMP(3) NOT NULL,
    "granularity" "FinancialStatementGranularity" NOT NULL DEFAULT 'MONTH',
    "sourceVersion" TEXT NOT NULL DEFAULT 'dre:v1',
    "status" "FinancialStatementStatus" NOT NULL DEFAULT 'PARTIAL',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grossRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "salesDeductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "marketplaceFees" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingCosts" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adsSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cogs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "operationalExpenses" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "financialExpenses" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "otherIncome" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "otherExpenses" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "manualIncome" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "manualExpenses" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "importedAdjustments" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "contributionMarginPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netMarginPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "statementJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialStatementSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "financial_statement_snapshot_scope_key" ON "FinancialStatementSnapshot"("userId", "marketplaceAccountId", "monthKey", "granularity", "sourceVersion");
CREATE UNIQUE INDEX "financial_statement_snapshot_all_accounts_key" ON "FinancialStatementSnapshot"("userId", "monthKey", "granularity", "sourceVersion") WHERE "marketplaceAccountId" IS NULL;
CREATE INDEX "financial_statement_snapshot_user_month_idx" ON "FinancialStatementSnapshot"("userId", "monthKey");
CREATE INDEX "financial_statement_snapshot_account_month_idx" ON "FinancialStatementSnapshot"("userId", "marketplaceAccountId", "monthKey");
CREATE INDEX "financial_statement_snapshot_status_idx" ON "FinancialStatementSnapshot"("status");

ALTER TABLE "FinancialStatementSnapshot" ADD CONSTRAINT "FinancialStatementSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialStatementSnapshot" ADD CONSTRAINT "FinancialStatementSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
