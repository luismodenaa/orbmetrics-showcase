-- Store Mercado Livre co-participation percentages on current promotion items.
ALTER TABLE "PromotionItem"
ADD COLUMN "meliPercent" DOUBLE PRECISION,
ADD COLUMN "sellerPercent" DOUBLE PRECISION;

-- Keep product-level promotion snapshots aligned with campaign-level funding fields.
ALTER TABLE "DailyPromotionProductPerformanceSnapshot"
ADD COLUMN "discountSeller" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "discountMeli" DOUBLE PRECISION NOT NULL DEFAULT 0;
