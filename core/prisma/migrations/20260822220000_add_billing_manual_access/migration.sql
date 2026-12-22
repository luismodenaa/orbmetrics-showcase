CREATE TABLE "BillingManualAccess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plan" "BillingPlan" NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "reason" VARCHAR(500) NOT NULL,
    "grantedByAdminId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByAdminId" TEXT,
    "revokeReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingManualAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BillingManualAccess_userId_key"
ON "BillingManualAccess"("userId");

CREATE INDEX "BillingManualAccess_revokedAt_endsAt_idx"
ON "BillingManualAccess"("revokedAt", "endsAt");

CREATE INDEX "BillingManualAccess_grantedByAdminId_idx"
ON "BillingManualAccess"("grantedByAdminId");

CREATE INDEX "BillingManualAccess_revokedByAdminId_idx"
ON "BillingManualAccess"("revokedByAdminId");

ALTER TABLE "BillingManualAccess"
ADD CONSTRAINT "BillingManualAccess_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "UserSubscription"("userId")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BillingManualAccess"
ADD CONSTRAINT "BillingManualAccess_grantedByAdminId_fkey"
FOREIGN KEY ("grantedByAdminId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BillingManualAccess"
ADD CONSTRAINT "BillingManualAccess_revokedByAdminId_fkey"
FOREIGN KEY ("revokedByAdminId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
