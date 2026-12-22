CREATE TYPE "SaleNotificationValue" AS ENUM ('GROSS_AMOUNT', 'CONTRIBUTION_MARGIN');

ALTER TABLE "UserPreferences"
ADD COLUMN "saleNotificationValue" "SaleNotificationValue" NOT NULL DEFAULT 'GROSS_AMOUNT';
