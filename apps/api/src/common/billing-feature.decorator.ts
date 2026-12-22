import { SetMetadata } from "@nestjs/common";
import type { BillingFeature } from "@orbmetrics/core/billing/billing-features";

export const BILLING_FEATURE_KEY = "billingFeature";

export const RequiresBillingFeature = (feature: BillingFeature) =>
  SetMetadata(BILLING_FEATURE_KEY, feature);
