CREATE TYPE "CaktoOrphanPaymentStatus" AS ENUM (
  'AWAITING_RECONCILIATION',
  'PROCESSING',
  'REFUND_REQUESTED',
  'REFUNDED',
  'CHARGEBACK',
  'RESOLVED',
  'MANUAL_REVIEW'
);

CREATE TABLE "CaktoOrphanPayment" (
  "id" TEXT NOT NULL,
  "orderId" VARCHAR(128) NOT NULL,
  "webhookEventKey" VARCHAR(255) NOT NULL,
  "eventType" VARCHAR(64) NOT NULL,
  "caktoSubscriptionId" VARCHAR(128),
  "checkoutReference" VARCHAR(128),
  "customerName" VARCHAR(255),
  "customerEmail" VARCHAR(255),
  "offerId" VARCHAR(128),
  "amount" VARCHAR(32),
  "paymentMethod" VARCHAR(64),
  "paidAt" TIMESTAMP(3),
  "status" "CaktoOrphanPaymentStatus" NOT NULL DEFAULT 'AWAITING_RECONCILIATION',
  "providerOrderStatus" VARCHAR(64),
  "refundEligibleAt" TIMESTAMP(3) NOT NULL,
  "refundAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastRefundAttemptAt" TIMESTAMP(3),
  "recurrenceCanceledAt" TIMESTAMP(3),
  "refundRequestedAt" TIMESTAMP(3),
  "refundedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CaktoOrphanPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CaktoOrphanPayment_orderId_key"
  ON "CaktoOrphanPayment"("orderId");
CREATE INDEX "CaktoOrphanPayment_status_refundEligibleAt_idx"
  ON "CaktoOrphanPayment"("status", "refundEligibleAt");
CREATE INDEX "CaktoOrphanPayment_caktoSubscriptionId_idx"
  ON "CaktoOrphanPayment"("caktoSubscriptionId");
CREATE INDEX "CaktoOrphanPayment_customerEmail_idx"
  ON "CaktoOrphanPayment"("customerEmail");
CREATE INDEX "CaktoOrphanPayment_createdAt_idx"
  ON "CaktoOrphanPayment"("createdAt");
