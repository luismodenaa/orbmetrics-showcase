CREATE TABLE "ItemVisitCollectionState" (
  "marketplaceAccountId" TEXT NOT NULL,
  "coverageStartDate" TIMESTAMP(3) NOT NULL,
  "cursor" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ItemVisitCollectionState_pkey" PRIMARY KEY ("marketplaceAccountId")
);

ALTER TABLE "ItemVisitCollectionState"
  ADD CONSTRAINT "ItemVisitCollectionState_marketplaceAccountId_fkey"
  FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
