"use client";

import { useEffect } from "react";
import {
  normalizeBillingInterval,
  normalizeBillingPlan,
  persistAffiliateCode,
  persistSelectedBillingInterval,
  persistSelectedPlan,
} from "@/lib/billing-attribution";

export function AffiliateAttributionCapture() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const affiliate =
      params.get("ref") ?? params.get("affiliate") ?? params.get("aff");
    if (affiliate) persistAffiliateCode(affiliate);

    const plan = normalizeBillingPlan(params.get("plan"));
    if (plan) persistSelectedPlan(plan);

    const billingInterval = normalizeBillingInterval(
      params.get("billing") ?? params.get("interval"),
    );
    if (billingInterval) persistSelectedBillingInterval(billingInterval);
  }, []);

  return null;
}
