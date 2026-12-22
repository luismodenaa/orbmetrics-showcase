CREATE TYPE "ShippingCostObservationEligibility" AS ENUM ('ELIGIBLE', 'INELIGIBLE');
CREATE TYPE "ShippingCostObservationSource" AS ENUM ('WEBHOOK', 'ORDERS_RECONCILE', 'AUDIT', 'SEED');
CREATE TYPE "ShippingCostPayerClass" AS ENUM ('SELLER', 'BUYER', 'UNKNOWN');
CREATE TYPE "ShippingPackageSource" AS ENUM ('LISTING_REGISTERED', 'SHIPMENT_REPORTED');
CREATE TYPE "ShippingCostSystemStatus" AS ENUM ('SUSPECTED', 'CONFIRMED', 'DISMISSED');
CREATE TYPE "ShippingCostReviewStatus" AS ENUM ('PENDING', 'VERIFIED', 'IGNORED');
CREATE TYPE "ShippingCostChangeDirection" AS ENUM ('INCREASE', 'DECREASE');
CREATE TYPE "ShippingCostCauseHint" AS ENUM ('PACKAGE_DIMENSIONS', 'WEIGHT', 'LOGISTIC_MODE', 'DISCOUNT', 'UNKNOWN');
CREATE TYPE "ShippingCostEvidenceRole" AS ENUM ('TRIGGER', 'CONFIRMATION');

