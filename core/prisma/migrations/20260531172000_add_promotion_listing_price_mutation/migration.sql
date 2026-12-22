CREATE TYPE "PromotionListingPriceRollbackStatus" AS ENUM (
  'NOT_NEEDED',
  'PENDING',
  'ROLLED_BACK',
  'SKIPPED_PRICE_CHANGED',
  'FAILED'
);

ALTER TABLE "PromotionMutationItem"
  ADD COLUMN "listingPriceBefore" DOUBLE PRECISION,
  ADD COLUMN "listingPriceRequested" DOUBLE PRECISION,
  ADD COLUMN "listingPriceAppliedAt" TIMESTAMP(3),
  ADD COLUMN "listingPriceRollbackStatus" "PromotionListingPriceRollbackStatus" NOT NULL DEFAULT 'NOT_NEEDED',
  ADD COLUMN "listingPriceRolledBackAt" TIMESTAMP(3),
  ADD COLUMN "listingPriceRollbackError" TEXT;
