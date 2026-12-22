-- CreateTable
CREATE TABLE "OperationalSyncFailure" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "userId" TEXT,
    "marketplace" "Marketplace",
    "source" TEXT NOT NULL,
    "queueName" TEXT NOT NULL,
    "phase" TEXT,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "retryable" BOOLEAN NOT NULL DEFAULT false,
    "isSystemic" BOOLEAN NOT NULL DEFAULT false,
    "jobId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "retryPayload" JSONB,
    "metadata" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperationalSyncFailure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OperationalSyncFailure_dedupeKey_key" ON "OperationalSyncFailure"("dedupeKey");

-- CreateIndex
CREATE INDEX "OperationalSyncFailure_marketplaceAccountId_status_createdAt_idx" ON "OperationalSyncFailure"("marketplaceAccountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OperationalSyncFailure_queueName_status_createdAt_idx" ON "OperationalSyncFailure"("queueName", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OperationalSyncFailure_classification_status_createdAt_idx" ON "OperationalSyncFailure"("classification", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OperationalSyncFailure_status_createdAt_idx" ON "OperationalSyncFailure"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "OperationalSyncFailure" ADD CONSTRAINT "OperationalSyncFailure_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
