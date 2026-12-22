-- Expand: coluna anulável, sem DEFAULT nem UPDATE retroativo. Os owners já conectados são preenchidos pela manutenção da cota.
ALTER TABLE "UserSubscription" ADD COLUMN "firstMarketplaceConnectedAt" TIMESTAMP(3);
