import { HttpException } from "@nestjs/common";
import {
  BILLING_PLAN_LABELS,
  billingPlanIncludesFeature,
  getMinimumPlanForFeature,
  type BillingAccessPlan,
  type BillingFeature,
} from "@orbmetrics/core/billing/billing-features";

/**
 * `accessFeatures` é a lista efetiva do acesso (inclui direitos legados) e prevalece quando presente;
 * sem ela, vale o mapa de recursos do plano de acesso.
 */
export function assertBillingFeatureAccess(
  currentPlan: BillingAccessPlan,
  feature: BillingFeature,
  accessFeatures?: ReadonlyArray<BillingFeature>,
): void {
  const included = accessFeatures
    ? accessFeatures.includes(feature)
    : billingPlanIncludesFeature(currentPlan, feature);
  if (included) return;

  const requiredPlan = getMinimumPlanForFeature(feature);
  throw new HttpException(
    {
      statusCode: 403,
      error: "Forbidden",
      code: "PLAN_FEATURE_REQUIRED",
      message: `Este recurso exige o plano ${BILLING_PLAN_LABELS[requiredPlan]}.`,
      feature,
      currentPlan,
      requiredPlan,
    },
    403,
  );
}
