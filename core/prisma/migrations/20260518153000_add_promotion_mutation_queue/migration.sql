-- CreateEnum
CREATE TYPE "PromotionMutationOperation" AS ENUM ('CREATE', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "PromotionMutationStatus" AS ENUM ('QUEUED', 'CREATING_CAMPAIGN', 'APPLYING_ITEMS', 'SYNCING', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "PromotionMutationItemStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PROMOTION_PROCESSING_COMPLETED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PROMOTION_PROCESSING_PARTIAL';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PROMOTION_PROCESSING_FAILED';

-- CreateTable
CREATE TABLE "PromotionMutationRequest" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "marketplaceAccountId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "operation" "PromotionMutationOperation" NOT NULL,
    "status" "PromotionMutationStatus" NOT NULL DEFAULT 'QUEUED',
    "sourcePromotionId" TEXT,
    "campaignMlId" TEXT,
    "campaignType" TEXT,
    "campaignName" TEXT NOT NULL,
    "startDate" VARCHAR(32) NOT NULL,
    "finishDate" VARCHAR(32) NOT NULL,
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "processedItems" INTEGER NOT NULL DEFAULT 0,
    "successItems" INTEGER NOT NULL DEFAULT 0,
    "failedItems" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "jobId" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromotionMutationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromotionMutationItem" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "dealPrice" DOUBLE PRECISION NOT NULL,
    "topDealPrice" DOUBLE PRECISION,
    "status" "PromotionMutationItemStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromotionMutationItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PromotionMutationRequest_jobId_key" ON "PromotionMutationRequest"("jobId");

-- CreateIndex
CREATE INDEX "PromotionMutationRequest_ownerId_status_createdAt_idx" ON "PromotionMutationRequest"("ownerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PromotionMutationRequest_requestedByUserId_createdAt_idx" ON "PromotionMutationRequest"("requestedByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "PromotionMutationRequest_marketplaceAccountId_status_createdAt_idx" ON "PromotionMutationRequest"("marketplaceAccountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PromotionMutationRequest_operation_status_createdAt_idx" ON "PromotionMutationRequest"("operation", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PromotionMutationItem_requestId_mlItemId_key" ON "PromotionMutationItem"("requestId", "mlItemId");

-- CreateIndex
CREATE INDEX "PromotionMutationItem_requestId_status_idx" ON "PromotionMutationItem"("requestId", "status");

-- CreateIndex
CREATE INDEX "PromotionMutationItem_mlItemId_idx" ON "PromotionMutationItem"("mlItemId");

-- AddForeignKey
ALTER TABLE "PromotionMutationRequest" ADD CONSTRAINT "PromotionMutationRequest_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionMutationRequest" ADD CONSTRAINT "PromotionMutationRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionMutationRequest" ADD CONSTRAINT "PromotionMutationRequest_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionMutationItem" ADD CONSTRAINT "PromotionMutationItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PromotionMutationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- SeedQueueConfig
INSERT INTO "QueueConfig" ("id", "queueName", "concurrency", "intervalValue", "intervalUnit", "updatedAt")
VALUES ('promotion_mutations_queue_config', 'marketplace.promotions.mutations', 1, NULL, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("queueName") DO NOTHING;
