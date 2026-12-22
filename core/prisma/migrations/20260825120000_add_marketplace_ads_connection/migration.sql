CREATE TABLE "MarketplaceAdsConnection" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "externalShopId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "isRefreshing" BOOLEAN NOT NULL DEFAULT false,
    "refreshClaimedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tokenStatus" TEXT NOT NULL DEFAULT 'healthy',
    "permissionStatus" TEXT NOT NULL DEFAULT 'pending',
    "coverage" JSONB,
    "lastSyncAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceAdsConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketplaceAdsConnection_marketplaceAccountId_key"
ON "MarketplaceAdsConnection"("marketplaceAccountId");

CREATE INDEX "MarketplaceAdsConnection_isActive_tokenStatus_idx"
ON "MarketplaceAdsConnection"("isActive", "tokenStatus");

ALTER TABLE "MarketplaceAdsConnection"
ADD CONSTRAINT "MarketplaceAdsConnection_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TYPE "AdsAuditRunKind" ADD VALUE IF NOT EXISTS 'ACCOUNT';

ALTER TABLE "ItemSalesCostSnapshot"
ADD COLUMN "marketplaceFees" DOUBLE PRECISION,
ADD COLUMN "shippingCost" DOUBLE PRECISION,
ADD COLUMN "accountTax" DOUBLE PRECISION;

ALTER TABLE "DailyAdSnapshot"
ADD COLUMN "attributionModel" TEXT,
ADD COLUMN "sourceMetricFamily" TEXT,
ADD COLUMN "metricAvailability" JSONB,
ADD COLUMN "attributedOrders" INTEGER,
ADD COLUMN "attributedItemsSold" INTEGER;

ALTER TABLE "DailyAdCampaignSnapshot"
ADD COLUMN "campaignType" TEXT,
ADD COLUMN "attributionModel" TEXT,
ADD COLUMN "sourceMetricFamily" TEXT,
ADD COLUMN "metricAvailability" JSONB,
ADD COLUMN "attributedOrders" INTEGER,
ADD COLUMN "attributedItemsSold" INTEGER;

ALTER TABLE "DailyAdItemSnapshot"
ADD COLUMN "campaignType" TEXT,
ADD COLUMN "attributionModel" TEXT,
ADD COLUMN "sourceMetricFamily" TEXT,
ADD COLUMN "metricAvailability" JSONB,
ADD COLUMN "attributedOrders" INTEGER,
ADD COLUMN "attributedItemsSold" INTEGER;

CREATE TABLE "AdsAuditAccountStage" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL,
    "clicks" INTEGER NOT NULL,
    "prints" INTEGER NOT NULL,
    "ctr" DOUBLE PRECISION NOT NULL,
    "cpc" DOUBLE PRECISION NOT NULL,
    "acos" DOUBLE PRECISION NOT NULL,
    "roas" DOUBLE PRECISION NOT NULL,
    "cvr" DOUBLE PRECISION NOT NULL,
    "directAmount" DOUBLE PRECISION NOT NULL,
    "indirectAmount" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL,
    "sov" DOUBLE PRECISION NOT NULL,
    "attributionModel" TEXT,
    "sourceMetricFamily" TEXT,
    "metricAvailability" JSONB,
    "attributedOrders" INTEGER,
    "attributedItemsSold" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdsAuditAccountStage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ads_audit_account_stage_key"
ON "AdsAuditAccountStage"("runId", "date");

CREATE INDEX "ads_audit_account_stage_run_idx"
ON "AdsAuditAccountStage"("runId");

ALTER TABLE "AdsAuditAccountStage"
ADD CONSTRAINT "AdsAuditAccountStage_runId_fkey"
FOREIGN KEY ("runId") REFERENCES "AdsAuditRun"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AdsAuditCampaignStage"
ADD COLUMN "campaignType" TEXT,
ADD COLUMN "attributionModel" TEXT,
ADD COLUMN "sourceMetricFamily" TEXT,
ADD COLUMN "metricAvailability" JSONB,
ADD COLUMN "attributedOrders" INTEGER,
ADD COLUMN "attributedItemsSold" INTEGER;

ALTER TABLE "AdsAuditItemStage"
ADD COLUMN "campaignType" TEXT,
ADD COLUMN "attributionModel" TEXT,
ADD COLUMN "sourceMetricFamily" TEXT,
ADD COLUMN "metricAvailability" JSONB,
ADD COLUMN "attributedOrders" INTEGER,
ADD COLUMN "attributedItemsSold" INTEGER;
