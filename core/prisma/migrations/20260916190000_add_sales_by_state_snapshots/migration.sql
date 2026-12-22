-- Expand-only migration: a coluna em Order e nullable, sem DEFAULT ou indice,
-- para evitar reescrita e lock prolongado na tabela volumosa.
ALTER TABLE "Order"
ADD COLUMN "destinationStateCode" VARCHAR(2);

CREATE TABLE "DailySalesByStateSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "stateCode" VARCHAR(2) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "totalUnits" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailySalesByStateSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailySalesByStateSnapshot_marketplaceAccountId_date_stateCode_key"
ON "DailySalesByStateSnapshot"("marketplaceAccountId", "date", "stateCode");

CREATE INDEX "DailySalesByStateSnapshot_userId_date_idx"
ON "DailySalesByStateSnapshot"("userId", "date");

CREATE INDEX "DailySalesByStateSnapshot_userId_marketplace_date_idx"
ON "DailySalesByStateSnapshot"("userId", "marketplace", "date");

CREATE INDEX "DailySalesByStateSnapshot_marketplaceAccountId_date_idx"
ON "DailySalesByStateSnapshot"("marketplaceAccountId", "date");

ALTER TABLE "DailySalesByStateSnapshot"
ADD CONSTRAINT "DailySalesByStateSnapshot_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
