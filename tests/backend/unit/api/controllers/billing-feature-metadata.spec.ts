import * as assert from "node:assert/strict";
import "reflect-metadata";
import { describe, it } from "node:test";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { AdsController } from "@orbmetrics/api/ads/ads.controller";
import { DashboardController } from "@orbmetrics/api/dashboard/dashboard.controller";
import { FinancialController } from "@orbmetrics/api/financial/financial.controller";
import { ItemsController } from "@orbmetrics/api/items/items.controller";
import { OrdersController } from "@orbmetrics/api/orders/orders.controller";
import { PositioningController } from "@orbmetrics/api/positioning/positioning.controller";
import { PromotionsController } from "@orbmetrics/api/promotions/promotions.controller";
import { ShippingCostMonitoringController } from "@orbmetrics/api/shipping-cost-monitoring/shipping-cost-monitoring.controller";
import { BILLING_FEATURE_KEY } from "@orbmetrics/api/common/billing-feature.decorator";

function classFeature(controller: Function): unknown {
  return Reflect.getMetadata(BILLING_FEATURE_KEY, controller);
}

function methodFeature(controller: Function, method: string): unknown {
  return Reflect.getMetadata(
    BILLING_FEATURE_KEY,
    (controller as { prototype: Record<string, unknown> }).prototype[method],
  );
}

describe("metadata de capacidade nos endpoints", () => {
  it("protege recursos operacionais por sua capacidade mínima", () => {
    assert.equal(classFeature(ItemsController), BILLING_FEATURES.CORE_ANALYTICS);
    assert.equal(classFeature(OrdersController), BILLING_FEATURES.CORE_ANALYTICS);
    assert.equal(classFeature(FinancialController), BILLING_FEATURES.CORE_ANALYTICS);
    assert.equal(
      classFeature(PromotionsController),
      BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
    );
    assert.equal(
      classFeature(ShippingCostMonitoringController),
      BILLING_FEATURES.FREIGHT_MANAGEMENT,
    );
    assert.equal(
      classFeature(PositioningController),
      BILLING_FEATURES.MARKET_INTELLIGENCE,
    );
  });

  it("separa Ads básico do contrato completo", () => {
    assert.equal(
      methodFeature(AdsController, "overview"),
      BILLING_FEATURES.ADS_BASIC,
    );
    assert.equal(
      methodFeature(AdsController, "liveCost"),
      BILLING_FEATURES.ADS_BASIC,
    );
    for (const method of [
      "goals",
      "updateAccountGoal",
      "deleteAccountGoal",
      "updateCampaignGoal",
      "deleteCampaignGoal",
      "campaigns",
      "campaignDetail",
      "items",
    ]) {
      assert.equal(
        methodFeature(AdsController, method),
        BILLING_FEATURES.ADS_ADVANCED,
        method,
      );
    }
  });

  it("eleva somente o alerta de frete no controller de dashboard", () => {
    assert.equal(
      classFeature(DashboardController),
      BILLING_FEATURES.CORE_ANALYTICS,
    );
    assert.equal(
      methodFeature(DashboardController, "shippingCostAlert"),
      BILLING_FEATURES.FREIGHT_MANAGEMENT,
    );
  });
});
