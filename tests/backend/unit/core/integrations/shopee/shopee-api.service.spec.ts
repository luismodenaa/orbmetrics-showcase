import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ShopeeApiService } from "@orbmetrics/core/integrations/shopee/shopee-api.service";

type ProxyHandler = (
  url: string,
  config: { params?: Record<string, unknown> },
  context: { requestName: string; marketplaceAccountId?: string },
) => unknown | Promise<unknown>;

function createService(options: {
  proxy?: ProxyHandler;
  accounts?: Record<string, (...arguments_: never[]) => unknown>;
  oauth?: Record<string, (...arguments_: never[]) => unknown>;
} = {}) {
  const requests: Array<{
    url: string;
    config: { params?: Record<string, unknown> };
    context: { requestName: string; marketplaceAccountId?: string };
  }> = [];
  const throttles: Array<{ accountId: string; endpoint: string }> = [];
  const proxy = {
    get: async (
      url: string,
      config: { params?: Record<string, unknown> },
      context: { requestName: string; marketplaceAccountId?: string },
    ) => {
      requests.push({ url, config, context });
      const data = options.proxy
        ? await options.proxy(url, config, context)
        : { response: {} };
      return { data };
    },
  };
  const limiter = {
    throttle: async (accountId: string, endpoint: string) => {
      throttles.push({ accountId, endpoint });
    },
  };
  const accounts = options.accounts ?? {
    findById: async () => null,
  };
  const oauth = options.oauth ?? {};

  return {
    requests,
    throttles,
    accounts,
    service: new ShopeeApiService(
      proxy as never,
      limiter as never,
      accounts as never,
      oauth as never,
    ),
  };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("ShopeeApiService", () => {
  const previousPartnerId = process.env.SHOPEE_PARTNER_ID;
  const previousPartnerKey = process.env.SHOPEE_PARTNER_KEY;
  const previousBaseUrl = process.env.SHOPEE_API_BASE_URL;

  before(() => {
    process.env.SHOPEE_PARTNER_ID = "123456";
    process.env.SHOPEE_PARTNER_KEY = "integration-secret";
    process.env.SHOPEE_API_BASE_URL = "https://partner.test///";
  });

  after(() => {
    for (const [name, value] of [
      ["SHOPEE_PARTNER_ID", previousPartnerId],
      ["SHOPEE_PARTNER_KEY", previousPartnerKey],
      ["SHOPEE_API_BASE_URL", previousBaseUrl],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("retorna token saudável sem coordenar refresh", async () => {
    const account = {
      id: "account-1",
      isActive: true,
      tokenStatus: "healthy",
      accessToken: "current-token",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      isRefreshing: false,
    };
    const { service } = createService({
      accounts: { findById: async () => account },
    });

    assert.equal(await service.getValidToken(account.id), "current-token");
  });

  it("recusa conta ausente ou desconectada", async () => {
    const missing = createService();
    await assert.rejects(missing.service.getValidToken("missing"), (error) => {
      assert.equal(statusOf(error), 404);
      return true;
    });

    const disconnected = createService({
      accounts: {
        findById: async () => ({ isActive: false, tokenStatus: "invalid" }),
      },
    });
    await assert.rejects(
      disconnected.service.getValidToken("account-1"),
      (error) => {
        assert.equal(statusOf(error), 401);
        return true;
      },
    );
  });

  it("reivindica e persiste refresh mantendo a conta ativa", async () => {
    const updates: unknown[] = [];
    const account = {
      id: "account-1",
      externalId: "shop-1",
      isActive: true,
      tokenStatus: "healthy",
      accessToken: "expired-token",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(Date.now() + 1_000),
      isRefreshing: false,
    };
    const { service } = createService({
      accounts: {
        findById: async () => account,
        tryClaimTokenRefresh: async () => true,
        update: async (...arguments_: unknown[]) => updates.push(arguments_),
      },
      oauth: {
        refreshAccessToken: async () => ({
          accessToken: "new-token",
          refreshToken: "new-refresh",
          expiresIn: 3600,
        }),
      },
    });

    assert.equal(await service.getValidToken(account.id), "new-token");
    const update = updates[0] as [string, Record<string, unknown>];
    assert.equal(update[0], account.id);
    assert.equal(update[1].accessToken, "new-token");
    assert.equal(update[1].isRefreshing, false);
    assert.equal(update[1].tokenStatus, "healthy");
  });

  it("marca token inválido quando o provider rejeita o refresh", async () => {
    let update: Record<string, unknown> | undefined;
    const account = {
      id: "account-1",
      externalId: "shop-1",
      isActive: true,
      tokenStatus: "healthy",
      accessToken: "expired-token",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(Date.now() + 1_000),
      isRefreshing: false,
    };
    const providerError = Object.assign(new Error("invalid refresh"), {
      isAxiosError: true,
      response: { status: 401, data: { error: "error_auth" } },
    });
    const { service } = createService({
      accounts: {
        findById: async () => account,
        tryClaimTokenRefresh: async () => true,
        update: async (_id: string, data: Record<string, unknown>) => {
          update = data;
        },
      },
      oauth: {
        refreshAccessToken: async () => {
          throw providerError;
        },
      },
    });

    await assert.rejects(service.getValidToken(account.id), (error) => error === providerError);
    assert.deepEqual(update, {
      isRefreshing: false,
      isActive: false,
      tokenStatus: "invalid",
    });
  });

  it("assina request, aplica rate limit por conta e normaliza seller", async () => {
    const { service, requests, throttles } = createService({
      proxy: () => ({ response: { shop_name: "Minha Loja", status: "NORMAL" } }),
    });

    const seller = await service.getSellerInfo("token", "account-1", "shop-1");

    assert.deepEqual(seller, {
      externalId: "shop-1",
      marketplace: "SHOPEE",
      nickname: "Minha Loja",
      reputation: { level: "NORMAL" },
    });
    assert.deepEqual(throttles, [{ accountId: "account-1", endpoint: "shop" }]);
    assert.equal(requests[0]!.url.startsWith("https://partner.test/"), true);
    assert.equal(requests[0]!.config.params?.shop_id, "shop-1");
    assert.equal(typeof requests[0]!.config.params?.sign, "string");
  });

  it("normaliza pedido, descontos e rateio financeiro", async () => {
    const { service } = createService({
      proxy: (_url, _config, context) => {
        if (context.requestName === "get_order_list") {
          return { response: { order_list: [{ order_sn: "ORDER-1" }], more: false } };
        }
        if (context.requestName === "get_order_detail") {
          return {
            response: {
              order_list: [
                {
                  order_sn: "ORDER-1",
                  currency: "BRL",
                  order_status: "COMPLETED",
                  create_time: 1_700_000_000,
                  update_time: 1_700_000_100,
                  pay_time: 1_700_000_050,
                  buyer_user_id: 123,
                  buyer_username: "buyer",
                  package_list: [{ package_number: "SHIP-1" }],
                  recipient_address: { state: "São Paulo" },
                  item_list: [
                    {
                      item_id: 10,
                      item_name: "Produto",
                      model_id: 20,
                      model_sku: "SKU-20",
                      model_quantity_purchased: 2,
                      model_original_price: 60,
                      model_discounted_price: 50,
                    },
                  ],
                },
              ],
            },
          };
        }
        if (context.requestName === "get_escrow_detail") {
          return {
            response: {
              order_income: {
                order_selling_price: 100,
                escrow_amount: 80,
                commission_fee: 10,
                service_fee: 4,
                seller_discount: 3,
                shopee_discount: 2,
                actual_shipping_fee: 12,
                shopee_shipping_rebate: 5,
              },
            },
          };
        }
        throw new Error(`request inesperada: ${context.requestName}`);
      },
    });

    const result = await service.getOrdersDetailed("token", {
      sellerId: "shop-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
      dateTo: new Date("2026-08-02T00:00:00.000Z"),
    });

    assert.equal(result.failures.length, 0);
    assert.equal(result.rows.length, 1);
    const order = result.rows[0]!;
    assert.equal(order.externalId, "ORDER-1");
    assert.equal(order.status, "delivered");
    assert.equal(order.totalAmount, 100);
    assert.equal(order.shippingId, "SHIP-1");
    assert.equal(order.destinationStateCode, "SP");
    assert.equal(order.marketplaceFeeAmount, 14);
    assert.equal(order.orderItems[0]!.quantity, 2);
    assert.equal(order.orderItems[0]!.saleFee, 7);
    assert.equal(order.orderItems[0]!.discountAmount, 20);
  });

  it("preserva pedido quando escrow falha e registra falha parcial", async () => {
    const { service } = createService({
      proxy: (_url, _config, context) => {
        if (context.requestName === "get_order_list") {
          return { response: { order_list: [{ order_sn: "ORDER-1" }] } };
        }
        if (context.requestName === "get_order_detail") {
          return {
            response: {
              order_list: [
                {
                  order_sn: "ORDER-1",
                  order_status: "READY_TO_SHIP",
                  item_list: [{ item_id: 1, model_original_price: 20 }],
                },
              ],
            },
          };
        }
        throw new Error("escrow indisponível");
      },
    });

    const result = await service.getOrdersDetailed("token", {
      sellerId: "shop-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
      dateTo: new Date("2026-08-01T01:00:00.000Z"),
    });

    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0]!.status, "paid");
    assert.deepEqual(result.failures.map((failure) => failure.externalId), [
      "ORDER-1",
    ]);
  });

  it("pagina itens, deduplica IDs e mapeia variação/SKU", async () => {
    const { service } = createService({
      accounts: {
        findById: async () => ({ externalId: "shop-1" }),
      },
      proxy: (_url, config, context) => {
        if (context.requestName === "get_item_list") {
          const status = config.params?.item_status;
          return {
            response: {
              item:
                status === "NORMAL"
                  ? [{ item_id: 10 }, { item_id: 10 }, { item_id: 20 }]
                  : [],
              total_count: status === "NORMAL" ? 3 : 0,
            },
          };
        }
        if (context.requestName === "get_item_base_info") {
          return {
            response: {
              item_list: [
                {
                  item_id: 10,
                  item_name: "Camiseta",
                  item_status: "NORMAL",
                  has_model: true,
                  price_info: [{ current_price: 49.9 }],
                  stock_info_v2: { summary_info: { total_available_stock: 8 } },
                },
              ],
            },
          };
        }
        if (context.requestName === "get_model_list") {
          return {
            response: {
              model: [
                {
                  model_id: 100,
                  model_sku: "SKU-100",
                  price_info: [{ original_price: 59.9 }],
                  stock_info_v2: { summary_info: { total_available_stock: 3 } },
                },
              ],
            },
          };
        }
        throw new Error(`request inesperada: ${context.requestName}`);
      },
    });

    assert.deepEqual(await service.searchItemsScan("token", "shop-1", "account-1"), [
      "10",
      "20",
    ]);
    const batch = await service.getItemsBatch("token", ["10"], "account-1");
    assert.equal(Array.isArray(batch), false);
    const rows = Array.isArray(batch) ? batch : batch.rows;
    assert.equal(rows[0]!.sku, "SKU-100");
    assert.equal(rows[0]!.variations[0]!.externalVariationId, "100");
    assert.equal(rows[0]!.availableQty, 8);
  });

  it("mantém capacidades não suportadas explícitas e retornos neutros", async () => {
    const { service } = createService();

    assert.deepEqual(await service.getItemVisitsTimeWindow("", [], { last: 1, unit: "day" }), []);
    assert.deepEqual(
      await service.getAccountVisitsTimeWindow("", "", { last: 1, unit: "day" }),
      { results: [] },
    );
    assert.deepEqual(await service.listAutomatedPricingItemIds("", ""), new Set());
    assert.equal(await service.getAdvertiserId(""), null);
    assert.deepEqual(await service.getAdsDailyMetrics("", "", "", {} as never), []);
    assert.deepEqual(await service.getAdsItemMetrics("", "", "", {} as never), {
      rows: [],
      failures: [],
    });
    assert.deepEqual(await service.listUserPromotions("", ""), {
      results: [],
      paging: { offset: 0, limit: 0, total: 0 },
    });

    const unsupported: Array<() => unknown> = [
      () => service.updateItemSellerSkus("", "", {}),
      () => service.getListingPriceState("", ""),
      () => service.updateItemListingPrice("", "", 10),
      () => service.getPromotionDetails("", ""),
      () => service.getPromotionCandidate("", ""),
      () => service.getPromotionOffer("", ""),
      () => service.getPromotionItems("", ""),
      () => service.createSellerCampaign("", { name: "", start_date: "", finish_date: "" }),
      () => service.updateSellerCampaign("", "", {}),
      () => service.deleteSellerCampaign("", ""),
      () => service.addItemToPromotion("", "", {} as never),
      () => service.updateItemInPromotion("", "", {} as never),
      () => service.removeItemFromPromotion("", "", {} as never),
      () => service.getPostPurchaseClaim("", ""),
      () => service.getPostPurchaseClaimReturns("", ""),
      () => service.searchPostPurchaseClaims("", {} as never),
    ];
    for (const operation of unsupported) {
      await assert.rejects(Promise.resolve().then(operation), (error) => {
        assert.equal(statusOf(error), 501);
        return true;
      });
    }
  });

  it("pagina busca combinada respeitando offset e traduz todos os status", async () => {
    const { service, requests } = createService({
      proxy: (_url, config, context) => {
        if (context.requestName !== "get_item_list") throw new Error("inesperada");
        const status = String(config.params?.item_status);
        const offset = Number(config.params?.offset);
        if (status === "NORMAL") return { response: { item: [{ item_id: 1 }], total_count: 2 } };
        if (status === "UNLIST" && offset === 0) return { response: { item: [{ item_id: 2 }], total_count: 3 } };
        if (status === "UNLIST") return { response: { item: [{ item_id: 3 }, { item_id: undefined }], total_count: 3 } };
        return { response: {} };
      },
    });

    const combined = await service.searchItemsPage("t", "shop", "" as never, 3, undefined, "account");
    assert.deepEqual(combined, { itemIds: ["3"], total: 5, limit: 100 });
    for (const [status, provider] of [
      ["paused", "UNLIST"], ["unlist", "UNLIST"], ["closed", "SELLER_DELETE"],
      ["banned", "BANNED"], ["reviewing", "REVIEWING"], ["active", "NORMAL"],
    ] as const) {
      await service.searchItemsPage("t", "shop", status, 0, undefined, "account");
      assert.equal(requests[requests.length - 1]!.config.params?.item_status, provider);
    }
  });

  it("lista todos os itens e cobre defaults de modelo, preço, estoque, status e SKU", async () => {
    const { service } = createService({
      accounts: { findById: async () => ({ externalId: "shop" }) },
      proxy: (_url, config, context) => {
        if (context.requestName === "get_item_list") {
          return { response: { item: config.params?.item_status === "NORMAL" ? [{ item_id: 1 }, { item_id: 2 }] : [], total_count: config.params?.item_status === "NORMAL" ? 2 : 0 } };
        }
        if (context.requestName === "get_item_base_info") return { response: { item_list: [
          { item_id: 1, item_name: undefined, item_sku: " PARENT ", item_status: "SELLER_DELETE", price_info: [{ original_price: 10 }], image: { image_url_list: ["img"] }, category_id: 9, stock_info_v2: undefined, has_model: false },
          { item_id: 2, item_status: "BANNED", has_model: true, price_info: [{ current_price: Number.NaN }] },
        ] } };
        if (context.requestName === "get_model_list") return { response: { model: [
          { model_id: 20, model_sku: "A", stock_info_v2: { summary_info: { total_available_stock: 2 } } },
          { model_id: undefined, model_sku: "B", stock_info_v2: { summary_info: {} } },
        ] } };
        throw new Error("inesperada");
      },
    });

    const rows = await service.getItems("token", "shop", "account");
    assert.equal(rows.length, 2);
    assert.equal(rows[0]!.title, "Produto Shopee");
    assert.equal(rows[0]!.status, "closed");
    assert.equal(rows[0]!.sku, "PARENT");
    assert.equal(rows[1]!.status, "paused");
    assert.equal(rows[1]!.availableQty, 2);
    assert.equal(rows[1]!.sku, null);
  });

  it("retorna falhas por item ou pelo lote e propaga controles operacionais", async () => {
    const itemFailure = createService({
      accounts: { findById: async () => ({ externalId: "shop" }) },
      proxy: (_url, _config, context) => {
        if (context.requestName === "get_item_base_info") return { response: { item_list: [{ item_id: 1, has_model: true }] } };
        throw new Error("modelo indisponível");
      },
    });
    const partial = await itemFailure.service.getItemsBatch("t", ["1"], "account");
    assert.deepEqual(Array.isArray(partial) ? [] : partial.failures.map((failure) => failure.externalId), ["1"]);

    const batchFailure = createService({
      accounts: { findById: async () => ({ externalId: "shop" }) },
      proxy: () => { throw new Error("lote indisponível"); },
    });
    const failed = await batchFailure.service.getItemsBatch("t", ["1", "2"], "account");
    assert.deepEqual(Array.isArray(failed) ? [] : failed.failures.map((failure) => failure.externalId), ["1", "2"]);
    assert.deepEqual(await batchFailure.service.getItemsBatch("t", [], "account"), { rows: [], failures: [] });
    await assert.rejects(batchFailure.service.getSingleItem("t", "missing", "account"), (error) => statusOf(error) === 404);

    for (const providerError of ["error_rate_limit", "error_kyc_auth"] as const) {
      const controlled = createService({
        accounts: { findById: async () => ({ externalId: "shop" }) },
        proxy: () => ({ error: providerError }),
      });
      await assert.rejects(controlled.service.getItemsBatch("t", ["1"], "account"));
    }
  });

  it("busca pedido único, detecta ausente e consulta descontos", async () => {
    let detail: any = { order_sn: "ORDER", order_status: "UNPAID", item_list: [], create_time: 1 };
    let account: any = { externalId: "shop", id: "account", isActive: true, tokenStatus: "healthy", accessToken: "token", tokenExpiresAt: new Date(Date.now() + 3600_000) };
    const { service } = createService({
      accounts: { findById: async () => account },
      proxy: (_url, _config, context) => {
        if (context.requestName === "get_order_detail") return { response: { order_list: detail ? [detail] : [] } };
        if (context.requestName === "get_escrow_detail") return { response: { order_income: { commission_fee: 1 } } };
        throw new Error("inesperada");
      },
    });
    assert.equal((await service.getSingleOrder("t", "ORDER", "account")).status, "payment_required");
    assert.deepEqual(await service.getOrderDiscounts("account", "ORDER"), { orderId: "ORDER", raw: { commission_fee: 1 } });
    account = null;
    assert.equal(await service.getOrderDiscounts("account", "ORDER"), null);
    detail = null;
    await assert.rejects(service.getSingleOrder("t", "ORDER", "account", { source: "webhook" }));
  });

  it("mapeia variações de pedido, paginação e falha total de detalhes", async () => {
    let listRead = 0;
    const { service } = createService({
      proxy: (_url, _config, context) => {
        if (context.requestName === "get_order_list") {
          listRead += 1;
          return listRead === 1
            ? { response: { order_list: [{ order_sn: "A" }, {}, { order_sn: "A" }], more: true, next_cursor: "next" } }
            : { response: { order_list: [{ order_sn: "B" }], more: false } };
        }
        if (context.requestName === "get_order_detail") throw Object.assign(new Error("403"), { isAxiosError: true, response: { status: 403 } });
        throw new Error("inesperada");
      },
    });
    const result = await service.getOrdersDetailed("t", {
      sellerId: "shop", marketplaceAccountId: "account", orderDateFilter: "date_last_updated",
      dateFrom: new Date("2026-08-01"), dateTo: new Date("2026-08-20"),
    });
    assert.deepEqual(result.failures.map((failure) => failure.externalId), ["A", "B"]);
    assert.deepEqual(await service.getOrders("t", {
      sellerId: "shop", marketplaceAccountId: "account", dateFrom: new Date("2026-08-01"), dateTo: new Date("2026-08-01"),
    }), []);
  });

  it("classifica envelopes e configuração inválida da API", async () => {
    for (const [providerError, expectedStatus] of [
      ["error_auth", 401], ["error_api_permission", 401], ["error_partner_key_expired", 401],
      ["source_ip_undeclared", 401], ["unknown", 502],
    ] as const) {
      const { service } = createService({ proxy: () => ({ error: providerError, message: "provider" }) });
      await assert.rejects(service.getSellerInfo("t", "account", "shop"), (error) => statusOf(error) === expectedStatus);
    }
    const http429 = Object.assign(new Error("429"), { isAxiosError: true, response: { status: 429 } });
    await assert.rejects(createService({ proxy: () => { throw http429; } }).service.getSellerInfo("t", "account", "shop"));

    const { service } = createService();
    const id = process.env.SHOPEE_PARTNER_ID; const key = process.env.SHOPEE_PARTNER_KEY; const base = process.env.SHOPEE_API_BASE_URL;
    try {
      delete process.env.SHOPEE_PARTNER_ID;
      await assert.rejects(service.getSellerInfo("t", "account", "shop"), (error) => statusOf(error) === 502);
      process.env.SHOPEE_PARTNER_ID = "1"; delete process.env.SHOPEE_PARTNER_KEY;
      await assert.rejects(service.getSellerInfo("t", "account", "shop"), (error) => statusOf(error) === 502);
      process.env.SHOPEE_PARTNER_KEY = "key"; delete process.env.SHOPEE_API_BASE_URL;
      assert.equal((await service.getSellerInfo("t", "account", "shop")).externalId, "shop");
    } finally {
      process.env.SHOPEE_PARTNER_ID = id!; process.env.SHOPEE_PARTNER_KEY = key!; process.env.SHOPEE_API_BASE_URL = base!;
    }
  });

  it("cobre normalizadores defensivos e estados restantes da Shopee", async () => {
    const internal = createService({
      accounts: { findById: async () => null },
    }).service as any;

    assert.deepEqual(
      ["IN_CANCEL", "CANCELLED", "CUSTOM", undefined].map((status) => internal.mapOrderStatus(status)),
      ["pending_cancel", "cancelled", "custom", "in_process"],
    );
    assert.deepEqual(
      ["NORMAL", "SELLER_DELETE", "SHOPEE_DELETE", undefined].map((status) => internal.mapItemStatus(status)),
      ["active", "closed", "closed", "paused"],
    );
    assert.equal(internal.resolveParentSku({ item_sku: " " }, [
      { model_sku: "A" }, { model_sku: "B" }, { model_sku: " " },
    ]), null);
    assert.equal(internal.resolveParentSku({}, [{ model_sku: " ONLY " }]), "ONLY");
    assert.deepEqual(internal.mapModel({}, {}), {
      externalVariationId: "",
      sku: null,
      sellerCustomField: null,
      attributeCombinations: [],
      availableQty: 0,
      soldQty: 0,
      price: 0,
      pictureIds: [],
      inventoryId: null,
      userProductId: null,
    });
    assert.equal(internal.sumFees(null), 0);
    assert.equal(internal.sumFees({}), 0);
    assert.equal(internal.resolveItemPrice(undefined), 0);
    assert.deepEqual(internal.splitWindows(new Date("2026-08-01"), new Date("2026-08-01"), 15), []);
    assert.equal(internal.splitWindows(new Date("2026-08-01"), new Date("2026-09-01"), 15).length, 3);
    await assert.rejects(internal.resolveShopId("missing"), (error: unknown) => statusOf(error) === 404);
    assert.throws(() => internal.requireMarketplaceAccountId(), (error: unknown) => statusOf(error) === 502);
    assert.throws(() => internal.requireOrderSn({}), (error: unknown) => statusOf(error) === 502);
    assert.equal(internal.isInvalidTokenError(new Error("plain")), false);
    assert.equal(internal.isInvalidTokenError(Object.assign(new Error("forbidden"), { isAxiosError: true, response: { status: 403, data: {} } })), true);
    assert.equal(internal.isInvalidTokenError(Object.assign(new Error("permission"), { isAxiosError: true, response: { status: 400, data: { error: "error_api_permission" } } })), true);
    assert.deepEqual([internal.dateFromUnix(0), internal.quantity(0), internal.quantity(2), internal.money(Number.NaN)], [null, 1, 2, 0]);
  });

  it("reutiliza refresh concorrente e trata claim perdido", async () => {
    const account = {
      id: "account-1", externalId: "shop-1", isActive: true, tokenStatus: "healthy",
      accessToken: "expired", refreshToken: "refresh", tokenExpiresAt: new Date(Date.now() + 1_000),
      isRefreshing: true,
    };
    const waiting = createService({ accounts: { findById: async () => account } }).service as any;
    waiting.waitForRefresh = async () => "concurrent-token";
    assert.equal(await waiting.getValidToken("account-1"), "concurrent-token");

    const claimedElsewhere = createService({
      accounts: {
        findById: async () => ({ ...account, isRefreshing: false }),
        tryClaimTokenRefresh: async () => false,
      },
    }).service as any;
    claimedElsewhere.waitForRefresh = async () => "claimed-token";
    assert.equal(await claimedElsewhere.getValidToken("account-1"), "claimed-token");
    claimedElsewhere.waitForRefresh = async () => null;
    await assert.rejects(claimedElsewhere.getValidToken("account-1"), (error: unknown) => statusOf(error) === 503);
  });

  it("aplica defaults em seller, pedidos, itens e envelopes mínimos", async () => {
    const { service } = createService({ proxy: () => ({}) });
    const seller = await service.getSellerInfo("token", "account", "shop");
    assert.equal(seller.nickname, "Shopee shop");
    assert.equal(seller.reputation, undefined);

    const internal = service as any;
    assert.deepEqual(internal.unwrap({ response: null }, "request"), { response: null });
    assert.throws(
      () => internal.unwrap({ error: "error_auth" }, "request"),
      (error: unknown) => statusOf(error) === 401,
    );
    assert.throws(
      () => internal.unwrap({ error: "provider_contract" }, "request"),
      (error: unknown) => statusOf(error) === 502,
    );
    let authError: unknown;
    try {
      internal.unwrap({ error: "error_auth" }, "request");
    } catch (error) {
      authError = error;
    }
    assert.equal(internal.isInvalidTokenError(authError), true);

    const mappedOrder = internal.mapOrder({ order_sn: "ORDER", item_list: [] }, null);
    assert.equal(mappedOrder.totalAmount, 0);
    assert.equal(mappedOrder.dateClosed, null);
    assert.equal(mappedOrder.orderItems.length, 0);
    assert.equal(mappedOrder.dateCreated instanceof Date, true);

    const mappedItem = internal.mapOrderItem({}, "BRL", 0, 0);
    assert.equal(mappedItem.itemId, "");
    assert.equal(mappedItem.title, "Produto Shopee");
    assert.equal(mappedItem.quantity, 1);
    assert.equal(mappedItem.fullUnitPrice, 0);
    assert.equal(mappedItem.saleFee, 0);

    const itemWithoutVariation = internal.mapOrderItem({ item_id: 1, model_id: 0 }, "BRL", 0, 0);
    assert.equal(itemWithoutVariation.variationId, null);

    const catalogItem = internal.mapItem({}, []);
    assert.equal(catalogItem.externalId, "");
    assert.equal(catalogItem.title, "Produto Shopee");
    assert.equal(catalogItem.availableQty, 0);
  });

  it("cobre paginação combinada após offset e página já preenchida", async () => {
    const internal = createService().service as any;
    const calls: Array<{ status: string; offset: number }> = [];
    internal.getItemListPage = async (
      _token: string,
      _seller: string,
      status: string,
      offset: number,
    ) => {
      calls.push({ status, offset });
      if (status === "NORMAL") {
        return offset === 0
          ? { itemIds: ["seed"], total: 2, limit: 100 }
          : { itemIds: ["after-offset"], total: 2, limit: 100 };
      }
      return {
        itemIds: Array.from({ length: 100 }, (_, index) => `${status}-${index}`),
        total: 100,
        limit: 100,
      };
    };

    const page = await internal.searchCombinedItemsPage("token", "shop", 1, "account");
    assert.equal(page.itemIds[0], "after-offset");
    assert.equal(page.itemIds.length, 100);
    assert.equal(calls.some((call) => call.offset === 1), true);
  });

  it("normaliza respostas vazias das leituras internas", async () => {
    const internal = createService({ proxy: () => ({}) }).service as any;
    assert.deepEqual(
      await internal.getOrderDetails("token", "shop", "account", ["ORDER"]),
      [],
    );
    assert.equal(
      await internal.getEscrowDetailSafe("token", "shop", "account", "ORDER"),
      null,
    );
    assert.deepEqual(
      await internal.getModelList("token", "shop", "account", {}),
      [],
    );
  });
});
