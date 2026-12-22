ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SALE_CONFIRMED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SALES_DIGEST_MORNING';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SALES_DIGEST_EVENING';

CREATE TYPE "NotificationTone" AS ENUM ('SERIOUS', 'CASUAL');
CREATE TYPE "SalesDigestSlot" AS ENUM ('MORNING', 'EVENING');
CREATE TYPE "NotificationDeliveryChannel" AS ENUM ('EMAIL', 'WEB_PUSH');
CREATE TYPE "SalesDigestDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'SKIPPED', 'FAILED');
CREATE TYPE "InAppAnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED');
CREATE TYPE "InAppAnnouncementAudience" AS ENUM ('ALL', 'SELECTED');

ALTER TABLE "UserPreferences"
  ALTER COLUMN "salesDigestMorningEnabled" SET DEFAULT true,
  ALTER COLUMN "salesDigestEveningEnabled" SET DEFAULT true,
  ADD COLUMN "salesDigestMorningEmailEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "salesDigestMorningPushEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "salesDigestEveningEmailEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "salesDigestEveningPushEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "salePushNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notificationTone" "NotificationTone" NOT NULL DEFAULT 'SERIOUS';

-- Expand seguro para a tabela potencialmente volumosa: writers novos preenchem
-- o campo, enquanto null continua significando o comportamento legado visível.
ALTER TABLE "Notification"
  ADD COLUMN "inAppVisible" BOOLEAN,
  ADD COLUMN "expiresAt" TIMESTAMP(3);

CREATE TABLE "SalesDigestReport" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "slot" "SalesDigestSlot" NOT NULL,
  "runKey" VARCHAR(80) NOT NULL,
  "scheduledDayKey" VARCHAR(10) NOT NULL,
  "reportDayKey" VARCHAR(10) NOT NULL,
  "timezone" VARCHAR(64) NOT NULL,
  "tone" "NotificationTone" NOT NULL,
  "payloadVersion" INTEGER NOT NULL DEFAULT 1,
  "payload" JSONB NOT NULL,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalesDigestReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesDigestDelivery" (
  "id" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "channel" "NotificationDeliveryChannel" NOT NULL,
  "status" "SalesDigestDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3),
  "lastErrorCode" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalesDigestDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InAppAnnouncement" (
  "id" TEXT NOT NULL,
  "createdByAdminId" TEXT,
  "status" "InAppAnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
  "audience" "InAppAnnouncementAudience" NOT NULL DEFAULT 'ALL',
  "eyebrow" VARCHAR(80),
  "title" VARCHAR(120) NOT NULL,
  "bodyHtml" TEXT NOT NULL,
  "imageUrl" TEXT,
  "primaryButtonLabel" VARCHAR(48),
  "primaryButtonUrl" TEXT,
  "secondaryButtonLabel" VARCHAR(48),
  "secondaryButtonUrl" TEXT,
  "publishedAt" TIMESTAMP(3),
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InAppAnnouncement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InAppAnnouncementRecipient" (
  "id" TEXT NOT NULL,
  "announcementId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InAppAnnouncementRecipient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InAppAnnouncementReceipt" (
  "id" TEXT NOT NULL,
  "announcementId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "firstDisplayedAt" TIMESTAMP(3),
  "dismissedAt" TIMESTAMP(3),
  "primaryButtonClickedAt" TIMESTAMP(3),
  "secondaryButtonClickedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InAppAnnouncementReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SalesDigestReport_userId_runKey_key"
  ON "SalesDigestReport"("userId", "runKey");
CREATE INDEX "SalesDigestReport_userId_generatedAt_idx"
  ON "SalesDigestReport"("userId", "generatedAt");
CREATE INDEX "SalesDigestReport_expiresAt_idx"
  ON "SalesDigestReport"("expiresAt");
CREATE UNIQUE INDEX "SalesDigestDelivery_reportId_channel_key"
  ON "SalesDigestDelivery"("reportId", "channel");
CREATE INDEX "SalesDigestDelivery_status_updatedAt_idx"
  ON "SalesDigestDelivery"("status", "updatedAt");
CREATE INDEX "InAppAnnouncement_status_startsAt_endsAt_idx"
  ON "InAppAnnouncement"("status", "startsAt", "endsAt");
CREATE INDEX "InAppAnnouncement_publishedAt_idx"
  ON "InAppAnnouncement"("publishedAt");
CREATE UNIQUE INDEX "InAppAnnouncementRecipient_announcementId_userId_key"
  ON "InAppAnnouncementRecipient"("announcementId", "userId");
CREATE INDEX "InAppAnnouncementRecipient_userId_announcementId_idx"
  ON "InAppAnnouncementRecipient"("userId", "announcementId");
CREATE UNIQUE INDEX "InAppAnnouncementReceipt_announcementId_userId_key"
  ON "InAppAnnouncementReceipt"("announcementId", "userId");
CREATE INDEX "InAppAnnouncementReceipt_userId_firstDisplayedAt_idx"
  ON "InAppAnnouncementReceipt"("userId", "firstDisplayedAt");

ALTER TABLE "SalesDigestReport"
  ADD CONSTRAINT "SalesDigestReport_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesDigestDelivery"
  ADD CONSTRAINT "SalesDigestDelivery_reportId_fkey"
  FOREIGN KEY ("reportId") REFERENCES "SalesDigestReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InAppAnnouncement"
  ADD CONSTRAINT "InAppAnnouncement_createdByAdminId_fkey"
  FOREIGN KEY ("createdByAdminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InAppAnnouncementRecipient"
  ADD CONSTRAINT "InAppAnnouncementRecipient_announcementId_fkey"
  FOREIGN KEY ("announcementId") REFERENCES "InAppAnnouncement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InAppAnnouncementRecipient"
  ADD CONSTRAINT "InAppAnnouncementRecipient_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InAppAnnouncementReceipt"
  ADD CONSTRAINT "InAppAnnouncementReceipt_announcementId_fkey"
  FOREIGN KEY ("announcementId") REFERENCES "InAppAnnouncement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InAppAnnouncementReceipt"
  ADD CONSTRAINT "InAppAnnouncementReceipt_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
