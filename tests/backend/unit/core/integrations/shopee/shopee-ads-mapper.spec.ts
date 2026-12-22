import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arrayValue,
  booleanValue,
  mapShopeeAdsCampaignDailyPerformance,
  mapShopeeAdsCampaignHourlyPerformance,
  mapShopeeAdsCampaignSetting,
  mapShopeeAdsCampaignType,
  mapShopeeAdsDailyPerformance,
  mapShopeeAdsGmsCampaignPerformance,
  mapShopeeAdsGmsItemPerformance,
  mapShopeeAdsHourlyPerformance,
  mapShopeeAdsPerformance,
  normalizeDayKey,
  normalizeShopeeAdsCampaignStatus,
  numberValue,
  recordList,
  recordValue,
  requiredId,
  stringValue,
} from "@orbmetrics/core/integrations/shopee/shopee-ads-mapper";

describe("Shopee Ads mapper", () => {
  it("separa cost per conversion do CPC canônico e preserva métricas ausentes", () => {
    const mapped = mapShopeeAdsPerformance({
      expense: 18,
      impression: 120,
      clicks: 6,
      cpc: 9,
      direct_gmv: 30,
      broad_gmv: 48,
    });

    assert.equal(mapped.spend, 18);
    assert.equal(mapped.impressions, 120);
    assert.equal(mapped.clicks, 6);
    assert.equal(mapped.costPerConversion, 9);
    assert.equal("cpc" in mapped, false);
    assert.equal(mapped.directOrders, null);
    assert.equal(mapped.broadOrders, null);
    assert.equal(mapped.attribution, "DIRECT_BROAD_INCLUSIVE");
    assert.equal(mapped.availability.costPerConversion, true);
    assert.equal(mapped.availability.directOrders, false);
  });

  it("usa zero só para métricas-base ausentes em uma row existente", () => {
    assert.deepEqual(mapShopeeAdsPerformance({}), {
      spend: 0,
      impressions: 0,
      clicks: 0,
      ctr: null,
      costPerConversion: null,
      directGmv: null,
      broadGmv: null,
      directOrders: null,
      broadOrders: null,
      directItemsSold: null,
      broadItemsSold: null,
      availability: {
        spend: false,
        impressions: false,
        clicks: false,
        ctr: false,
        directGmv: false,
        broadGmv: false,
        directOrders: false,
        broadOrders: false,
        directItemsSold: false,
        broadItemsSold: false,
        costPerConversion: false,
      },
      attribution: "DIRECT_BROAD_INCLUSIVE",
    });
  });

  it("mapeia tipos e settings de campanha sem confundir GMV Max", () => {
    assert.equal(mapShopeeAdsCampaignType("manual"), "PRODUCT_MANUAL");
    assert.equal(mapShopeeAdsCampaignType("auto"), "PRODUCT_AUTO");
    assert.equal(
      mapShopeeAdsCampaignType("auto", { campaign_type: "item_gmv_max" }),
      "ITEM_GMV_MAX",
    );
    assert.equal(mapShopeeAdsCampaignType("other"), "UNKNOWN");

    assert.deepEqual(
      mapShopeeAdsCampaignSetting(
        {
          campaign_id: 10,
          common_info: {
            ad_type: "manual",
            ad_name: "Busca",
            campaign_status: "ongoing",
            bidding_method: "manual",
            campaign_budget: 25,
            item_id_list: [1, 2],
          },
          auto_bidding_info: { roas_target: 4.5 },
        },
        "settings",
      ),
      {
        campaignId: "10",
        campaignType: "PRODUCT_MANUAL",
        name: "Busca",
        status: "active",
        strategy: "manual",
        budget: 25,
        roasTarget: 4.5,
        itemIds: ["1", "2"],
      },
    );
  });

  it("normaliza status e reúne os produtos de campanhas individuais e em grupo", () => {
    assert.deepEqual(
      ["ongoing", "learning", "scheduled", "paused", "ended", "deleted", "closed", "unavailable"]
        .map(normalizeShopeeAdsCampaignStatus),
      ["active", "active", "paused", "paused", "archived", "archived", "archived", "archived"],
    );
    assert.equal(normalizeShopeeAdsCampaignStatus(" ACTIVE "), "active");

    const group = mapShopeeAdsCampaignSetting(
      {
        campaign_id: 13,
        common_info: {
          ad_type: "auto",
          ad_name: "Campanha em grupo",
          campaign_status: "ongoing",
          item_id_list: [101, 102],
        },
        item_id_list: [100, 101],
        auto_product_ads_info: [
          { item_id: 102, product_name: "Produto 2" },
          { item_id: 103, product_name: "Produto 3" },
          { product_name: "Sem ID" },
        ],
      },
      "settings",
    );

    assert.equal(group.status, "active");
    assert.deepEqual(group.itemIds, ["101", "102", "100", "103"]);
  });

  it("cobre aliases, formatos aninhados e validações obrigatórias", () => {
    const full = mapShopeeAdsPerformance({
      expense: "2.5",
      impression: "10",
      clicks: "2",
      ctr: "0.2",
      cost_per_conversion: "1.25",
      direct_gmv: "3",
      broad_gmv: "5",
      direct_order: "1",
      broad_order: "2",
      direct_order_amount: "4",
      broad_order_amount: "6",
    });
    assert.equal(full.directItemsSold, 4);
    assert.equal(full.broadItemsSold, 6);
    assert.equal(full.availability.directItemsSold, true);
    assert.equal(full.availability.broadItemsSold, true);

    assert.equal(
      mapShopeeAdsCampaignType("shop_gmv_max"),
      "SHOP_GMV_MAX",
    );
    assert.equal(
      mapShopeeAdsCampaignType(null, { product_selection: "shop_gmv" }),
      "SHOP_GMV_MAX",
    );
    assert.equal(
      mapShopeeAdsCampaignType(null, { campaign_type: "gmv_max" }),
      "ITEM_GMV_MAX",
    );

    assert.deepEqual(
      mapShopeeAdsCampaignSetting(
        {
          campaign_id: "12",
          ad_type: "auto",
          ad_name: "Automática",
          campaign_status: { status: "paused" },
          bidding_method: "auto",
          campaign_budget: "20",
          roas_target: "3",
          item_id_list: ["1", null, 2],
        },
        "settings",
      ),
      {
        campaignId: "12",
        campaignType: "PRODUCT_AUTO",
        name: "Automática",
        status: "paused",
        strategy: "auto",
        budget: 20,
        roasTarget: 3,
        itemIds: ["1", "2"],
      },
    );
    assert.throws(
      () => mapShopeeAdsCampaignSetting({ campaign_id: 1 }, "settings"),
      /MISSING_AD_NAME/,
    );
    assert.throws(() => requiredId(null, "endpoint", "item_id"), /MISSING_ITEM_ID/);
  });

  it("mapeia granularidades diária, horária, campanha e GMV Max", () => {
    const daily = mapShopeeAdsDailyPerformance(
      { date: "24-08-2026", expense: 1 },
      "daily",
    );
    assert.equal(daily.dayKey, "2026-08-24");
    assert.equal(
      mapShopeeAdsHourlyPerformance(
        { date: "2026-08-24", hour: "8", clicks: 1 },
        "hourly",
      ).hour,
      8,
    );
    assert.throws(
      () => mapShopeeAdsHourlyPerformance({ date: "2026-08-24" }, "hourly"),
      /MISSING_HOUR/,
    );
    for (const hour of [-1, 1.5, 24]) {
      assert.throws(
        () =>
          mapShopeeAdsHourlyPerformance(
            { date: "2026-08-24", hour },
            "hourly",
          ),
        /MISSING_HOUR/,
      );
    }
    assert.throws(
      () => mapShopeeAdsDailyPerformance({ date: "24\/08\/2026" }, "daily"),
      /MISSING_DATE/,
    );

    const campaign = { campaign_id: 9, ad_type: "manual", status: "active", name: "C" };
    assert.equal(
      mapShopeeAdsCampaignDailyPerformance(
        campaign,
        { date: "2026-08-24" },
        "campaign-daily",
      ).campaignType,
      "PRODUCT_MANUAL",
    );
    assert.equal(
      mapShopeeAdsCampaignDailyPerformance(
        { ...campaign, campaign_status: "closed" },
        { date: "2026-08-24" },
        "campaign-daily",
      ).status,
      "archived",
    );
    assert.equal(
      mapShopeeAdsCampaignHourlyPerformance(
        campaign,
        { date: "2026-08-24", hour: 4 },
        "campaign-hourly",
      ).hour,
      4,
    );
    assert.equal(
      mapShopeeAdsGmsCampaignPerformance(
        { campaign_id: 10, report: { broad_gmv: 10 } },
        "gms",
        null,
      ).broadGmv,
      10,
    );
    assert.equal(
      mapShopeeAdsGmsItemPerformance(
        "10",
        { item_id: 11, report: { direct_gmv: 4 } },
        "2026-08-24",
        "gms-item",
      ).itemId,
      "11",
    );
  });

  it("normaliza primitivos e listas defensivamente", () => {
    assert.equal(recordValue([]), null);
    assert.deepEqual(recordList(null), []);
    assert.deepEqual(recordList({ rows: [{ id: 1 }, null] }, ["rows"]), [
      { id: 1 },
    ]);
    assert.deepEqual(recordList({ id: 1 }, ["rows"]), [{ id: 1 }]);
    assert.deepEqual(arrayValue("invalid"), []);
    assert.equal(stringValue(Number.NaN), null);
    assert.equal(stringValue(4), "4");
    assert.equal(numberValue("  "), null);
    assert.equal(numberValue("invalid"), null);
    assert.equal(numberValue(Number.POSITIVE_INFINITY), null);
    assert.equal(booleanValue("true"), null);
    assert.equal(booleanValue(false), false);
    assert.equal(normalizeDayKey(null), null);
    assert.equal(normalizeDayKey("invalid"), null);
    assert.equal(normalizeDayKey("2026-08-24"), "2026-08-24");
    assert.equal(normalizeDayKey("2026-02-30"), null);
    assert.equal(normalizeDayKey("30-02-2026"), null);
  });
});
