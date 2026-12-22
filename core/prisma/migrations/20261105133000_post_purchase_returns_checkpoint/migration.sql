-- Expand only: legacy rows remain unconfirmed and are reconciled in the existing window.
ALTER TABLE "MarketplacePostPurchaseClaim" ADD COLUMN "returnsSyncedVersion" TIMESTAMP(3);
