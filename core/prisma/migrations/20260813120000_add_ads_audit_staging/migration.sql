CREATE TYPE "AdsAuditRunKind" AS ENUM ('CAMPAIGN', 'ITEM');
CREATE TYPE "AdsAuditRunStatus" AS ENUM ('PENDING', 'FETCHING', 'RETRY_WAIT', 'READY_TO_PROMOTE', 'PROMOTING', 'COMPLETED', 'FAILED');

CREATE TABLE "AdsAuditRun" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "kind" "AdsAuditRunKind" NOT NULL,
    "dateFrom" TIMESTAMP(3) NOT NULL,
    "dateTo" TIMESTAMP(3) NOT NULL,
    "status" "AdsAuditRunStatus" NOT NULL DEFAULT 'PENDING',
    "nextOffset" INTEGER NOT NULL DEFAULT 0,
    "checkCount" INTEGER NOT NULL DEFAULT 0,
    "expectedChecksum" TEXT,
    "actualChecksum" TEXT,
    "manualFailureId" TEXT,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdsAuditRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdsAuditCampaignStage" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL,
    "clicks" INTEGER NOT NULL,
    "prints" INTEGER NOT NULL,
    "ctr" DOUBLE PRECISION NOT NULL,
    "cpc" DOUBLE PRECISION NOT NULL,
    "acos" DOUBLE PRECISION NOT NULL,
    "acosTarget" DOUBLE PRECISION,
    "roas" DOUBLE PRECISION NOT NULL,
    "directAmount" DOUBLE PRECISION NOT NULL,
    "indirectAmount" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "unitsQuantity" INTEGER NOT NULL,
    "strategy" TEXT,
    "budget" DOUBLE PRECISION,
    "roasTarget" DOUBLE PRECISION,
    "organicUnitsQuantity" INTEGER NOT NULL,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL,
    "organicItemsQuantity" INTEGER NOT NULL,
    "advertisingItemsQuantity" INTEGER NOT NULL,
    "cvr" DOUBLE PRECISION NOT NULL,
    "sov" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdsAuditCampaignStage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdsAuditItemStage" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "itemId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL,
    "clicks" INTEGER NOT NULL,
    "prints" INTEGER NOT NULL,
    "ctr" DOUBLE PRECISION NOT NULL,
    "cpc" DOUBLE PRECISION NOT NULL,
    "acos" DOUBLE PRECISION NOT NULL,
    "roas" DOUBLE PRECISION NOT NULL,
    "directAmount" DOUBLE PRECISION NOT NULL,
    "indirectAmount" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "unitsQuantity" INTEGER NOT NULL,
    "organicUnitsQuantity" INTEGER NOT NULL,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL,
    "organicItemsQuantity" INTEGER NOT NULL,
    "advertisingItemsQuantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdsAuditItemStage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ads_audit_run_scope_idx" ON "AdsAuditRun"("marketplaceAccountId", "kind", "dateFrom", "dateTo", "status");
CREATE INDEX "ads_audit_run_status_updated_idx" ON "AdsAuditRun"("status", "updatedAt");
CREATE INDEX "ads_audit_run_lease_idx" ON "AdsAuditRun"("leaseExpiresAt");
CREATE INDEX "ads_audit_run_manual_failure_idx" ON "AdsAuditRun"("manualFailureId");
CREATE UNIQUE INDEX "ads_audit_campaign_stage_key" ON "AdsAuditCampaignStage"("runId", "campaignId", "date");
CREATE INDEX "ads_audit_campaign_stage_run_idx" ON "AdsAuditCampaignStage"("runId");
CREATE UNIQUE INDEX "ads_audit_item_stage_key" ON "AdsAuditItemStage"("runId", "itemId", "campaignId", "date");
CREATE INDEX "ads_audit_item_stage_run_idx" ON "AdsAuditItemStage"("runId");

ALTER TABLE "AdsAuditRun" ADD CONSTRAINT "AdsAuditRun_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdsAuditCampaignStage" ADD CONSTRAINT "AdsAuditCampaignStage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AdsAuditRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdsAuditItemStage" ADD CONSTRAINT "AdsAuditItemStage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AdsAuditRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
