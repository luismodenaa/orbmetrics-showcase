ALTER TABLE "UserPreferences"
ADD COLUMN "promotionInviteNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Notification"
ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "Notification_userId_type_dedupeKey_key"
ON "Notification"("userId", "type", "dedupeKey");
