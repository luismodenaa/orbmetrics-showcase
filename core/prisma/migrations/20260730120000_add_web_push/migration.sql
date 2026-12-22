CREATE TYPE "PwaDisplayMode" AS ENUM ('BROWSER', 'STANDALONE', 'FULLSCREEN', 'MINIMAL_UI');
CREATE TYPE "PwaPlatform" AS ENUM ('IOS', 'ANDROID', 'DESKTOP', 'UNKNOWN');
CREATE TYPE "WebPushPermission" AS ENUM ('DEFAULT', 'GRANTED', 'DENIED', 'UNSUPPORTED');
CREATE TYPE "WebPushSubscriptionStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');
CREATE TYPE "WebPushDispatchStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'SKIPPED', 'FAILED');
CREATE TYPE "WebPushDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'GONE', 'FAILED');

ALTER TYPE "NotificationType" ADD VALUE 'ADMIN_ANNOUNCEMENT';

CREATE TABLE "PwaInstallation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "installationIdHash" VARCHAR(64) NOT NULL,
    "displayMode" "PwaDisplayMode" NOT NULL,
    "platform" "PwaPlatform" NOT NULL,
    "pushPermission" "WebPushPermission" NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PwaInstallation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WebPushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "endpointHash" VARCHAR(64) NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "vapidKeyId" VARCHAR(64) NOT NULL,
    "status" "WebPushSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "expirationTime" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebPushSubscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WebPushDispatch" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "status" "WebPushDispatchStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processingStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastErrorCode" VARCHAR(64),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebPushDispatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WebPushDelivery" (
    "id" TEXT NOT NULL,
    "dispatchId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "subscriptionEndpointHash" VARCHAR(64) NOT NULL,
    "status" "WebPushDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "providerStatusCode" INTEGER,
    "lastErrorCode" VARCHAR(64),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebPushDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PwaInstallation_installationIdHash_key" ON "PwaInstallation"("installationIdHash");
CREATE INDEX "PwaInstallation_userId_lastSeenAt_idx" ON "PwaInstallation"("userId", "lastSeenAt");
CREATE INDEX "PwaInstallation_displayMode_lastSeenAt_idx" ON "PwaInstallation"("displayMode", "lastSeenAt");

CREATE UNIQUE INDEX "WebPushSubscription_endpointHash_key" ON "WebPushSubscription"("endpointHash");
CREATE INDEX "WebPushSubscription_userId_status_idx" ON "WebPushSubscription"("userId", "status");
CREATE INDEX "WebPushSubscription_installationId_status_idx" ON "WebPushSubscription"("installationId", "status");

CREATE UNIQUE INDEX "WebPushDispatch_notificationId_key" ON "WebPushDispatch"("notificationId");
CREATE INDEX "WebPushDispatch_status_nextAttemptAt_idx" ON "WebPushDispatch"("status", "nextAttemptAt");
CREATE INDEX "WebPushDispatch_expiresAt_idx" ON "WebPushDispatch"("expiresAt");

CREATE UNIQUE INDEX "WebPushDelivery_dispatchId_subscriptionEndpointHash_key" ON "WebPushDelivery"("dispatchId", "subscriptionEndpointHash");
CREATE INDEX "WebPushDelivery_dispatchId_status_idx" ON "WebPushDelivery"("dispatchId", "status");
CREATE INDEX "WebPushDelivery_subscriptionId_idx" ON "WebPushDelivery"("subscriptionId");

ALTER TABLE "PwaInstallation"
ADD CONSTRAINT "PwaInstallation_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebPushSubscription"
ADD CONSTRAINT "WebPushSubscription_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebPushSubscription"
ADD CONSTRAINT "WebPushSubscription_installationId_fkey"
FOREIGN KEY ("installationId") REFERENCES "PwaInstallation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebPushDispatch"
ADD CONSTRAINT "WebPushDispatch_notificationId_fkey"
FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebPushDelivery"
ADD CONSTRAINT "WebPushDelivery_dispatchId_fkey"
FOREIGN KEY ("dispatchId") REFERENCES "WebPushDispatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebPushDelivery"
ADD CONSTRAINT "WebPushDelivery_subscriptionId_fkey"
FOREIGN KEY ("subscriptionId") REFERENCES "WebPushSubscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;
