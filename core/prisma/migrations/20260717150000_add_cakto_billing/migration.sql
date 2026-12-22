-- CreateEnum
CREATE TYPE "BillingPlan" AS ENUM ('START', 'PRO', 'SCALE');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED', 'REFUNDED');

-- CreateTable
CREATE TABLE "AffiliateCode" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "affiliateEmail" VARCHAR(255) NOT NULL,
    "caktoAffiliateCode" VARCHAR(128) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AffiliateCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plan" "BillingPlan" NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "trialStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trialEndsAt" TIMESTAMP(3) NOT NULL,
    "accessEndsAt" TIMESTAMP(3),
    "affiliateCodeId" TEXT,
    "couponCode" VARCHAR(128),
    "checkoutReference" VARCHAR(128),
    "caktoSubscriptionId" VARCHAR(128),
    "caktoCustomerEmail" VARCHAR(255),
    "caktoLastOrderId" VARCHAR(128),
    "paymentMethod" VARCHAR(64),
    "lastPaymentAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaktoWebhookEvent" (
    "id" TEXT NOT NULL,
    "externalEventKey" VARCHAR(255) NOT NULL,
    "eventType" VARCHAR(64) NOT NULL,
    "orderId" VARCHAR(128),
    "subscriptionId" VARCHAR(128),
    "payload" JSONB NOT NULL,
    "processingStatus" VARCHAR(32) NOT NULL DEFAULT 'received',
    "processingError" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaktoWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AffiliateCode_code_key" ON "AffiliateCode"("code");
CREATE INDEX "AffiliateCode_affiliateEmail_idx" ON "AffiliateCode"("affiliateEmail");
CREATE INDEX "AffiliateCode_active_idx" ON "AffiliateCode"("active");

CREATE UNIQUE INDEX "UserSubscription_userId_key" ON "UserSubscription"("userId");
CREATE UNIQUE INDEX "UserSubscription_checkoutReference_key" ON "UserSubscription"("checkoutReference");
CREATE UNIQUE INDEX "UserSubscription_caktoSubscriptionId_key" ON "UserSubscription"("caktoSubscriptionId");
CREATE INDEX "UserSubscription_status_trialEndsAt_idx" ON "UserSubscription"("status", "trialEndsAt");
CREATE INDEX "UserSubscription_status_accessEndsAt_idx" ON "UserSubscription"("status", "accessEndsAt");
CREATE INDEX "UserSubscription_affiliateCodeId_idx" ON "UserSubscription"("affiliateCodeId");
CREATE INDEX "UserSubscription_caktoCustomerEmail_idx" ON "UserSubscription"("caktoCustomerEmail");

CREATE UNIQUE INDEX "CaktoWebhookEvent_externalEventKey_key" ON "CaktoWebhookEvent"("externalEventKey");
CREATE INDEX "CaktoWebhookEvent_eventType_createdAt_idx" ON "CaktoWebhookEvent"("eventType", "createdAt");
CREATE INDEX "CaktoWebhookEvent_processingStatus_createdAt_idx" ON "CaktoWebhookEvent"("processingStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "UserSubscription" ADD CONSTRAINT "UserSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserSubscription" ADD CONSTRAINT "UserSubscription_affiliateCodeId_fkey" FOREIGN KEY ("affiliateCodeId") REFERENCES "AffiliateCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing owners receive the same 15-day trial that new registrations receive.
INSERT INTO "UserSubscription" (
    "id", "userId", "plan", "status", "trialStartedAt", "trialEndsAt", "createdAt", "updatedAt"
)
SELECT
    'billing_' || md5(random()::text || clock_timestamp()::text || users."id"),
    users."id",
    'PRO'::"BillingPlan",
    'TRIALING'::"SubscriptionStatus",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '15 days',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User" users
WHERE users."role" = 'USER'::"SystemRole"
AND NOT EXISTS (
    SELECT 1 FROM "Member" members WHERE members."userId" = users."id"
)
AND NOT EXISTS (
    SELECT 1 FROM "UserSubscription" subscription WHERE subscription."userId" = users."id"
);
