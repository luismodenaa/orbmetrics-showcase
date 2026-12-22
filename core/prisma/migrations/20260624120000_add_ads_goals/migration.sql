-- CreateTable
CREATE TABLE "AdsAccountGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "acosTarget" DOUBLE PRECISION,
    "roasTarget" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdsAccountGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdsCampaignGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT,
    "acosTarget" DOUBLE PRECISION,
    "roasTarget" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdsCampaignGoal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdsAccountGoal_marketplaceAccountId_key" ON "AdsAccountGoal"("marketplaceAccountId");

-- CreateIndex
CREATE INDEX "AdsAccountGoal_userId_idx" ON "AdsAccountGoal"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AdsCampaignGoal_marketplaceAccountId_campaignId_key" ON "AdsCampaignGoal"("marketplaceAccountId", "campaignId");

-- CreateIndex
CREATE INDEX "AdsCampaignGoal_userId_marketplaceAccountId_idx" ON "AdsCampaignGoal"("userId", "marketplaceAccountId");

-- AddForeignKey
ALTER TABLE "AdsAccountGoal" ADD CONSTRAINT "AdsAccountGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdsAccountGoal" ADD CONSTRAINT "AdsAccountGoal_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdsCampaignGoal" ADD CONSTRAINT "AdsCampaignGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdsCampaignGoal" ADD CONSTRAINT "AdsCampaignGoal_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
