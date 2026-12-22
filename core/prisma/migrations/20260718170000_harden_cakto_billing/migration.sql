ALTER TABLE "UserSubscription"
  ADD COLUMN "pendingProviderOperation" VARCHAR(32),
  ADD COLUMN "pendingProviderPayload" JSONB,
  ADD COLUMN "providerSyncAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "providerSyncStartedAt" TIMESTAMP(3),
  ADD COLUMN "providerSyncNextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "providerSyncError" TEXT;

CREATE INDEX "UserSubscription_pendingProviderOperation_providerSyncNextAttemptAt_idx"
  ON "UserSubscription"("pendingProviderOperation", "providerSyncNextAttemptAt");

ALTER TABLE "CaktoWebhookEvent"
  ADD COLUMN "processingAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN "nextProcessingAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "CaktoWebhookEvent_processingStatus_nextProcessingAttemptAt_idx"
  ON "CaktoWebhookEvent"("processingStatus", "nextProcessingAttemptAt");
