CREATE TYPE "FinancialCategoryType" AS ENUM ('REVENUE', 'EXPENSE');

CREATE TYPE "FinancialDreGroup" AS ENUM ('REVENUE', 'DEDUCTION', 'COGS', 'VARIABLE_COST', 'OPERATING_EXPENSE', 'FINANCIAL_EXPENSE', 'WITHDRAWAL', 'OTHER');

CREATE TYPE "FinancialEntryType" AS ENUM ('REVENUE', 'EXPENSE', 'WITHDRAWAL', 'ADJUSTMENT');

CREATE TYPE "FinancialEntryOrigin" AS ENUM ('MANUAL', 'IMPORTED');

CREATE TYPE "FinancialEntryStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

CREATE TYPE "FinancialRecurrenceFrequency" AS ENUM ('MONTHLY');

CREATE TABLE "FinancialCategory" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "type" "FinancialCategoryType" NOT NULL,
    "dreGroup" "FinancialDreGroup" NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinancialEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "categoryId" TEXT NOT NULL,
    "type" "FinancialEntryType" NOT NULL,
    "origin" "FinancialEntryOrigin" NOT NULL DEFAULT 'MANUAL',
    "competenceDate" TIMESTAMP(3) NOT NULL,
    "cashDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "amount" DOUBLE PRECISION NOT NULL,
    "status" "FinancialEntryStatus" NOT NULL DEFAULT 'PENDING',
    "description" TEXT,
    "notes" TEXT,
    "dedupeKey" TEXT,
    "recurrenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinancialRecurrence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "categoryId" TEXT NOT NULL,
    "type" "FinancialEntryType" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "description" TEXT NOT NULL,
    "frequency" "FinancialRecurrenceFrequency" NOT NULL DEFAULT 'MONTHLY',
    "dayOfMonth" INTEGER NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialRecurrence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinancialCategory_userId_name_key" ON "FinancialCategory"("userId", "name");
CREATE UNIQUE INDEX "FinancialCategory_system_name_key" ON "FinancialCategory"("name") WHERE "userId" IS NULL;
CREATE INDEX "FinancialCategory_userId_active_idx" ON "FinancialCategory"("userId", "active");
CREATE INDEX "FinancialCategory_type_active_idx" ON "FinancialCategory"("type", "active");

CREATE UNIQUE INDEX "FinancialEntry_dedupeKey_key" ON "FinancialEntry"("dedupeKey");
CREATE INDEX "FinancialEntry_userId_competenceDate_idx" ON "FinancialEntry"("userId", "competenceDate");
CREATE INDEX "FinancialEntry_userId_type_competenceDate_idx" ON "FinancialEntry"("userId", "type", "competenceDate");
CREATE INDEX "FinancialEntry_userId_status_competenceDate_idx" ON "FinancialEntry"("userId", "status", "competenceDate");
CREATE INDEX "FinancialEntry_marketplaceAccountId_competenceDate_idx" ON "FinancialEntry"("marketplaceAccountId", "competenceDate");
CREATE INDEX "FinancialEntry_categoryId_idx" ON "FinancialEntry"("categoryId");
CREATE INDEX "FinancialEntry_recurrenceId_idx" ON "FinancialEntry"("recurrenceId");

CREATE INDEX "FinancialRecurrence_userId_active_idx" ON "FinancialRecurrence"("userId", "active");
CREATE INDEX "FinancialRecurrence_userId_nextRunAt_idx" ON "FinancialRecurrence"("userId", "nextRunAt");
CREATE INDEX "FinancialRecurrence_marketplaceAccountId_idx" ON "FinancialRecurrence"("marketplaceAccountId");
CREATE INDEX "FinancialRecurrence_categoryId_idx" ON "FinancialRecurrence"("categoryId");

ALTER TABLE "FinancialCategory" ADD CONSTRAINT "FinancialCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinancialCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_recurrenceId_fkey" FOREIGN KEY ("recurrenceId") REFERENCES "FinancialRecurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FinancialRecurrence" ADD CONSTRAINT "FinancialRecurrence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialRecurrence" ADD CONSTRAINT "FinancialRecurrence_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialRecurrence" ADD CONSTRAINT "FinancialRecurrence_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinancialCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
