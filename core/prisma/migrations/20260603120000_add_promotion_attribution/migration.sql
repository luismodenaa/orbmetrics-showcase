-- CreateTable
CREATE TABLE "PromotionOfferHistory" (
    "id" TEXT NOT NULL,
    "historyKey" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "promotionInternalId" TEXT,
    "promotionMlId" TEXT NOT NULL,
    "promotionType" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "variationId" TEXT,
    "offerId" TEXT,
    "refId" TEXT,
    "status" TEXT NOT NULL,
    "statusItem" TEXT,
    "originalPrice" DOUBLE PRECISION,
    "dealPrice" DOUBLE PRECISION,
    "discountPercent" DOUBLE PRECISION,
    "fixedPercentage" DOUBLE PRECISION,
    "fixedAmount" DOUBLE PRECISION,
    "meliPercent" DOUBLE PRECISION,
    "sellerPercent" DOUBLE PRECISION,
    "startsAt" TIMESTAMP(3),
    "finishesAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "rawPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromotionOfferHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderPromotionAttribution" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "orderExternalId" TEXT NOT NULL,
    "orderLineKey" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "title" TEXT,
    "variationId" TEXT,
    "sellerSku" TEXT,
    "soldAt" TIMESTAMP(3) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "fullUnitPrice" DOUBLE PRECISION,
    "saleFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingCostAllocated" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "costAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountSeller" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountMeli" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "promotionInternalId" TEXT,
    "promotionMlId" TEXT,
    "promotionType" TEXT,
    "offerId" TEXT,
    "fundingMode" TEXT,
    "attributionStatus" TEXT NOT NULL,
    "attributionMethod" TEXT NOT NULL,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "candidateOfferIds" JSONB,
    "ignoredFromCampaignMetrics" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "rawOrderItemPayload" JSONB,
    "rawDiscountPayload" JSONB,
    "attributedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderPromotionAttribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyPromotionPerformanceSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "promotionInternalId" TEXT,
    "promotionMlId" TEXT NOT NULL,
    "promotionType" TEXT,
    "ordersCount" INTEGER NOT NULL DEFAULT 0,
    "itemsCount" INTEGER NOT NULL DEFAULT 0,
    "unitsCount" INTEGER NOT NULL DEFAULT 0,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountSeller" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountMeli" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fees" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "profitMargin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ambiguousOrdersCount" INTEGER NOT NULL DEFAULT 0,
    "ambiguousRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unattributedCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyPromotionPerformanceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyPromotionProductPerformanceSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "promotionInternalId" TEXT,
    "promotionMlId" TEXT NOT NULL,
    "promotionType" TEXT,
    "mlItemId" TEXT NOT NULL,
    "title" TEXT,
    "sellerSku" TEXT,
    "itemsCount" INTEGER NOT NULL DEFAULT 0,
    "unitsCount" INTEGER NOT NULL DEFAULT 0,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discountTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fees" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "profitMargin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyPromotionProductPerformanceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PromotionOfferHistory_historyKey_key" ON "PromotionOfferHistory"("historyKey");

-- CreateIndex
CREATE INDEX "PromotionOfferHistory_marketplaceAccountId_mlItemId_startsAt_finishesAt_idx" ON "PromotionOfferHistory"("marketplaceAccountId", "mlItemId", "startsAt", "finishesAt");

-- CreateIndex
CREATE INDEX "PromotionOfferHistory_marketplaceAccountId_offerId_idx" ON "PromotionOfferHistory"("marketplaceAccountId", "offerId");

-- CreateIndex
CREATE INDEX "PromotionOfferHistory_marketplaceAccountId_promotionMlId_idx" ON "PromotionOfferHistory"("marketplaceAccountId", "promotionMlId");

-- CreateIndex
CREATE INDEX "PromotionOfferHistory_promotionInternalId_idx" ON "PromotionOfferHistory"("promotionInternalId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderPromotionAttribution_marketplaceAccountId_orderExternalId_orderLineKey_key" ON "OrderPromotionAttribution"("marketplaceAccountId", "orderExternalId", "orderLineKey");

-- CreateIndex
CREATE INDEX "OrderPromotionAttribution_marketplaceAccountId_soldAt_idx" ON "OrderPromotionAttribution"("marketplaceAccountId", "soldAt");

-- CreateIndex
CREATE INDEX "OrderPromotionAttribution_marketplaceAccountId_promotionMlId_soldAt_idx" ON "OrderPromotionAttribution"("marketplaceAccountId", "promotionMlId", "soldAt");

-- CreateIndex
CREATE INDEX "OrderPromotionAttribution_marketplaceAccountId_attributionStatus_soldAt_idx" ON "OrderPromotionAttribution"("marketplaceAccountId", "attributionStatus", "soldAt");

-- CreateIndex
CREATE INDEX "OrderPromotionAttribution_promotionInternalId_idx" ON "OrderPromotionAttribution"("promotionInternalId");

-- CreateIndex
CREATE INDEX "OrderPromotionAttribution_mlItemId_idx" ON "OrderPromotionAttribution"("mlItemId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPromotionPerformanceSnapshot_marketplaceAccountId_promotionMlId_date_key" ON "DailyPromotionPerformanceSnapshot"("marketplaceAccountId", "promotionMlId", "date");

-- CreateIndex
CREATE INDEX "DailyPromotionPerformanceSnapshot_userId_marketplace_date_idx" ON "DailyPromotionPerformanceSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "DailyPromotionPerformanceSnapshot_marketplaceAccountId_date_idx" ON "DailyPromotionPerformanceSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE INDEX "DailyPromotionPerformanceSnapshot_promotionInternalId_idx" ON "DailyPromotionPerformanceSnapshot"("promotionInternalId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPromoProductPerf_account_promo_item_date_key" ON "DailyPromotionProductPerformanceSnapshot"("marketplaceAccountId", "promotionMlId", "mlItemId", "date");

-- CreateIndex
CREATE INDEX "DailyPromoProductPerf_account_promo_date_idx" ON "DailyPromotionProductPerformanceSnapshot"("marketplaceAccountId", "promotionMlId", "date");

-- CreateIndex
CREATE INDEX "DailyPromoProductPerf_account_item_date_idx" ON "DailyPromotionProductPerformanceSnapshot"("marketplaceAccountId", "mlItemId", "date");

-- CreateIndex
CREATE INDEX "DailyPromoProductPerf_promotion_idx" ON "DailyPromotionProductPerformanceSnapshot"("promotionInternalId");

-- AddForeignKey
ALTER TABLE "PromotionOfferHistory" ADD CONSTRAINT "PromotionOfferHistory_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionOfferHistory" ADD CONSTRAINT "PromotionOfferHistory_promotionInternalId_fkey" FOREIGN KEY ("promotionInternalId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPromotionAttribution" ADD CONSTRAINT "OrderPromotionAttribution_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPromotionAttribution" ADD CONSTRAINT "OrderPromotionAttribution_promotionInternalId_fkey" FOREIGN KEY ("promotionInternalId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPromotionPerformanceSnapshot" ADD CONSTRAINT "DailyPromotionPerformanceSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPromotionPerformanceSnapshot" ADD CONSTRAINT "DailyPromotionPerformanceSnapshot_promotionInternalId_fkey" FOREIGN KEY ("promotionInternalId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPromotionProductPerformanceSnapshot" ADD CONSTRAINT "DailyPromotionProductPerformanceSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPromotionProductPerformanceSnapshot" ADD CONSTRAINT "DailyPromotionProductPerformanceSnapshot_promotionInternalId_fkey" FOREIGN KEY ("promotionInternalId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
