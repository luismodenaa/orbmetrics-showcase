CREATE TABLE "ItemSalesCostSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "variationKey" VARCHAR(128) NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "soldQty" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemSalesCostSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ItemSalesCostSnapshot_marketplaceAccountId_externalId_vari_key"
ON "ItemSalesCostSnapshot"("marketplaceAccountId", "externalId", "variationKey", "date");

CREATE INDEX "ItemSalesCostSnapshot_userId_marketplace_date_idx"
ON "ItemSalesCostSnapshot"("userId", "marketplace", "date");

CREATE INDEX "ItemSalesCostSnapshot_marketplaceAccountId_date_idx"
ON "ItemSalesCostSnapshot"("marketplaceAccountId", "date");

ALTER TABLE "ItemSalesCostSnapshot"
ADD CONSTRAINT "ItemSalesCostSnapshot_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
