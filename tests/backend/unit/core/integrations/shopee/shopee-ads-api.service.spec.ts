import * as assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import axios from "axios";
import { ShopeeAdsApiService } from "@orbmetrics/core/integrations/shopee/shopee-ads-api.service";
import { ShopeeAdsRateLimitError } from "@orbmetrics/core/integrations/shopee/errors/shopee-ads-rate-limit.error";
import {
  getInvalidShopeeProductCampaignIds,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "@orbmetrics/core/integrations/shopee/errors/shopee-ads-api.error";

const previous = {
  id: process.env.SHOPEE_ADS_PARTNER_ID,
  key: process.env.SHOPEE_ADS_PARTNER_KEY,
  base: process.env.SHOPEE_API_BASE_URL,
};

function createService(
  permissionStatus = "verified",
  coverage: unknown = null,
  connectionOverride?: Record<string, unknown> | null,
) {
  const connection =
    connectionOverride === undefined
      ? {
          marketplaceAccountId: "account-1",
          externalShopId: "321",
          accessToken: "access",
          refreshToken: "refresh",
          tokenExpiresAt: new Date(Date.now() + 3_600_000),
          isActive: true,
          tokenStatus: "healthy",
          permissionStatus,
          coverage,
        }
      : connectionOverride;
  const throttles: unknown[] = [];
  const updates: unknown[] = [];
  return {
    service: new ShopeeAdsApiService(
      { getValidToken: async () => "access" } as never,
      { throttle: async (...args: unknown[]) => throttles.push(args) } as never,
      {
        findByMarketplaceAccountId: async () => connection,
        update: async (...args: unknown[]) => updates.push(args),
      } as never,
    ),
    throttles,
    updates,
  };
}

describe("ShopeeAdsApiService", () => {
  before(() => {
    process.env.SHOPEE_ADS_PARTNER_ID = "123";
    process.env.SHOPEE_ADS_PARTNER_KEY = "secret";
    process.env.SHOPEE_API_BASE_URL = "https://partner.test///";
  });

  after(() => {
    mock.restoreAll();
    for (const [key, envName] of [
      ["id", "SHOPEE_ADS_PARTNER_ID"],
      ["key", "SHOPEE_ADS_PARTNER_KEY"],
      ["base", "SHOPEE_API_BASE_URL"],
    ] as const) {
      const value = previous[key];
      if (value === undefined) delete process.env[envName];
      else process.env[envName] = value;
    }
  });

  it("assina, converte day keys, unwrap e normaliza performance nullable", async () => {
    const { service, throttles } = createService();
    const get = mock.method(axios, "get", async (url, config) => {
      const params = (config as { params: Record<string, unknown> }).params;
      assert.equal(
        url,
        "https://partner.test/api/v2/ads/get_all_cpc_ads_daily_performance",
      );
      assert.equal(params.start_date, "23-08-2026");
      assert.equal(params.end_date, "24-08-2026");
      assert.equal(params.shop_id, "321");
      assert.equal(String(params.sign).length, 64);
      return {
        data: {
          response: [
            {
              date: "23-08-2026",
              expense: 999,
              impression: 999,
              clicks: 999,
            },
            {
              date: "24-08-2026",
              expense: 12,
              impression: 100,
              clicks: 4,
              cpc: 6,
              broad_gmv: 48,
            },
          ],
        },
      } as never;
    });
    const rows = await service.getAccountDailyPerformance("account-1", {
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
    });
    assert.deepEqual(rows, [
      {
        dayKey: "2026-08-24",
        spend: 12,
        impressions: 100,
        clicks: 4,
        ctr: null,
        costPerConversion: 6,
        directGmv: null,
        broadGmv: 48,
        directOrders: null,
        broadOrders: null,
        directItemsSold: null,
        broadItemsSold: null,
        availability: {
          spend: true,
          impressions: true,
          clicks: true,
          ctr: false,
          directGmv: false,
          broadGmv: true,
          directOrders: false,
          broadOrders: false,
          directItemsSold: false,
          broadItemsSold: false,
          costPerConversion: true,
        },
        attribution: "DIRECT_BROAD_INCLUSIVE",
      },
    ]);
    assert.deepEqual(throttles[0], [
      "account-1",
      "123",
      "getAllCpcAdsDailyPerformance",
    ]);
    get.mock.restore();
  });

  it("mantém buckets horários incrementais e dimensões obrigatórias", async () => {
    const { service } = createService();
    const get = mock.method(
      axios,
      "get",
      async () =>
        ({
          data: {
            response: [
              {
                date: "24-08-2026",
                hour: 8,
                expense: 2,
                clicks: 1,
                impression: 10,
              },
              {
                date: "24-08-2026",
                hour: 9,
                expense: 3,
                clicks: 1,
                impression: 12,
              },
            ],
          },
        }) as never,
    );
    const rows = await service.getAccountHourlyPerformance("account-1", {
      performanceDate: "2026-08-24",
    });
    assert.deepEqual(
      rows.map(({ hour, spend }) => ({ hour, spend })),
      [
        { hour: 8, spend: 2 },
        { hour: 9, spend: 3 },
      ],
    );
    get.mock.restore();
  });

  it("mapeia paginação de campanhas e GMS item", async () => {
    const { service } = createService();
    const get = mock.method(
      axios,
      "get",
      async () =>
        ({
          data: {
            response: {
              campaign_list: [
                { campaign_id: 10, ad_type: "manual" },
                { campaign_id: 20, ad_type: "auto" },
              ],
              has_next_page: true,
              next_offset: 2,
            },
          },
        }) as never,
    );
    assert.deepEqual(await service.listCampaignIds("account-1", {}), {
      campaignIds: ["10", "20"],
      hasNextPage: true,
      nextOffset: 2,
    });
    get.mock.restore();

    const post = mock.method(
      axios,
      "post",
      async () =>
        ({
          data: {
            response: {
              campaign_id: 30,
              result_list: [
                {
                  item_id: 40,
                  report: { expense: 5, clicks: 1, impression: 9 },
                },
                { report: { expense: 99 } },
              ],
              total: 2,
              has_next_page: true,
              next_offset: 1,
            },
          },
        }) as never,
    );
    const page = await service.getGmsItemPerformance("account-1", {
      dateFrom: "2026-08-24",
      dateTo: "2026-08-24",
      offset: 0,
      limit: 1,
    });
    assert.equal(page.rows.length, 1);
    assert.equal(page.rows[0]?.itemId, "40");
    assert.equal(page.rows[0]?.dayKey, "2026-08-24");
    assert.equal(page.nextOffset, 1);
    post.mock.restore();
  });

  it("trata ausência de campanhas GMV Max como coleção vazia", async () => {
    const { service } = createService();
    const post = mock.method(
      axios,
      "post",
      async () =>
        ({
          data: {
            error: "ads_error_product_gms_campaign_not_found",
            message: "campaign not found",
          },
        }) as never,
    );

    assert.deepEqual(
      await service.getGmsCampaignPerformance("account-1", {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      [],
    );
    assert.deepEqual(
      await service.getGmsItemPerformance("account-1", {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      { rows: [], total: 0, hasNextPage: false, nextOffset: null },
    );
    assert.deepEqual(await service.listGmsDeletedItems("account-1"), {
      campaignId: null,
      itemIds: [],
      total: 0,
      hasNextPage: false,
      nextOffset: null,
    });
    post.mock.restore();
  });

  it("ignora classificações legadas de capability ao consultar o provider", async () => {
    const { service } = createService("partial", {
      accountDaily: false,
      accountHourly: true,
      campaigns: false,
      campaignHourly: false,
      gmsCampaign: false,
      gmsItem: false,
      auxiliary: false,
    });
    const get = mock.method(
      axios,
      "get",
      async () => ({ data: { response: [] } }) as never,
    );
    assert.deepEqual(
      await service.getAccountDailyPerformance("account-1", {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      [],
    );
    assert.equal(get.mock.callCount(), 1);
    get.mock.restore();
  });

  it("remove somente IDs de campanha explicitamente rejeitados pela Shopee", async () => {
    const { service, throttles } = createService();
    const requestedBatches: string[] = [];
    const get = mock.method(axios, "get", async (url, config) => {
      const params = (config as { params: Record<string, unknown> }).params;
      requestedBatches.push(String(params.campaign_id_list));
      if (String(url).includes("daily") && requestedBatches.length === 1) {
        return {
          data: {
            error: "error_param",
            message:
              "Wrong parameters. campaign_id_list: has invalid product ads campaign ids- 20;",
          },
        } as never;
      }
      if (String(url).includes("hourly")) {
        return {
          data: {
            error: "error_param",
            message:
              "Wrong parameters. campaign_id_list: has invalid product ads campaign ids- 20;",
          },
        } as never;
      }
      return { data: { response: { campaign_list: [] } } } as never;
    });

    assert.deepEqual(
      await service.getCampaignDailyPerformance("account-1", {
        campaignIds: ["10", "20"],
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      [],
    );
    assert.deepEqual(
      await service.getCampaignHourlyPerformance("account-1", {
        campaignIds: ["20"],
        performanceDate: "2026-08-24",
      }),
      [],
    );
    assert.deepEqual(requestedBatches, ["10,20", "10", "20"]);
    assert.equal(throttles.length, 3);
    assert.equal(
      getInvalidShopeeProductCampaignIds(new Error("other"), ["20"]),
      null,
    );
    assert.equal(
      getInvalidShopeeProductCampaignIds(
        new ShopeeAdsApiError(
          "error_param",
          "getProductCampaignDailyPerformance",
          false,
          "Wrong parameters",
        ),
        ["20"],
      ),
      null,
    );
    get.mock.restore();
  });

  it("converte 429 HTTP e envelope sem perder o erro tipado", async () => {
    const first = createService();
    const get = mock.method(axios, "get", async () => {
      throw Object.assign(new Error("limited"), {
        isAxiosError: true,
        response: { status: 429 },
      });
    });
    await assert.rejects(
      first.service.getBalance("account-1"),
      (error) => error instanceof ShopeeAdsRateLimitError,
    );
    get.mock.restore();

    const second = createService();
    const envelope = mock.method(
      axios,
      "get",
      async () =>
        ({
          data: { error: "error_rate_limit", message: "provider payload" },
        }) as never,
    );
    await assert.rejects(
      second.service.getBalance("account-1"),
      (error) => error instanceof ShopeeAdsRateLimitError,
    );
    envelope.mock.restore();
  });

  it("persiste somente o erro de autenticação sem reclassificar capabilities", async () => {
    const coverage = {
      accountDaily: true,
      accountHourly: true,
      campaigns: true,
      campaignHourly: true,
      gmsCampaign: true,
      gmsItem: true,
      auxiliary: true,
    };
    const { service, updates } = createService("verified", coverage);
    const get = mock.method(axios, "get", async () => {
      throw Object.assign(new Error("forbidden"), {
        isAxiosError: true,
        response: { status: 403 },
      });
    });

    await assert.rejects(
      service.getAccountDailyPerformance("account-1", {
        dateFrom: "2026-08-23",
        dateTo: "2026-08-24",
      }),
      (error) => error instanceof ShopeeAdsAuthenticationError,
    );

    const update = (updates[0] as [string, Record<string, unknown>])[1];
    assert.equal(update.lastErrorCode, "HTTP_403");
    assert.equal("permissionStatus" in update, false);
    assert.equal("coverage" in update, false);
    assert.equal("tokenStatus" in update, false);
    get.mock.restore();
  });

  it("mapeia toda a superfície auxiliar e de campanhas sem mutações", async () => {
    const { service } = createService();
    const get = mock.method(axios, "get", async (url) => {
      const parts = String(url).split("/");
      const endpoint = parts[parts.length - 1];
      const responses: Record<string, unknown> = {
        get_product_level_campaign_setting_info: {
          campaign_list: [
            {
              campaign_id: 10,
              common_info: {
                ad_type: "manual",
                ad_name: "Manual",
                campaign_status: { status: "ongoing" },
                bidding_method: "manual",
                campaign_budget: 50,
                item_id_list: [101],
              },
              auto_bidding_info: { roas_target: 4 },
            },
          ],
        },
        get_product_campaign_daily_performance: {
          campaign_list: [
            {
              campaign_id: 10,
              ad_type: "auto",
              metrics_list: [
                { date: "24-08-2026", expense: 1, clicks: 1, impression: 2 },
              ],
            },
          ],
        },
        get_product_campaign_hourly_performance: {
          campaign_list: [
            {
              campaign_id: 10,
              ad_type: "manual",
              metrics_list: [
                {
                  date: "24-08-2026",
                  hour: 3,
                  expense: 2,
                  clicks: 1,
                  impression: 2,
                },
              ],
            },
          ],
        },
        get_total_balance: { total_balance: 99, data_timestamp: 123 },
        get_shop_toggle_info: {
          auto_top_up: true,
          campaign_surge: false,
          data_timestamp: 124,
        },
        get_ads_facil_shop_rate: { rate: 0.03, update_at: 125 },
        check_create_gms_product_campaign_eligibility: {
          is_eligible: true,
          reason: "ok",
        },
        get_recommended_keyword_list: {
          item_id: 101,
          input_keyword: "tenis",
          suggested_keywords: [
            {
              keyword: "tenis corrida",
              quality_score: 8,
              search_volume: 20,
              suggested_bid: 1.5,
            },
            {},
          ],
        },
        get_recommended_item_list: {
          item_list: [
            {
              item_id: 101,
              item_status_list: ["normal"],
              sku_tag_list: ["best"],
              ongoing_ad_type_list: ["manual"],
            },
            {},
          ],
        },
        get_create_product_ad_budget_suggestion: {
          budget: { recommended_budget: 20, min_budget: 5, max_budget: 50 },
        },
        get_product_recommended_roi_target: {
          lower_bound: { value: 2, percentile: 25 },
          exact: { value: 3, percentile: 50 },
          upper_bound: { value: 4, percentile: 75 },
        },
      };
      return { data: { response: responses[endpoint!] } } as never;
    });
    const post = mock.method(axios, "post", async (url) => {
      const parts = String(url).split("/");
      const endpoint = parts[parts.length - 1];
      const responses: Record<string, unknown> = {
        get_gms_campaign_performance: {
          campaign_id: 20,
          report: { expense: 3, clicks: 1, impression: 4 },
        },
        list_gms_user_deleted_item: {
          campaign_id: 20,
          item_id_list: [101, 102],
          total: 2,
          has_next_page: false,
        },
      };
      return { data: { response: responses[endpoint!] } } as never;
    });

    const settings = await service.getCampaignSettings("account-1", {
      campaignIds: ["10"],
    });
    assert.equal(settings[0]?.status, "active");
    assert.equal(settings[0]?.campaignType, "PRODUCT_MANUAL");
    assert.equal(
      (
        await service.getCampaignDailyPerformance("account-1", {
          campaignIds: ["10"],
          dateFrom: "2026-08-24",
          dateTo: "2026-08-24",
        })
      )[0]?.dayKey,
      "2026-08-24",
    );
    assert.equal(
      (
        await service.getCampaignHourlyPerformance("account-1", {
          campaignIds: ["10"],
          performanceDate: "2026-08-24",
        })
      )[0]?.hour,
      3,
    );
    assert.equal(
      (
        await service.getGmsCampaignPerformance("account-1", {
          dateFrom: "2026-08-24",
          dateTo: "2026-08-24",
        })
      )[0]?.dayKey,
      "2026-08-24",
    );
    assert.equal(
      (await service.listGmsDeletedItems("account-1")).itemIds.length,
      2,
    );
    assert.equal((await service.getBalance("account-1")).totalBalance, 99);
    assert.equal(
      (await service.getShopToggleInfo("account-1")).autoTopUp,
      true,
    );
    assert.equal((await service.getAdsFacilShopRate("account-1")).rate, 0.03);
    assert.equal(
      (await service.checkGmsEligibility("account-1")).eligible,
      true,
    );
    assert.equal(
      (
        await service.getRecommendedKeywords("account-1", {
          itemId: "101",
          inputKeyword: "tenis",
        })
      ).keywords.length,
      1,
    );
    assert.equal((await service.getRecommendedItems("account-1")).length, 1);
    assert.equal(
      (
        await service.getBudgetSuggestion("account-1", {
          biddingMethod: "manual",
          campaignPlacement: "search",
          productSelection: "manual",
          referenceId: "ref",
          itemId: "101",
          discoveryAdsLocationNames: ["home"],
          enhancedCpc: true,
          roasTarget: 3,
        })
      ).recommendedBudget,
      20,
    );
    assert.equal(
      (
        await service.getRecommendedRoiTarget("account-1", {
          itemId: "101",
          referenceId: "ref",
        })
      ).exact?.value,
      3,
    );
    get.mock.restore();
    post.mock.restore();
  });

  it("valida dimensões, datas e paginação quando o provider omite offset", async () => {
    const { service } = createService();
    const get = mock.method(
      axios,
      "get",
      async () =>
        ({
          data: {
            response: {
              campaign_list: [{ campaign_id: 10 }],
              has_next_page: true,
            },
          },
        }) as never,
    );
    assert.deepEqual(
      await service.listCampaignIds("account-1", { offset: 4 }),
      {
        campaignIds: ["10"],
        hasNextPage: true,
        nextOffset: 5,
      },
    );
    await assert.rejects(
      service.getAccountDailyPerformance("account-1", {
        dateFrom: "2026-02-31",
        dateTo: "2026-03-01",
      }),
      /yyyy-MM-dd/,
    );
    await assert.rejects(
      service.getCampaignSettings("account-1", { campaignIds: [] }),
      /entre 1 e 100/,
    );
    await assert.rejects(
      service.getCampaignSettings("account-1", { campaignIds: ["not-id"] }),
      /numérico/,
    );
    await assert.rejects(
      service.getGmsItemPerformance("account-1", {
        dateFrom: "2026-08-23",
        dateTo: "2026-08-24",
      }),
      /único dia/,
    );
    get.mock.restore();
  });

  it("classifica envelopes, transportes e falhas persistidas sem perder identidade", async () => {
    const { service, updates } = createService();
    const subject = service as unknown as {
      unwrap(body: unknown, endpoint: string): unknown;
      typedTransportError(error: unknown, endpoint: string): Error;
      persistTypedFailure(accountId: string, error: Error): Promise<void>;
      responseRecord(value: unknown, endpoint: string): Record<string, unknown>;
      nextOffset(
        value: unknown,
        hasNext: boolean,
        offset: number | undefined,
        rows: number,
        endpoint: string,
      ): number | null;
      roiPoint(value: unknown): unknown;
      baseUrl(): string;
    };

    assert.throws(
      () => subject.unwrap({ error: "error_limit" }, "daily"),
      (error) => error instanceof ShopeeAdsRateLimitError,
    );
    for (const code of [
      "error_auth",
      "error_api_permission",
      "error_partner_key_expired",
    ]) {
      assert.throws(
        () => subject.unwrap({ error: code }, "daily"),
        (error) => error instanceof ShopeeAdsAuthenticationError,
      );
    }
    assert.throws(
      () => subject.unwrap({ error: "provider_failure" }, "daily"),
      (error) => error instanceof ShopeeAdsApiError && !error.retryable,
    );
    assert.deepEqual(subject.unwrap({ value: 1 }, "daily"), { value: 1 });

    const original = new ShopeeAdsApiError("ORIGINAL", "daily", false);
    assert.equal(subject.typedTransportError(original, "daily"), original);
    for (const status of [401, 403]) {
      const typed = subject.typedTransportError(
        Object.assign(new Error("auth"), {
          isAxiosError: true,
          response: { status },
        }),
        "daily",
      );
      assert.equal(typed.name, "ShopeeAdsAuthenticationError");
    }
    const server = subject.typedTransportError(
      Object.assign(new Error("server"), {
        isAxiosError: true,
        response: { status: 503 },
      }),
      "daily",
    ) as ShopeeAdsApiError;
    assert.equal(server.retryable, true);
    const network = subject.typedTransportError(
      Object.assign(new Error("network"), {
        isAxiosError: true,
        code: "ECONNRESET",
      }),
      "daily",
    ) as ShopeeAdsApiError;
    assert.equal(network.code, "ECONNRESET");
    assert.equal(
      subject.typedTransportError("primitive", "daily").name,
      "ShopeeAdsApiError",
    );

    await subject.persistTypedFailure(
      "account-1",
      new ShopeeAdsAuthenticationError("error_auth", "daily"),
    );
    await subject.persistTypedFailure(
      "account-1",
      new ShopeeAdsAuthenticationError("error_api_permission", "daily"),
    );
    await subject.persistTypedFailure("account-1", original);
    assert.equal(updates.length, 2);
    assert.equal(
      (updates[0] as [string, Record<string, unknown>])[1].tokenStatus,
      "invalid",
    );
    assert.equal(
      "tokenStatus" in (updates[1] as [string, Record<string, unknown>])[1],
      false,
    );

    assert.throws(
      () => subject.responseRecord([], "daily"),
      /INVALID_RESPONSE/,
    );
    assert.equal(subject.nextOffset(undefined, true, undefined, 3, "daily"), 3);
    assert.equal(subject.nextOffset(10, false, 2, 3, "daily"), null);
    assert.throws(
      () => subject.nextOffset(undefined, true, 2, 0, "daily"),
      /INVALID_PAGINATION/,
    );
    assert.throws(
      () => subject.nextOffset(2, true, 2, 3, "daily"),
      /INVALID_PAGINATION/,
    );
    assert.equal(subject.roiPoint(null), null);
    assert.deepEqual(subject.roiPoint({ value: "2", percentile: "50" }), {
      value: 2,
      percentile: 50,
    });

    const savedBase = process.env.SHOPEE_API_BASE_URL;
    delete process.env.SHOPEE_API_BASE_URL;
    assert.match(subject.baseUrl(), /^https:\/\//);
    if (savedBase === undefined) delete process.env.SHOPEE_API_BASE_URL;
    else process.env.SHOPEE_API_BASE_URL = savedBase;
  });

  it("recusa conexão ausente e configuração obrigatória ausente", async () => {
    await assert.rejects(
      createService("verified", null, null).service.getAccountDailyPerformance(
        "account-1",
        { dateFrom: "2026-08-24", dateTo: "2026-08-24" },
      ),
      /ativa não encontrada/,
    );
    const savedId = process.env.SHOPEE_ADS_PARTNER_ID;
    const savedKey = process.env.SHOPEE_ADS_PARTNER_KEY;
    delete process.env.SHOPEE_ADS_PARTNER_ID;
    await assert.rejects(
      createService().service.getAccountDailyPerformance("account-1", {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      /PARTNER_ID/,
    );
    process.env.SHOPEE_ADS_PARTNER_ID = savedId ?? "123";
    delete process.env.SHOPEE_ADS_PARTNER_KEY;
    await assert.rejects(
      createService().service.getAccountDailyPerformance("account-1", {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
      }),
      /PARTNER_KEY/,
    );
    process.env.SHOPEE_ADS_PARTNER_KEY = savedKey ?? "secret";
  });

  it("cobre parâmetros opcionais ausentes, defaults provider e range GMS agregado", async () => {
    const { service } = createService();
    const get = mock.method(axios, "get", async (url, config) => {
      const parts = String(url).split("/");
      const endpoint = parts[parts.length - 1];
      const params = (config as { params: Record<string, unknown> }).params;
      if (endpoint === "get_product_level_campaign_id_list") {
        assert.equal(params.ad_type, "manual");
        assert.equal(params.offset, 2);
        assert.equal(params.limit, 10);
        return {
          data: { response: { campaign_list: [], has_next_page: undefined } },
        } as never;
      }
      if (endpoint === "check_create_gms_product_campaign_eligibility") {
        return { data: { response: {} } } as never;
      }
      if (endpoint === "get_recommended_keyword_list") {
        assert.equal("input_keyword" in params, false);
        return {
          data: { response: { item_id: 101, suggested_keywords: [] } },
        } as never;
      }
      if (endpoint === "get_create_product_ad_budget_suggestion") {
        assert.equal("item_id" in params, false);
        assert.equal("discovery_ads_location_names" in params, false);
        assert.equal("enhanced_cpc" in params, false);
        assert.equal("roas_target" in params, false);
        return { data: { response: {} } } as never;
      }
      throw new Error(`unexpected GET ${endpoint}`);
    });
    const post = mock.method(axios, "post", async (url, body) => {
      const parts = String(url).split("/");
      const endpoint = parts[parts.length - 1];
      if (endpoint === "get_gms_campaign_performance") {
        return {
          data: {
            response: {
              campaign_list: [{ campaign_id: 20, report: { expense: 1 } }],
            },
          },
        } as never;
      }
      if (endpoint === "list_gms_user_deleted_item") {
        assert.equal((body as Record<string, unknown>).offset, 1);
        assert.equal((body as Record<string, unknown>).limit, 10);
        return { data: { response: { item_id_list: [] } } } as never;
      }
      throw new Error(`unexpected POST ${endpoint}`);
    });

    assert.deepEqual(
      await service.listCampaignIds("account-1", {
        adType: "manual",
        offset: 2,
        limit: 10,
      }),
      { campaignIds: [], hasNextPage: false, nextOffset: null },
    );
    assert.equal(
      (
        await service.getGmsCampaignPerformance("account-1", {
          dateFrom: "2026-08-23",
          dateTo: "2026-08-24",
        })
      )[0]?.dayKey,
      null,
    );
    assert.equal(
      (await service.checkGmsEligibility("account-1")).eligible,
      false,
    );
    assert.equal(
      (
        await service.getRecommendedKeywords("account-1", {
          itemId: "101",
        })
      ).inputKeyword,
      null,
    );
    assert.deepEqual(
      await service.getBudgetSuggestion("account-1", {
        biddingMethod: "manual",
        campaignPlacement: "search",
        productSelection: "manual",
        referenceId: "ref",
      }),
      { recommendedBudget: null, minimumBudget: null, maximumBudget: null },
    );
    assert.equal(
      (
        await service.listGmsDeletedItems("account-1", {
          offset: 1,
          limit: 10,
        })
      ).hasNextPage,
      false,
    );
    get.mock.restore();
    post.mock.restore();
  });

  it("classifica HTTP cliente como terminal e não mascara falha ao persistir erro", async () => {
    const created = createService();
    const subject = created.service as unknown as {
      typedTransportError(error: unknown, endpoint: string): ShopeeAdsApiError;
      persistTypedFailure(accountId: string, error: Error): Promise<void>;
      adsConnectionRepository: { update(): Promise<unknown> };
    };
    const client = subject.typedTransportError(
      Object.assign(new Error("bad request"), {
        isAxiosError: true,
        response: { status: 400 },
      }),
      "daily",
    );
    assert.equal(client.retryable, false);
    subject.adsConnectionRepository = {
      update: async () => {
        throw new Error("db unavailable");
      },
    };
    await subject.persistTypedFailure(
      "account-1",
      new ShopeeAdsAuthenticationError("HTTP_401", "daily"),
    );
  });
});
