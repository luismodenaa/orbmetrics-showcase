-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "normalizedName" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- Expand first so existing rows can be backfilled without rewriting unrelated data.
ALTER TABLE "MarketplaceAccount" ADD COLUMN "companyId" TEXT;

-- Every owner receives one automatic company. The identifier does not need to be
-- a CUID as long as it remains opaque and globally unique.
INSERT INTO "Company" ("id", "userId", "name", "normalizedName")
SELECT
    'cmp_' || md5(u."id" || clock_timestamp()::text),
    u."id",
    'Empresa principal',
    'empresa principal'
FROM "User" u
WHERE NOT EXISTS (
    SELECT 1 FROM "Member" m WHERE m."userId" = u."id"
);

-- Defensive fallback for legacy data whose owner is also represented as a member.
INSERT INTO "Company" ("id", "userId", "name", "normalizedName")
SELECT
    'cmp_' || md5(a."userId" || clock_timestamp()::text),
    a."userId",
    'Empresa principal',
    'empresa principal'
FROM (SELECT DISTINCT "userId" FROM "MarketplaceAccount") a
WHERE NOT EXISTS (SELECT 1 FROM "Company" c WHERE c."userId" = a."userId");

UPDATE "MarketplaceAccount" a
SET "companyId" = c."id"
FROM "Company" c
WHERE c."userId" = a."userId"
  AND c."normalizedName" = 'empresa principal'
  AND a."companyId" IS NULL;

ALTER TABLE "MarketplaceAccount" ALTER COLUMN "companyId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Company_userId_normalizedName_key" ON "Company"("userId", "normalizedName");
CREATE UNIQUE INDEX "Company_id_userId_key" ON "Company"("id", "userId");
CREATE INDEX "Company_userId_idx" ON "Company"("userId");
CREATE INDEX "MarketplaceAccount_userId_companyId_marketplace_isActive_idx"
ON "MarketplaceAccount"("userId", "companyId", "marketplace", "isActive");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MarketplaceAccount" ADD CONSTRAINT "MarketplaceAccount_companyId_userId_fkey"
FOREIGN KEY ("companyId", "userId") REFERENCES "Company"("id", "userId") ON DELETE NO ACTION ON UPDATE CASCADE;
