-- Billing coupons are entered and validated exclusively in the hosted Cakto checkout.
ALTER TABLE "UserSubscription" DROP COLUMN "couponCode";
