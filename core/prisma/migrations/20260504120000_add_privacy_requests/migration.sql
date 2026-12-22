CREATE TYPE "PrivacyRequestType" AS ENUM ('ACCOUNT_DELETION', 'DATA_EXPORT');

CREATE TYPE "PrivacyRequestStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "type" "PrivacyRequestType" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'PROCESSING',
    "receiptCode" TEXT NOT NULL,
    "userIdHash" TEXT,
    "emailHash" TEXT,
    "requestIpHash" TEXT,
    "userAgentHash" TEXT,
    "confirmationHash" TEXT,
    "metadata" JSONB,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "retentionUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrivacyRequest_receiptCode_key" ON "PrivacyRequest"("receiptCode");
CREATE INDEX "PrivacyRequest_status_requestedAt_idx" ON "PrivacyRequest"("status", "requestedAt");
CREATE INDEX "PrivacyRequest_type_requestedAt_idx" ON "PrivacyRequest"("type", "requestedAt");
CREATE INDEX "PrivacyRequest_retentionUntil_idx" ON "PrivacyRequest"("retentionUntil");
CREATE INDEX "PrivacyRequest_userIdHash_idx" ON "PrivacyRequest"("userIdHash");
CREATE INDEX "PrivacyRequest_emailHash_idx" ON "PrivacyRequest"("emailHash");
