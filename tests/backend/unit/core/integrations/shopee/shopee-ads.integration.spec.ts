import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShopeeAdsIntegration } from "@orbmetrics/core/integrations/shopee/shopee-ads.integration";

describe("ShopeeAdsIntegration", () => {
  it("delega OAuth e todas as leituras para os adapters especializados", async () => {
    const calls: string[] = [];
    const oauth = new Proxy(
      {},
      {
        get:
          (_target, property) =>
          (..._args: unknown[]) => {
            calls.push(String(property));
            if (property === "isConfigured") return true;
            if (property === "getAuthorizationUrl") return "url";
            if (
              property === "getValidToken" ||
              property === "refreshAccessToken"
            ) {
              return Promise.resolve("token");
            }
            return Promise.resolve({});
          },
      },
    );
    const api = new Proxy(
      {},
      {
        get:
          (_target, property) =>
          (..._args: unknown[]) => {
            calls.push(String(property));
            return Promise.resolve({});
          },
      },
    );
    const adapter = new ShopeeAdsIntegration(oauth as never, api as never);

    assert.equal(adapter.isConfigured(), true);
    assert.equal(adapter.getAuthorizationUrl("state"), "url");
    await adapter.exchangeCodeForTokens("code", {
      marketplaceAccountId: "account",
      shopId: "1",
    });
    await adapter.getValidToken("account");
    await adapter.refreshAccessToken("account");
    await adapter.getAccountDailyPerformance("account", {
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
    });
    await adapter.getAccountHourlyPerformance("account", {
      performanceDate: "2026-08-24",
    });
    await adapter.listCampaignIds("account", {});
    await adapter.getCampaignSettings("account", { campaignIds: ["1"] });
    await adapter.getCampaignDailyPerformance("account", {
      campaignIds: ["1"],
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
    });
    await adapter.getCampaignHourlyPerformance("account", {
      campaignIds: ["1"],
      performanceDate: "2026-08-24",
    });
    await adapter.getGmsCampaignPerformance("account", {
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
    });
    await adapter.getGmsItemPerformance("account", {
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
    });
    await adapter.listGmsDeletedItems("account");
    await adapter.getBalance("account");
    await adapter.getShopToggleInfo("account");
    await adapter.getAdsFacilShopRate("account");
    await adapter.checkGmsEligibility("account");
    await adapter.getRecommendedKeywords("account", { itemId: "1" });
    await adapter.getRecommendedItems("account");
    await adapter.getBudgetSuggestion("account", {
      biddingMethod: "manual",
      campaignPlacement: "search",
      productSelection: "manual",
      referenceId: "ref",
    });
    await adapter.getRecommendedRoiTarget("account", {
      itemId: "1",
      referenceId: "ref",
    });

    assert.equal(calls.length, 22);
    assert.equal(calls.includes("getGmsItemPerformance"), true);
  });
});
