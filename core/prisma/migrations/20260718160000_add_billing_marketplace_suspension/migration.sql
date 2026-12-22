ALTER TABLE "MarketplaceAccount"
ADD COLUMN "billingSuspendedAt" TIMESTAMP(3);

CREATE INDEX "MarketplaceAccount_billingSuspendedAt_idx"
ON "MarketplaceAccount"("billingSuspendedAt");