CREATE TABLE "ShippingCostObservation" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "monitorKey" VARCHAR(255) NOT NULL,
    "shipmentExternalId" VARCHAR(128) NOT NULL,
    "orderExternalId" VARCHAR(128) NOT NULL,
    "externalItemId" VARCHAR(128) NOT NULL,
    "variationKey" VARCHAR(128) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "shipmentStatus" VARCHAR(64),
    "shipmentSubstatus" VARCHAR(64),
    "logisticMode" VARCHAR(64),
    "logisticType" VARCHAR(64),
    "logisticDirection" VARCHAR(32),
    "payerClass" "ShippingCostPayerClass" NOT NULL,
    "sellerCostCents" INTEGER,
    "receiverCostCents" INTEGER,
    "grossCostCents" INTEGER,
    "sellerDiscountSignature" VARCHAR(64),
    "contentHash" VARCHAR(64) NOT NULL,
    "eligibility" "ShippingCostObservationEligibility" NOT NULL,
    "ineligibilityReason" VARCHAR(128),
    "source" "ShippingCostObservationSource" NOT NULL,
    "providerCreatedAt" TIMESTAMP(3),
    "providerLastUpdatedAt" TIMESTAMP(3),
    "saleAt" TIMESTAMP(3) NOT NULL,
    "packageSnapshotId" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ShippingCostObservation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ListingPackageSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "externalItemId" VARCHAR(128) NOT NULL,
    "variationKey" VARCHAR(128) NOT NULL,
    "source" "ShippingPackageSource" NOT NULL,
    "heightMm" INTEGER,
    "widthMm" INTEGER,
    "lengthMm" INTEGER,
    "weightGrams" INTEGER,
    "volumeCubicMm" BIGINT,
    "contentHash" VARCHAR(64) NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "lastObservedAt" TIMESTAMP(3) NOT NULL,
    "captureReason" VARCHAR(64) NOT NULL,
    "shipmentExternalId" VARCHAR(128),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ListingPackageSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShippingCostMonitorState" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "monitorKey" VARCHAR(255) NOT NULL,
    "externalItemId" VARCHAR(128) NOT NULL,
    "variationKey" VARCHAR(128) NOT NULL,
    "logisticMode" VARCHAR(64) NOT NULL,
    "logisticType" VARCHAR(64) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "payerClass" "ShippingCostPayerClass" NOT NULL,
    "baselineCents" INTEGER,
    "baselineSampleSize" INTEGER NOT NULL DEFAULT 0,
    "candidateCents" INTEGER,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "candidateStartedAt" TIMESTAMP(3),
    "activeChangeFingerprint" VARCHAR(64),
    "lastObservationId" TEXT,
    "lastObservationAt" TIMESTAMP(3),
    "ruleVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ShippingCostMonitorState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShippingCostChangeEvent" (
    "id" TEXT NOT NULL,
    "monitorStateId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "externalItemId" VARCHAR(128) NOT NULL,
    "variationKey" VARCHAR(128) NOT NULL,
    "itemTitle" VARCHAR(255) NOT NULL,
    "itemSku" VARCHAR(128),
    "itemThumbnail" TEXT,
    "itemPermalink" TEXT,
    "logisticMode" VARCHAR(64) NOT NULL,
    "logisticType" VARCHAR(64) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "direction" "ShippingCostChangeDirection" NOT NULL,
    "systemStatus" "ShippingCostSystemStatus" NOT NULL DEFAULT 'SUSPECTED',
    "reviewStatus" "ShippingCostReviewStatus" NOT NULL DEFAULT 'PENDING',
    "previousCostCents" INTEGER NOT NULL,
    "currentCostCents" INTEGER NOT NULL,
    "differenceCents" INTEGER NOT NULL,
    "causeHint" "ShippingCostCauseHint" NOT NULL DEFAULT 'UNKNOWN',
    "detectedAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "estimatedMonthlyUnits" INTEGER,
    "estimatedMonthlyImpactCents" INTEGER,
    "estimateWindowFrom" TIMESTAMP(3),
    "estimateWindowTo" TIMESTAMP(3),
    "previousPackageSnapshotId" TEXT,
    "currentPackageSnapshotId" TEXT,
    "transitionFingerprint" VARCHAR(64) NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ShippingCostChangeEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShippingCostChangeEvidence" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "role" "ShippingCostEvidenceRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShippingCostChangeEvidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShippingCostObservation_marketplaceAccountId_shipmentEx_key"
ON "ShippingCostObservation"("marketplaceAccountId", "shipmentExternalId", "orderExternalId", "externalItemId", "variationKey");
CREATE INDEX "ShippingCostObservation_userId_saleAt_idx" ON "ShippingCostObservation"("userId", "saleAt");
CREATE INDEX "ShippingCostObservation_marketplaceAccountId_saleAt_idx" ON "ShippingCostObservation"("marketplaceAccountId", "saleAt");
CREATE INDEX "ShippingCostObservation_monitorKey_saleAt_idx" ON "ShippingCostObservation"("monitorKey", "saleAt");
CREATE INDEX "ShippingCostObservation_eligibility_processedAt_idx" ON "ShippingCostObservation"("eligibility", "processedAt");

CREATE INDEX "ListingPackageSnapshot_marketplaceAccountId_externalItem_idx"
ON "ListingPackageSnapshot"("marketplaceAccountId", "externalItemId", "variationKey", "source", "validFrom");
CREATE INDEX "ListingPackageSnapshot_userId_validFrom_idx" ON "ListingPackageSnapshot"("userId", "validFrom");
CREATE INDEX "ListingPackageSnapshot_contentHash_idx" ON "ListingPackageSnapshot"("contentHash");

CREATE UNIQUE INDEX "ShippingCostMonitorState_monitorKey_key" ON "ShippingCostMonitorState"("monitorKey");
CREATE UNIQUE INDEX "ShippingCostMonitorState_marketplaceAccountId_externalI_key"
ON "ShippingCostMonitorState"("marketplaceAccountId", "externalItemId", "variationKey", "logisticMode", "logisticType", "quantity", "payerClass");
CREATE INDEX "ShippingCostMonitorState_userId_marketplaceAccountId_idx" ON "ShippingCostMonitorState"("userId", "marketplaceAccountId");

CREATE UNIQUE INDEX "ShippingCostChangeEvent_transitionFingerprint_key" ON "ShippingCostChangeEvent"("transitionFingerprint");
CREATE INDEX "ShippingCostChangeEvent_userId_detectedAt_idx" ON "ShippingCostChangeEvent"("userId", "detectedAt");
CREATE INDEX "ShippingCostChangeEvent_marketplaceAccountId_detectedAt_idx" ON "ShippingCostChangeEvent"("marketplaceAccountId", "detectedAt");
CREATE INDEX "ShippingCostChangeEvent_systemStatus_reviewStatus_detected_idx"
ON "ShippingCostChangeEvent"("systemStatus", "reviewStatus", "detectedAt");
CREATE INDEX "ShippingCostChangeEvent_externalItemId_detectedAt_idx" ON "ShippingCostChangeEvent"("externalItemId", "detectedAt");

CREATE UNIQUE INDEX "ShippingCostChangeEvidence_eventId_observationId_key"
ON "ShippingCostChangeEvidence"("eventId", "observationId");
CREATE INDEX "ShippingCostChangeEvidence_observationId_idx" ON "ShippingCostChangeEvidence"("observationId");

ALTER TABLE "ShippingCostObservation"
ADD CONSTRAINT "ShippingCostObservation_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostObservation"
ADD CONSTRAINT "ShippingCostObservation_packageSnapshotId_fkey"
FOREIGN KEY ("packageSnapshotId") REFERENCES "ListingPackageSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ListingPackageSnapshot"
ADD CONSTRAINT "ListingPackageSnapshot_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostMonitorState"
ADD CONSTRAINT "ShippingCostMonitorState_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvent"
ADD CONSTRAINT "ShippingCostChangeEvent_monitorStateId_fkey"
FOREIGN KEY ("monitorStateId") REFERENCES "ShippingCostMonitorState"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvent"
ADD CONSTRAINT "ShippingCostChangeEvent_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvent"
ADD CONSTRAINT "ShippingCostChangeEvent_previousPackageSnapshotId_fkey"
FOREIGN KEY ("previousPackageSnapshotId") REFERENCES "ListingPackageSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvent"
ADD CONSTRAINT "ShippingCostChangeEvent_currentPackageSnapshotId_fkey"
FOREIGN KEY ("currentPackageSnapshotId") REFERENCES "ListingPackageSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvidence"
ADD CONSTRAINT "ShippingCostChangeEvidence_eventId_fkey"
FOREIGN KEY ("eventId") REFERENCES "ShippingCostChangeEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShippingCostChangeEvidence"
ADD CONSTRAINT "ShippingCostChangeEvidence_observationId_fkey"
FOREIGN KEY ("observationId") REFERENCES "ShippingCostObservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
