import {
  BILLING_FEATURES,
  billingPlanIncludesFeature,
  type BillingAccessPlan,
} from "@orbmetrics/core/billing/billing-features";
import type {
  AdsOverviewResponse,
  AdsOverviewResult,
} from "@orbmetrics/core/ads-analytics/interfaces/i-ads.service";

export function projectAdsOverviewForPlan(
  result: AdsOverviewResponse,
  accessPlan: BillingAccessPlan,
): AdsOverviewResult {
  if (billingPlanIncludesFeature(accessPlan, BILLING_FEATURES.ADS_ADVANCED)) {
    return { ...result, accessLevel: "FULL" };
  }

  return {
    accessLevel: "BASIC",
    meta: result.meta,
    marketplace: result.marketplace,
    marketplaceAccountId: result.marketplaceAccountId,
    metricAvailability: result.metricAvailability,
    attributionModels: result.attributionModels,
    kpis: {
      adSpend: result.kpis.adSpend,
      totalAmount: result.kpis.totalAmount,
    },
    chartData: result.chartData.map(({ date, adSpend, totalAmount }) => ({
      date,
      adSpend,
      totalAmount,
    })),
  };
}
