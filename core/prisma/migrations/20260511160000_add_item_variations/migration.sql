-- CreateTable
CREATE TABLE "ItemVariation" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "externalItemId" TEXT NOT NULL,
    "externalVariationId" TEXT NOT NULL,
    "sku" TEXT,
    "sellerCustomField" TEXT,
    "attributeCombinations" JSONB NOT NULL,
    "availableQty" INTEGER NOT NULL DEFAULT 0,
    "soldQty" INTEGER NOT NULL DEFAULT 0,
    "price" DOUBLE PRECISION,
    "pictureIds" JSONB,
    "inventoryId" TEXT,
    "userProductId" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemVariation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ItemVariation_marketplaceAccountId_externalItemId_externalVariationId_key" ON "ItemVariation"("marketplaceAccountId", "externalItemId", "externalVariationId");

-- CreateIndex
CREATE INDEX "ItemVariation_itemId_idx" ON "ItemVariation"("itemId");

-- CreateIndex
CREATE INDEX "ItemVariation_marketplaceAccountId_idx" ON "ItemVariation"("marketplaceAccountId");

-- CreateIndex
CREATE INDEX "ItemVariation_externalItemId_idx" ON "ItemVariation"("externalItemId");

-- CreateIndex
CREATE INDEX "ItemVariation_sku_idx" ON "ItemVariation"("sku");

-- AddForeignKey
ALTER TABLE "ItemVariation" ADD CONSTRAINT "ItemVariation_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVariation" ADD CONSTRAINT "ItemVariation_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
