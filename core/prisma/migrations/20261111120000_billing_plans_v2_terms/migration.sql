-- Termos comerciais v2 e medição de pedidos (ORB-30). Expand-only e compatível com a versão anterior da aplicação:
-- colunas anuláveis sem DEFAULT/backfill/UPDATE e tabelas novas (nada é alterado em tabelas volumosas).
-- A ativação dos termos v2 é feita pela API (BILLING_ACTIVATE_PLANS_V2=true), uma única vez, nunca por esta migration.
-- Linhas existentes continuam nulas: termos legados e sem elegibilidade ao Free (falha fechada).
ALTER TABLE "BillingConfiguration" ADD COLUMN "plansV2ActivatedAt" TIMESTAMP(3);
ALTER TABLE "UserSubscription" ADD COLUMN "pricingTermsVersion" VARCHAR(16);
ALTER TABLE "UserSubscription" ADD COLUMN "freePlanEligible" BOOLEAN;

-- Livro-razão da cota mensal de pedidos (competência = mês civil de São Paulo de Order.dateCreated).
CREATE TABLE "OrderQuotaEntry" (
    "marketplaceAccountId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "periodKey" VARCHAR(7) NOT NULL,
    "counted" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderQuotaEntry_pkey" PRIMARY KEY ("marketplaceAccountId","externalId")
);

CREATE TABLE "OrderQuotaUsage" (
    "ownerId" TEXT NOT NULL,
    "periodKey" VARCHAR(7) NOT NULL,
    "countedOrders" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderQuotaUsage_pkey" PRIMARY KEY ("ownerId","periodKey")
);

CREATE TABLE "OrderQuotaBackfill" (
    "periodKey" VARCHAR(7) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "cursorOwnerId" TEXT,
    "ownersProcessed" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderQuotaBackfill_pkey" PRIMARY KEY ("periodKey")
);

CREATE INDEX "OrderQuotaEntry_ownerId_periodKey_idx" ON "OrderQuotaEntry"("ownerId", "periodKey");

ALTER TABLE "OrderQuotaEntry" ADD CONSTRAINT "OrderQuotaEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderQuotaUsage" ADD CONSTRAINT "OrderQuotaUsage_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
