CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'ANNUAL');

ALTER TABLE "UserSubscription"
ADD COLUMN "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY';
