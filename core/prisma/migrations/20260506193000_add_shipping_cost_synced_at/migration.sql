ALTER TABLE "Order" ADD COLUMN "shippingCostSyncedAt" TIMESTAMP(3);

UPDATE "Order"
SET "shippingCostSyncedAt" = COALESCE("syncedAt", NOW())
WHERE "shippingId" IS NOT NULL
  AND "shippingCost" > 0;

CREATE INDEX "Order_marketplaceAccountId_shippingCostSyncedAt_idx"
ON "Order"("marketplaceAccountId", "shippingCostSyncedAt");
