-- CreateEnum
CREATE TYPE "MarketplaceAccountActionRequiredReason" AS ENUM ('SHOPEE_SELLER_REGISTRATION_REQUIRED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'MARKETPLACE_ACTION_REQUIRED';

-- AlterTable
ALTER TABLE "MarketplaceAccount"
ADD COLUMN "actionRequiredReason" "MarketplaceAccountActionRequiredReason",
ADD COLUMN "actionRequiredAt" TIMESTAMP(3),
ADD COLUMN "actionRequiredPreviousSyncStatus" TEXT,
ADD COLUMN "actionRequiredOccurrence" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "MarketplaceAccount_actionRequiredReason_idx"
ON "MarketplaceAccount"("actionRequiredReason");

-- Existing Shopee KYC occurrences are expected account state, not manual failures.
UPDATE "OperationalSyncFailure"
SET
  "status" = 'discarded',
  "resolvedAt" = CURRENT_TIMESTAMP,
  "lastSeenAt" = CURRENT_TIMESTAMP,
  "resolutionNote" = 'Tratado como cadastro de vendedor pendente na Shopee'
WHERE
  "status" IN ('pending_manual', 'retrying_manual')
  AND "marketplace" = 'SHOPEE'
  AND (
    "lastErrorMessage" ILIKE '%error_kyc_auth%'
    OR "lastErrorMessage" ILIKE '%complete the Seller Registration%'
  );
