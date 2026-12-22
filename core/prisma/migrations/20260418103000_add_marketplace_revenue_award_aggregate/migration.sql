CREATE TABLE "MarketplaceRevenueAwardAggregate" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "lifetimeRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currentTier" INTEGER,
    "nextTier" INTEGER,
    "progressRatio" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceRevenueAwardAggregate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketplaceRevenueAwardAggregate_marketplaceAccountId_key" ON "MarketplaceRevenueAwardAggregate"("marketplaceAccountId");
CREATE INDEX "MarketplaceRevenueAwardAggregate_userId_idx" ON "MarketplaceRevenueAwardAggregate"("userId");
CREATE INDEX "MarketplaceRevenueAwardAggregate_userId_marketplace_idx" ON "MarketplaceRevenueAwardAggregate"("userId", "marketplace");
CREATE INDEX "MarketplaceRevenueAwardAggregate_marketplaceAccountId_idx" ON "MarketplaceRevenueAwardAggregate"("marketplaceAccountId");

ALTER TABLE "MarketplaceRevenueAwardAggregate"
ADD CONSTRAINT "MarketplaceRevenueAwardAggregate_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
