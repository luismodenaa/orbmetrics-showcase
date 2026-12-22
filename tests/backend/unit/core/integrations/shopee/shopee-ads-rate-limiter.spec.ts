import * as assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { ShopeeAdsRateLimiter } from "@orbmetrics/core/integrations/shopee/shopee-ads-rate-limiter";
import {
  isMarketplaceAdsCoverage,
  marketplaceAdsCoverageAllows,
} from "@orbmetrics/core/integrations/base/marketplace-ads.interface";

const envKeys = [
  "SHOPEE_ADS_RATE_LIMIT_PARTNER_MS",
  "SHOPEE_ADS_RATE_LIMIT_SHOP_MS",
  "SHOPEE_ADS_RATE_LIMIT_ENDPOINT_MS",
  "SHOPEE_ADS_RATE_LIMIT_ENDPOINT_GET_TOTAL_BALANCE_MS",
] as const;
const previous = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]]),
);

describe("ShopeeAdsRateLimiter", () => {
  after(() => {
    for (const key of envKeys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("reserva famílias partner/shop/endpoint pela conta e respeita configuração", async () => {
    process.env.SHOPEE_ADS_RATE_LIMIT_PARTNER_MS = "11";
    process.env.SHOPEE_ADS_RATE_LIMIT_SHOP_MS = "invalid";
    process.env.SHOPEE_ADS_RATE_LIMIT_ENDPOINT_MS = "13";
    process.env.SHOPEE_ADS_RATE_LIMIT_ENDPOINT_GET_TOTAL_BALANCE_MS = "17";
    const reservations: Array<[string, number]> = [];
    const limiter = new ShopeeAdsRateLimiter({
      reserveRateLimitSlot: async (key: string, interval: number) => {
        reservations.push([key, interval]);
        return 0;
      },
    } as never);

    await limiter.throttle("account-1", "partner-1", "getTotalBalance");

    assert.deepEqual(reservations, [
      ["shopee_ads_rl:partner:partner-1", 11],
      ["shopee_ads_rl:shop:account-1", 2_000],
      ["shopee_ads_rl:endpoint:account-1:getTotalBalance", 17],
    ]);
  });

  it("aguarda uma única vez o maior slot sem causar starvation entre domínios", async () => {
    const reservations: string[] = [];
    const limiter = new ShopeeAdsRateLimiter({
      reserveRateLimitSlot: async (key: string) => {
        reservations.push(key);
        return key.includes(":shop:") ? 5 : 2;
      },
    } as never);

    const startedAt = Date.now();
    await limiter.throttle("account-1", "partner-1", "getTotalBalance");

    assert.equal(reservations.length, 3);
    assert.ok(Date.now() - startedAt >= 4);
  });

  it("usa fallback global e defaults conservadores para intervalos ausentes ou inválidos", async () => {
    delete process.env.SHOPEE_ADS_RATE_LIMIT_PARTNER_MS;
    process.env.SHOPEE_ADS_RATE_LIMIT_SHOP_MS = "-1";
    process.env.SHOPEE_ADS_RATE_LIMIT_ENDPOINT_MS = "23";
    delete process.env.SHOPEE_ADS_RATE_LIMIT_ENDPOINT_GET_TOTAL_BALANCE_MS;
    const reservations: Array<[string, number]> = [];
    const limiter = new ShopeeAdsRateLimiter({
      reserveRateLimitSlot: async (key: string, interval: number) => {
        reservations.push([key, interval]);
        return 0;
      },
    } as never);

    await limiter.throttle("account-1", "partner-1", "getTotalBalance");
    assert.deepEqual(reservations.map((entry) => entry[1]), [2_000, 2_000, 23]);
  });

  it("valida coverage persistida antes de autorizar capability parcial", () => {
    const complete = {
      accountDaily: true,
      accountHourly: false,
      campaigns: true,
      campaignHourly: false,
      gmsCampaign: false,
      gmsItem: false,
      auxiliary: true,
    };
    assert.equal(isMarketplaceAdsCoverage(complete), true);
    assert.equal(marketplaceAdsCoverageAllows("verified", null, "gmsItem"), true);
    assert.equal(
      marketplaceAdsCoverageAllows("partial", complete, "accountDaily"),
      true,
    );
    assert.equal(
      marketplaceAdsCoverageAllows("partial", complete, "gmsItem"),
      false,
    );
    assert.equal(marketplaceAdsCoverageAllows("denied", complete, "accountDaily"), false);
    for (const invalid of [null, [], "coverage", { accountDaily: true }]) {
      assert.equal(isMarketplaceAdsCoverage(invalid), false);
      assert.equal(
        marketplaceAdsCoverageAllows("partial", invalid, "accountDaily"),
        false,
      );
    }
  });
});
