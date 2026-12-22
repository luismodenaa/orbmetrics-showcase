-- CreateTable
CREATE TABLE "MetaAttribution" (
    "userId" TEXT NOT NULL,
    "consentPreferenceId" TEXT NOT NULL,
    "fbp" VARCHAR(512),
    "fbc" VARCHAR(512),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaAttribution_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "MetaConversionIdentity" (
    "id" VARCHAR(255) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "MetaConversionIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaConversionEvent" (
    "id" VARCHAR(255) NOT NULL,
    "userId" TEXT NOT NULL,
    "consentPreferenceId" TEXT NOT NULL,
    "eventName" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "recoverOrderId" VARCHAR(128),
    "status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockOwner" VARCHAR(36),
    "errorCode" VARCHAR(64),
    "browserDeliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaConversionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MetaAttribution_consentPreferenceId_idx" ON "MetaAttribution"("consentPreferenceId");

-- CreateIndex
CREATE INDEX "MetaConversionIdentity_userId_idx" ON "MetaConversionIdentity"("userId");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_status_nextAttemptAt_idx" ON "MetaConversionEvent"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_userId_browserDeliveredAt_occurredAt_idx" ON "MetaConversionEvent"("userId", "browserDeliveredAt", "occurredAt");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_consentPreferenceId_idx" ON "MetaConversionEvent"("consentPreferenceId");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_createdAt_idx" ON "MetaConversionEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "MetaAttribution" ADD CONSTRAINT "MetaAttribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaAttribution" ADD CONSTRAINT "MetaAttribution_consentPreferenceId_fkey" FOREIGN KEY ("consentPreferenceId") REFERENCES "CookieConsentPreference"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConversionIdentity" ADD CONSTRAINT "MetaConversionIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConversionEvent" ADD CONSTRAINT "MetaConversionEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConversionEvent" ADD CONSTRAINT "MetaConversionEvent_consentPreferenceId_fkey" FOREIGN KEY ("consentPreferenceId") REFERENCES "CookieConsentPreference"("id") ON DELETE CASCADE ON UPDATE CASCADE;
