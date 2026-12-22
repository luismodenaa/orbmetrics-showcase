CREATE TYPE "CookieConsentAction" AS ENUM ('ACCEPT_ALL', 'REJECT_NON_ESSENTIAL', 'SAVE_CUSTOM', 'REVOKE');

CREATE TABLE "CookieConsentPreference" (
    "id" TEXT NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "userId" TEXT,
    "necessary" BOOLEAN NOT NULL DEFAULT true,
    "analytics" BOOLEAN NOT NULL DEFAULT false,
    "marketing" BOOLEAN NOT NULL DEFAULT false,
    "preferences" BOOLEAN NOT NULL DEFAULT false,
    "policyVersion" TEXT NOT NULL,
    "bannerVersion" TEXT NOT NULL,
    "lastAction" "CookieConsentAction" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CookieConsentPreference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CookieConsentEvent" (
    "id" TEXT NOT NULL,
    "preferenceId" TEXT,
    "subjectHash" TEXT NOT NULL,
    "userId" TEXT,
    "action" "CookieConsentAction" NOT NULL,
    "necessary" BOOLEAN NOT NULL DEFAULT true,
    "analytics" BOOLEAN NOT NULL DEFAULT false,
    "marketing" BOOLEAN NOT NULL DEFAULT false,
    "preferences" BOOLEAN NOT NULL DEFAULT false,
    "policyVersion" TEXT NOT NULL,
    "bannerVersion" TEXT NOT NULL,
    "requestIpHash" TEXT,
    "userAgentHash" TEXT,
    "pagePath" TEXT,
    "retentionUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CookieConsentEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CookieConsentPreference_subjectHash_key" ON "CookieConsentPreference"("subjectHash");
CREATE INDEX "CookieConsentPreference_userId_idx" ON "CookieConsentPreference"("userId");
CREATE INDEX "CookieConsentPreference_expiresAt_idx" ON "CookieConsentPreference"("expiresAt");

CREATE INDEX "CookieConsentEvent_subjectHash_createdAt_idx" ON "CookieConsentEvent"("subjectHash", "createdAt");
CREATE INDEX "CookieConsentEvent_userId_createdAt_idx" ON "CookieConsentEvent"("userId", "createdAt");
CREATE INDEX "CookieConsentEvent_action_createdAt_idx" ON "CookieConsentEvent"("action", "createdAt");
CREATE INDEX "CookieConsentEvent_retentionUntil_idx" ON "CookieConsentEvent"("retentionUntil");

ALTER TABLE "CookieConsentPreference"
ADD CONSTRAINT "CookieConsentPreference_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CookieConsentEvent"
ADD CONSTRAINT "CookieConsentEvent_preferenceId_fkey"
FOREIGN KEY ("preferenceId") REFERENCES "CookieConsentPreference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CookieConsentEvent"
ADD CONSTRAINT "CookieConsentEvent_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
