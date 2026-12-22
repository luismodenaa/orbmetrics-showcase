ALTER TYPE "PromotionMutationOperation" ADD VALUE 'PARTICIPATE';

ALTER TABLE "PromotionMutationRequest"
ADD COLUMN "composerConfig" JSONB;

ALTER TABLE "PromotionMutationItem"
ALTER COLUMN "dealPrice" DROP NOT NULL,
ADD COLUMN "offerId" TEXT,
ADD COLUMN "stock" INTEGER;
