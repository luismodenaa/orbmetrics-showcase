-- CreateTable
CREATE TABLE "MarketplacePostPurchaseClaim" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "externalClaimId" TEXT NOT NULL,
    "resource" TEXT,
    "status" TEXT,
    "stage" TEXT,
    "type" TEXT,
    "reasonId" TEXT,
    "relatedEntities" JSONB,
    "raw" JSONB,
    "dateCreated" TIMESTAMP(3),
    "lastUpdated" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplacePostPurchaseClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceReturn" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "postPurchaseClaimId" TEXT,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "externalClaimId" TEXT NOT NULL,
    "externalReturnId" TEXT NOT NULL,
    "orderExternalId" TEXT NOT NULL,
    "itemId" TEXT,
    "variationId" TEXT,
    "contextType" TEXT,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "subtype" TEXT,
    "status" TEXT,
    "statusMoney" TEXT,
    "refundAt" TEXT,
    "totalQuantity" DOUBLE PRECISION,
    "returnQuantity" DOUBLE PRECISION,
    "raw" JSONB,
    "dateCreated" TIMESTAMP(3),
    "dateClosed" TIMESTAMP(3),
    "lastUpdated" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceReturn_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "DailyRevenueSnapshot"
ADD COLUMN "returnedOrders" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "returnedRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "WeeklyRevenueSnapshot"
ADD COLUMN "returnedOrders" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "returnedRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MonthlyRevenueSnapshot"
ADD COLUMN "returnedOrders" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "returnedRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "MarketplacePostPurchaseClaim_marketplaceAccountId_externalClaimId_key" ON "MarketplacePostPurchaseClaim"("marketplaceAccountId", "externalClaimId");

-- CreateIndex
CREATE INDEX "MarketplacePostPurchaseClaim_userId_marketplaceAccountId_idx" ON "MarketplacePostPurchaseClaim"("userId", "marketplaceAccountId");

-- CreateIndex
CREATE INDEX "MarketplacePostPurchaseClaim_externalClaimId_idx" ON "MarketplacePostPurchaseClaim"("externalClaimId");

-- CreateIndex
CREATE INDEX "MarketplacePostPurchaseClaim_marketplaceAccountId_lastUpdated_idx" ON "MarketplacePostPurchaseClaim"("marketplaceAccountId", "lastUpdated");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceReturn_marketplaceAccountId_externalReturnId_orderExternalId_key" ON "MarketplaceReturn"("marketplaceAccountId", "externalReturnId", "orderExternalId");

-- CreateIndex
CREATE INDEX "MarketplaceReturn_marketplaceAccountId_orderExternalId_idx" ON "MarketplaceReturn"("marketplaceAccountId", "orderExternalId");

-- CreateIndex
CREATE INDEX "MarketplaceReturn_userId_dateCreated_idx" ON "MarketplaceReturn"("userId", "dateCreated");

-- CreateIndex
CREATE INDEX "MarketplaceReturn_marketplaceAccountId_status_dateCreated_idx" ON "MarketplaceReturn"("marketplaceAccountId", "status", "dateCreated");

-- CreateIndex
CREATE INDEX "MarketplaceReturn_externalClaimId_idx" ON "MarketplaceReturn"("externalClaimId");

-- AddForeignKey
ALTER TABLE "MarketplacePostPurchaseClaim" ADD CONSTRAINT "MarketplacePostPurchaseClaim_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceReturn" ADD CONSTRAINT "MarketplaceReturn_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceReturn" ADD CONSTRAINT "MarketplaceReturn_postPurchaseClaimId_fkey" FOREIGN KEY ("postPurchaseClaimId") REFERENCES "MarketplacePostPurchaseClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;
