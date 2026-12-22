-- AlterTable
ALTER TABLE "MarketplaceAccount" ADD COLUMN     "reputationCancellationsRate" DOUBLE PRECISION,
ADD COLUMN     "reputationClaimsRate" DOUBLE PRECISION,
ADD COLUMN     "reputationCompletedSales" INTEGER,
ADD COLUMN     "reputationDelayedRate" DOUBLE PRECISION,
ADD COLUMN     "reputationLastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "reputationLevelId" TEXT,
ADD COLUMN     "reputationNegativeRate" DOUBLE PRECISION,
ADD COLUMN     "reputationNeutralRate" DOUBLE PRECISION,
ADD COLUMN     "reputationPositiveRate" DOUBLE PRECISION,
ADD COLUMN     "reputationPowerSeller" TEXT,
ADD COLUMN     "reputationSales60d" INTEGER,
ADD COLUMN     "reputationTotalSales" INTEGER;
