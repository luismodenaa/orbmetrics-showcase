import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import axios from "axios";
import { MercadoLivreApiService } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre-api.service";
import { MlRateLimitError } from "@orbmetrics/core";

type RequestRecord = {
  method: "get" | "post" | "put" | "delete";
  url: string;
  body?: unknown;
  config?: Record<string, unknown>;
  context?: { requestName?: string; marketplaceAccountId?: string };
};

type ProxyHandler = (
  request: RequestRecord,
) => unknown | Promise<unknown>;

type ServiceOptions = {
  proxy?: ProxyHandler;
  account?: Record<string, unknown> | null;
  accounts?: Record<string, (...args: any[]) => unknown>;
  oauth?: Record<string, (...args: any[]) => unknown>;
  cache?: Record<string, (...args: any[]) => unknown>;
};

function createService(options: ServiceOptions = {}) {
  const requests: RequestRecord[] = [];
  const throttles: Array<{ accountId: string; endpoint: string }> = [];
  const cacheWrites: Array<{ key: string; value: unknown; ttl: number }> = [];
  const defaultAccount = options.account === undefined
    ? {
        id: "account-1",
        externalId: "seller-1",
        isActive: true,
        accessToken: "healthy-token",
        refreshToken: "refresh-token",
        tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      }
    : options.account;
  const accounts = {
    findById: async () => defaultAccount,
    tryClaimTokenRefresh: async () => true,
    releaseStaleTokenRefreshClaim: async () => false,
    resetStuckTokenRefreshes: async () => 0,
    update: async () => undefined,
    ...options.accounts,
  };
  const oauth = {
    refreshAccessToken: async () => ({
      accessToken: "refreshed-token",
      refreshToken: "refreshed-refresh-token",
      expiresIn: 3600,
    }),
    ...options.oauth,
  };
  const limiter = {
    throttle: async (accountId: string, endpoint: string) => {
      throttles.push({ accountId, endpoint });
    },
  };
  const cache = {
    get: async () => null,
    set: async (key: string, value: unknown, ttl: number) => {
      cacheWrites.push({ key, value, ttl });
    },
    ...options.cache,
  };
  const invoke = async (request: RequestRecord) => {
    requests.push(request);
    return { data: options.proxy ? await options.proxy(request) : {} };
  };
  const proxy = {
    get: async (
      url: string,
      config: Record<string, unknown>,
      context: RequestRecord["context"],
    ) => invoke({ method: "get", url, config, context }),
    post: async (
      url: string,
      body: unknown,
      config: Record<string, unknown>,
      context: RequestRecord["context"],
    ) => invoke({ method: "post", url, body, config, context }),
    put: async (
      url: string,
      body: unknown,
      config: Record<string, unknown>,
      context: RequestRecord["context"],
    ) => invoke({ method: "put", url, body, config, context }),
    delete: async (
      url: string,
      config: Record<string, unknown>,
      context: RequestRecord["context"],
    ) => invoke({ method: "delete", url, config, context }),
  };

  return {
    accounts,
    cacheWrites,
    requests,
    throttles,
    service: new MercadoLivreApiService(
      accounts as never,
      oauth as never,
      limiter as never,
      cache as never,
      proxy as never,
    ),
  };
}

function axiosError(status: number, data: unknown, message = "provider error") {
  return Object.assign(new Error(message), {
    isAxiosError: true,
    response: { status, data, headers: {} },
  });
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

const baseOrder = {
  id: 10,
  buyer: { id: 20, nickname: "buyer" },
  status: "paid",
  total_amount: 129.9,
  taxes_amount: 2.5,
  shipping_cost: 0,
  shipping: { id: 30 },
  currency_id: "BRL",
  order_items: [
    {
      item: {
        id: "MLB1",
        title: "Produto",
        category_id: "CAT",
        variation_id: 99,
        seller_sku: "SKU-1",
      },
      quantity: 2,
      unit_price: 60,
      full_unit_price: 65,
      sale_fee: 10,
    },
  ],
  date_created: "2026-08-01T10:00:00.000-03:00",
  date_closed: "2026-08-01T10:05:00.000-03:00",
  date_last_updated: "2026-08-01T10:06:00.000-03:00",
};

const baseItem = {
  id: "MLB1",
  title: "Produto",
  price: 99.9,
  currency_id: "BRL",
  status: "active",
  thumbnail: "https://img.test/1.jpg",
  category_id: "CAT",
  permalink: "https://item.test/MLB1",
  available_quantity: 8,
  sold_quantity: 2,
  health: 0.9,
  attributes: [
    { id: "SELLER_SKU", value_name: "SKU-ROOT" },
    { id: "PACKAGE_HEIGHT", value_name: "10 cm" },
    { id: "PACKAGE_WEIGHT", value_struct: { number: 1.5, unit: "kg" } },
  ],
  variations: [
    {
      id: 7,
      attributes: [{ id: "SELLER_SKU", value_name: "SKU-VAR" }],
      attribute_combinations: [
        { id: "COLOR", name: "Cor", value_id: "red", value_name: "Vermelho" },
      ],
      available_quantity: 3,
      sold_quantity: 1,
      price: 109.9,
      picture_ids: ["pic-1"],
      inventory_id: "inventory-1",
      user_product_id: "product-1",
    },
  ],
};

describe("MercadoLivreApiService", () => {
  it("limpa claims de refresh presos ao iniciar e propaga falha do repository", async () => {
    let staleBefore: Date | undefined;
    const healthy = createService({
      accounts: {
        resetStuckTokenRefreshes: async (value: Date) => {
          staleBefore = value;
          return 2;
        },
      },
    });

    await healthy.service.onModuleInit();
    assert.equal(staleBefore instanceof Date, true);
    assert.equal(staleBefore!.getTime() < Date.now(), true);

    const failure = new Error("database unavailable");
    const broken = createService({
      accounts: { resetStuckTokenRefreshes: async () => Promise.reject(failure) },
    });
    await assert.rejects(broken.service.onModuleInit(), (error) => error === failure);
  });

  it("retorna token saudável sem iniciar refresh", async () => {
    let claimed = false;
    const { service } = createService({
      accounts: {
        tryClaimTokenRefresh: async () => {
          claimed = true;
          return true;
        },
      },
    });

    assert.equal(await service.getValidToken("account-1"), "healthy-token");
    assert.equal(claimed, false);
  });

  it("recusa conta ausente ou inativa", async () => {
    for (const account of [null, { isActive: false }]) {
      const { service } = createService({ account });
      await assert.rejects(service.getValidToken("account-1"), (error) => {
        assert.equal(statusOf(error), 401);
        return true;
      });
    }
  });

  it("coordena refresh e persiste novos tokens", async () => {
    const updates: Array<[string, Record<string, unknown>]> = [];
    const { service } = createService({
      account: {
        id: "account-1",
        isActive: true,
        accessToken: "expired-token",
        refreshToken: "old-refresh",
        tokenExpiresAt: new Date(Date.now() + 1_000),
      },
      accounts: {
        update: async (id: string, data: Record<string, unknown>) => {
          updates.push([id, data]);
        },
      },
    });

    assert.equal(await service.getValidToken("account-1"), "refreshed-token");
    assert.equal(updates[0]![0], "account-1");
    assert.deepEqual(
      {
        accessToken: updates[0]![1].accessToken,
        refreshToken: updates[0]![1].refreshToken,
        isRefreshing: updates[0]![1].isRefreshing,
        tokenStatus: updates[0]![1].tokenStatus,
      },
      {
        accessToken: "refreshed-token",
        refreshToken: "refreshed-refresh-token",
        isRefreshing: false,
        tokenStatus: "healthy",
      },
    );
  });

  it("invalida conta quando o provider revoga o refresh token", async () => {
    let update: Record<string, unknown> | undefined;
    const { service } = createService({
      account: {
        id: "account-1",
        isActive: true,
        accessToken: "expired-token",
        refreshToken: "old-refresh",
        tokenExpiresAt: new Date(Date.now() + 1_000),
      },
      accounts: {
        update: async (_id: string, data: Record<string, unknown>) => {
          update = data;
        },
      },
      oauth: {
        refreshAccessToken: async () => {
          throw axiosError(400, { error: "invalid_grant" });
        },
      },
    });

    await assert.rejects(service.getValidToken("account-1"), (error) => {
      assert.equal(statusOf(error), 401);
      return true;
    });
    assert.deepEqual(update, {
      isRefreshing: false,
      isActive: false,
      tokenStatus: "invalid",
    });
  });

  it("normaliza seller e preserva a identidade estável da conta", async () => {
    const { service, requests } = createService({
      proxy: () => ({
        id: 123,
        nickname: "Loja",
        email: "seller@example.test",
        seller_reputation: {
          level_id: "5_green",
          power_seller_status: "platinum",
          transactions: {
            ratings: { positive: 0.98, negative: 0.01, neutral: 0.01 },
            total: 100,
            completed: 95,
            canceled: 5,
          },
          metrics: {
            claims: { rate: 0.01 },
            delayed_handling_time: { rate: 0.02 },
            cancellations: { rate: 0.03 },
            sales: { completed: 42 },
          },
        },
      }),
    });

    const seller = await service.getSellerInfo("secret-token", "account-1");
    assert.equal(seller.externalId, "123");
    assert.equal(seller.reputation?.level, "5_green");
    assert.equal(seller.reputation?.totalTransactions, 100);
    assert.equal(requests[0]!.context?.marketplaceAccountId, "account-1");
  });

  it("traduz erro do seller e não expõe resposta inválida", async () => {
    const { service } = createService({
      proxy: () => {
        throw axiosError(502, { message: "seller indisponível" });
      },
    });
    await assert.rejects(service.getSellerInfo("token", "account-1"), (error) => {
      assert.equal(statusOf(error), 502);
      assert.match((error as Error).message, /seller indisponível/);
      return true;
    });
  });

  it("pagina pedidos, normaliza datas e isola registro inválido", async () => {
    let page = 0;
    const { service, throttles } = createService({
      proxy: ({ context }) => {
        assert.equal(context?.requestName, "getOrders");
        page += 1;
        return {
          paging: { total: 51 },
          results:
            page === 1
              ? [baseOrder, { ...baseOrder, id: 11, date_created: "" }]
              : [{ ...baseOrder, id: 12 }],
        };
      },
    });

    const result = await service.getOrdersDetailed("token", {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
      dateTo: new Date("2026-08-02T00:00:00.000Z"),
    });
    assert.deepEqual(result.rows.map((row) => row.externalId), ["10", "12"]);
    assert.equal(result.rows[0]!.dateCreated instanceof Date, true);
    assert.equal(result.rows[0]!.orderItems[0]!.sellerSku, "SKU-1");
    assert.deepEqual(result.failures.map((failure) => failure.externalId), ["11"]);
    assert.equal(throttles.every((entry) => entry.accountId === "account-1"), true);
    assert.equal((await service.getOrders("token", {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00.000Z"),
    })).length > 0, true);
  });

  it("normaliza claim, pesquisa apenas seller respondent e trata returns ausentes", async () => {
    const { service } = createService({
      proxy: ({ url }) => {
        if (url.endsWith("/claims/claim-1")) {
          return {
            id: "claim-1",
            resource_id: "10",
            type: "mediations",
            stage: "claim",
            status: "opened",
            reason_id: "reason",
            date_created: "2026-08-01T10:00:00Z",
            last_updated: "2026-08-01T11:00:00Z",
            players: [{ user_id: 1, role: "respondent" }],
          };
        }
        if (url.endsWith("/claims/search")) {
          return {
            data: [
              { id: "kept", players: [{ user_id: 1, role: "respondent" }] },
              { id: "ignored", players: [{ user_id: 2, role: "respondent" }] },
            ],
            paging: { total: 2, limit: 100, offset: 0 },
          };
        }
        throw axiosError(404, { message: "returns not found" });
      },
    });

    const claim = await service.getPostPurchaseClaim("token", "claim-1", "account-1");
    assert.equal(claim.externalClaimId, "claim-1");
    const page = await service.searchPostPurchaseClaims(
      "token",
      {
        sellerId: "1",
        dateFrom: new Date("2026-08-01T00:00:00Z"),
        dateTo: new Date("2026-08-02T00:00:00Z"),
      },
      "account-1",
    );
    assert.deepEqual(page.claims.map((row) => row.externalClaimId), ["kept"]);
    assert.deepEqual(
      await service.getPostPurchaseClaimReturns("token", "claim-1", "account-1"),
      [],
    );
  });

  it("descobre catálogo paginado e normaliza multiget, SKU, variações e pacote", async () => {
    const { service, throttles, requests } = createService({
      proxy: ({ context, config }) => {
        if (context?.requestName?.startsWith("searchItemsPage")) {
          const offset = (config?.params as { offset?: number }).offset ?? 0;
          return {
            results: offset === 0 ? ["MLB1"] : ["MLB2"],
            paging: { total: 101 },
          };
        }
        if (context?.requestName === "getItemsBatch") {
          return [
            { id: "MLB2", status_code: 404, body: { message: "not found" } },
            { id: "MLB1", status_code: 200, body: baseItem },
            { id: "MLB3", status_code: 404 },
          ];
        }
        return {};
      },
    });

    const discovery = await service.discoverAllItemIds(
      "token",
      "seller-1",
      "account-1",
    );
    assert.deepEqual(discovery, {
      itemIds: ["MLB1", "MLB2"],
      total: 101,
      usedScan: false,
    });
    const batch = await service.getItemsBatchDetailed(
      "token",
      ["MLB1", "MLB2", "MLB3"],
      "account-1",
    );
    const request = requests.find((row) => row.context?.requestName === "getItemsBatch")!;
    assert.match(request.url, /\/items\/bulk$/);
    assert.deepEqual(request.config?.params, { ids: "MLB1,MLB2,MLB3" });
    assert.equal((request.config?.headers as { Authorization?: string })?.Authorization, "Bearer token");
    assert.equal(batch.rows[0]!.sku, "SKU-ROOT");
    assert.equal(batch.rows[0]!.variations[0]!.sku, "SKU-VAR");
    assert.equal(batch.rows[0]!.listingPackage?.heightMm, 100);
    assert.equal(batch.rows[0]!.listingPackage?.weightGrams, 1500);
    assert.deepEqual(batch.failures.map((row) => row.externalId), ["MLB2", "MLB3"]);
    assert.equal(throttles.every((entry) => entry.accountId === "account-1"), true);
  });

  it("rejeita lote incompleto ou ambíguo antes de retornar itens", async () => {
    const good = {id:"MLB1", status_code:200, body:baseItem};
    const badCases: unknown[] = [
      [good], [], [good, {status_code:404}], [good, {id:"MLB2",status_code:200}],
      [good, {id:"MLB2",status_code:200,body:{...baseItem,id:"other"}}],
      [good, {id:"MLB2",status_code:"404"}], [good, {id:"MLB2"}],
      [good, {id:"MLB2",status_code:700}],
      [good, {id:"MLB2",status_code:404}, {id:"MLB2",status_code:500}],
      [good, {id:"MLB2",status_code:200}, {id:"MLB2",status_code:404}],
      [good, {id:"stranger",status_code:404}, {id:"MLB2",status_code:404}],
      {},
    ];
    for (const response of badCases) {
      const { service } = createService({proxy: () => response});
      await assert.rejects(service.getItemsBatchDetailed("token",["MLB1","MLB2"],"account-1"), /Resposta inválida/);
    }
  });
  it("aceita 404 explícito e correlaciona fora de ordem", async () => {
    const { service } = createService({proxy: () => [{id:"MLB2",status_code:404},{id:"MLB1",status_code:200,body:baseItem}]});
    const result = await service.getItemsBatchDetailed("token",["MLB1","MLB2"],"account-1");
    assert.deepEqual(result.rows.map(row => row.externalId),["MLB1"]);
    assert.deepEqual(result.failures.map(row => [row.externalId,row.statusCode]),[["MLB2",404]]);
  });
  it("preserva 404, 429 e 5xx explícitos como falhas individuais válidas", async () => {
    const { service } = createService({proxy: () => [
      {id:"MLB1",status_code:200,body:baseItem},
      {id:"MLB2",status_code:404,body:{message:"not found"}},
      {id:"MLB3",status_code:429,body:{message:"too many requests"}},
      {id:"MLB4",status_code:503,body:{message:"temporarily unavailable"}},
    ]});
    const result = await service.getItemsBatchDetailed(
      "token",
      ["MLB1","MLB2","MLB3","MLB4"],
      "account-1",
    );
    assert.deepEqual(result.rows.map(row => row.externalId),["MLB1"]);
    assert.deepEqual(
      result.failures.map(({externalId,statusCode,retryable}) => [externalId,statusCode,retryable]),
      [["MLB2",404,false],["MLB3",429,true],["MLB4",503,true]],
    );
  });
  it("getItems rejeita lote incompleto e não fabrica item para 404 explícito", async () => {
    let complete = false;
    const { service } = createService({proxy: ({context}) => context?.requestName?.startsWith("searchItemsPage")
      ? { results:["MLB1","MLB2"], paging:{total:2,limit:50,offset:0} }
      : complete ? [{id:"MLB1",status_code:200,body:baseItem},{id:"MLB2",status_code:404}] : [{id:"MLB1",status_code:200,body:baseItem}] });
    await assert.rejects(service.getItems("token","seller-1","account-1"), /Resposta inválida/);
    complete = true;
    assert.deepEqual((await service.getItems("token","seller-1","account-1")).map(item => item.externalId),["MLB1"]);
  });
  it("bulk propaga falha HTTP global sem avançar para lista vazia", async () => {
    const error = new axios.AxiosError("provider 403");
    error.response = { status: 403, statusText: "Forbidden", data: { message: "ResourceDeprecated" }, headers: {}, config: { headers: new axios.AxiosHeaders() } };
    const { service } = createService({proxy: () => { throw error; }});
    await assert.rejects(service.getItemsBatchDetailed("token",["MLB1"],"account-1"), value => value === error);
  });

  it("usa scan acima de mil itens e encerra no lote vazio", async () => {
    let scanCalls = 0;
    const { service } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "searchItemsPage:last_updated_desc") {
          return { results: ["seed"], paging: { total: 1001 } };
        }
        scanCalls += 1;
        return scanCalls === 1
          ? { results: ["MLB1", "MLB2"], scroll_id: "scroll-1" }
          : { results: [], scroll_id: "scroll-1" };
      },
    });

    const result = await service.discoverAllItemIds(
      "token",
      "seller-1",
      "account-1",
    );
    assert.deepEqual(result, {
      itemIds: ["MLB1", "MLB2"],
      total: 2,
      usedScan: true,
    });
    assert.equal(scanCalls, 2);
  });

  it("normaliza visitas e ignora pontos sem data", async () => {
    const { service } = createService({
      proxy: ({ url }) => ({
        ...(url.includes("items_visits") ? {} : { item_id: url.includes("MLB1") ? "MLB1" : "MLB2" }),
        results: [
          { date: "2026-08-01", total: 5 },
          { date: null, total: 99 },
        ],
      }),
    });

    const itemRows = await service.getItemVisitsTimeWindow(
      "token",
      ["MLB1", "MLB2"],
      { last: 7, unit: "day", ending: "2026-08-01" },
      "account-1",
    );
    assert.equal(itemRows.length, 2);
    assert.equal(itemRows[0]!.results[0]!.visits, 5);
    const accountRows = await service.getAccountVisitsTimeWindow(
      "token",
      "seller-1",
      { last: 7, unit: "day" },
      "account-1",
    );
    assert.equal(accountRows.results.length, 1);
  });

  it("reconhece dias sem visita apenas quando a janela e o total do ML conferem", async () => {
    const responses: Record<string, unknown> = {
      MLB1: { item_id: "MLB1", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 3, results: [{ date: "2026-10-15", total: 3 }] },
      MLB2: { item_id: "MLB2", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 0, results: [] },
      MLB3: { item_id: "MLB3", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 4, results: [{ date: "2026-10-15", total: 3 }] },
      MLB4: { item_id: "MLB4", date_from: "2026-10-15", date_to: "2026-10-18", total_visits: 0, results: [] },
      MLB5: { item_id: "MLB5", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 6, results: [{ date: "2026-10-15", total: 3 }, { date: "2026-10-15", total: 3 }] },
      MLB6: { item_id: "MLB6", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 0, results: [{ date: "2026-02-30", total: 0 }] },
      MLB7: { item_id: "MLB7", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 2, results: [{ date: "2026-10-18", total: 2 }] },
      MLB8: { item_id: "MLB8", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 0 },
      MLB9: { item_id: "MLB9", date_from: "2026-10-14", date_to: "2026-10-18", results: [] },
      MLB10: { item_id: "MLB10", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 0, results: [{ date: "2026-10-15" }] },
      MLB11: { item_id: "MLB11", date_from: "2026-10-14", date_to: "2026-10-18", total_visits: 0, results: [null] },
    };
    const { service } = createService({ proxy: ({ url }) => responses[url.match(/items\/(MLB\d+)\/visits/)?.[1] ?? ""] });
    const rows = await service.getItemVisitsTimeWindow("token", Object.keys(responses), { last: 4, unit: "day", ending: "2026-10-18" }, "account-1");
    assert.deepEqual(rows[0]?.results.map((point) => [point.date.toISOString().slice(0, 10), point.visits]), [
      ["2026-10-15", 3], ["2026-10-14", 0], ["2026-10-16", 0], ["2026-10-17", 0],
    ]);
    assert.deepEqual(rows[1]?.results.map((point) => point.visits), [0, 0, 0, 0]);
    assert.equal(rows[2]?.results.length, 1);
    assert.equal(rows[3]?.results.length, 0);
    assert.equal(rows[4]?.results.length, 0);
    assert.equal(rows[5]?.results.length, 0);
    assert.deepEqual(rows[6]?.results.map((point) => [point.date.toISOString().slice(0, 10), point.visits]), [
      ["2026-10-18", 2], ["2026-10-14", 0], ["2026-10-15", 0], ["2026-10-16", 0], ["2026-10-17", 0],
    ]);
    assert.equal(rows[7]?.results.length, 0);
    assert.equal(rows[8]?.results.length, 0);
    assert.equal(rows[9]?.results.length, 0);
    assert.equal(rows[10]?.results.length, 0);
    const withoutEnding = await service.getItemVisitsTimeWindow("token", ["MLB1"], { last: 4, unit: "day" }, "account-1");
    assert.equal(withoutEnding[0]?.results.length, 1);
    const invalidEnding = await service.getItemVisitsTimeWindow("token", ["MLB1"], { last: 4, unit: "day", ending: "invalid" }, "account-1");
    assert.equal(invalidEnding[0]?.results.length, 1);
    const invalidLength = await service.getItemVisitsTimeWindow("token", ["MLB1"], { last: 0, unit: "day", ending: "2026-10-18" }, "account-1");
    assert.equal(invalidLength[0]?.results.length, 1);
  });

  it("completa respostas esparsas reais com timestamps e concilia o ponto em ending", async () => {
    const payload = {
      item_id: "MLB1",
      date_from: "2026-11-04T00:00:00-04:00",
      date_to: "2026-11-10T00:00:00-04:00",
      results: [
        { date: "2026-11-05T00:00:00Z", total: 1 },
        { date: "2026-11-09T00:00:00Z", total: 2 },
        { date: "2026-11-10T00:00:00Z", total: 4 },
        { date: "2026-11-06T00:00:00Z", total: 3 },
        { date: "2026-11-08T00:00:00Z", total: 3 },
        { date: "2026-11-07T00:00:00Z", total: 3 },
      ],
    };
    let response: unknown = { ...payload, total_visits: 16 };
    const { service } = createService({ proxy: () => response });
    const read = async () => (await service.getItemVisitsTimeWindow(
      "token", ["MLB1"], { last: 6, unit: "day", ending: "2026-11-10" }, "account-1",
    ))[0]?.results;
    assert.deepEqual((await read())?.slice(-1), [{ date: new Date("2026-11-04T00:00:00Z"), visits: 0 }]);
    response = { ...payload, total_visits: 12 };
    assert.equal((await read())?.length, 6);
    response = { ...payload, item_id: "MLB2", total_visits: 16 };
    assert.equal(await read(), undefined);
    response = { ...payload, results: {}, total_visits: 0 };
    assert.deepEqual(await read(), []);
    response = { ...payload, results: [{ date: "2026-11-03T00:00:00Z", total: 2 }], total_visits: 2 };
    assert.equal((await read())?.length, 1);
    response = { ...payload, results: [{ date: "2026-11-05", total: 2 }, { date: "2026-11-05T00:00:00.000Z", total: 2 }], total_visits: 4 };
    assert.deepEqual(await read(), []);
  });

  it("usa cache do pedido, hidrata datas e persiste estado terminal", async () => {
    const cached = {
      externalId: "cached",
      marketplace: "MERCADO_LIVRE",
      status: "paid",
      totalAmount: 10,
      taxesAmount: 0,
      shippingCost: 0,
      currencyId: "BRL",
      orderItems: [],
      dateCreated: "2026-08-01T13:00:00.000Z",
      dateClosed: null,
      dateLastUpdated: "2026-08-01T13:05:00.000Z",
    };
    const cacheHit = createService({ cache: { get: async () => cached } });
    const hit = await cacheHit.service.getSingleOrder("token", "cached", "account-1");
    assert.equal(hit.externalId, "cached");
    assert.equal(hit.dateCreated instanceof Date, true);
    assert.equal(cacheHit.requests.length, 0);

    const miss = createService({
      proxy: () => ({ ...baseOrder, status: "delivered" }),
    });
    const order = await miss.service.getSingleOrder("token", "10", "account-1");
    assert.equal(order.shippingId, "30");
    assert.equal(miss.cacheWrites.some((write) => write.ttl === 86400 * 365), true);
  });

  it("normaliza evidência logística e escolhe o custo do seller da conta", async () => {
    const { service, requests } = createService({
      proxy: ({ context }) => {
        if (context?.requestName?.startsWith("getShipmentDetails")) {
          return {
            id: 30,
            status: "delivered",
            substatus: "ready_to_pickup",
            date_created: "2026-08-01T10:00:00Z",
            last_updated: "2026-08-02T10:00:00Z",
            logistic: { mode: "me2", type: "cross_docking", direction: "forward" },
            dimensions: { height: 10, width: 20, length: 30, weight: 500 },
          };
        }
        if (context?.requestName?.startsWith("getShipmentOrders")) {
          return [
            { item_id: "MLB1", order_id: "10", variation_id: 7, seller_id: "seller-1", requested_quantity: 2 },
            { item_id: null, order_id: "11", seller_id: "seller-1" },
          ];
        }
        return {
          gross_amount: 20.5,
          receiver: { cost: 4.25 },
          senders: [
            {
              user_id: "seller-1",
              cost: 16.25,
              discounts: [{ type: "loyalty", rate: 0.1, promoted_amount: 2.5 }],
            },
          ],
        };
      },
    });

    const evidence = await service.getShipmentEvidence("account-1", "30");
    assert.equal(evidence.shipmentExternalId, "30");
    assert.equal(evidence.sellerCostCents, 1625);
    assert.equal(evidence.receiverCostCents, 425);
    assert.equal(evidence.sellerCostAuthoritative, true);
    assert.equal(evidence.items.length, 1);
    assert.equal(evidence.items[0]!.dimensions, null);
    assert.equal(evidence.sellerDiscounts[0]!.promotedAmountCents, 250);
    assert.equal(requests.every((request) => request.context?.marketplaceAccountId === "account-1"), true);
  });

  it("usa as orders do shipment após a remoção de order_id dos itens", async () => {
    const { service, requests, throttles } = createService({
      proxy: ({ context }) => {
        if (context?.requestName?.startsWith("getShipmentDetails")) {
          return { id: 30, dimensions: { height: 10, width: 20, length: 30, weight: 500 } };
        }
        if (context?.requestName?.startsWith("getShipmentItems")) {
          return [{ item_id: "MLB1", variation_id: 7, quantity: 2 }];
        }
        if (context?.requestName?.startsWith("getShipmentOrders")) {
          return [
            { order_id: "10", item_id: "MLB1", variation_id: 7, seller_id: "seller-1", requested_quantity: 2 },
            { order_id: "11", item_id: "MLB2", variation_id: null, seller_id: "other-seller", requested_quantity: 1 },
          ];
        }
        return { senders: [{ user_id: "seller-1", cost: 12.5 }] };
      },
    });

    const evidence = await service.getShipmentEvidence("account-1", "30");
    assert.deepEqual(evidence.items, [
      {
        externalItemId: "MLB1",
        variationId: "7",
        quantity: 2,
        orderExternalId: "10",
        dimensions: null,
      },
    ]);
    const ordersRequest = requests.find((request) =>
      request.context?.requestName?.startsWith("getShipmentOrders"),
    );
    assert.equal(ordersRequest?.url.endsWith("/shipments/30/orders"), true);
    assert.deepEqual((ordersRequest?.config?.headers as Record<string, string>), {
      Authorization: "Bearer healthy-token",
      "x-format-new": "true",
      "X-New-Domain": "true",
    });
    assert.equal(requests.some((request) => request.url.endsWith("/items")), false);
    assert.deepEqual(throttles, [
      { accountId: "account-1", endpoint: "shipments" },
      { accountId: "account-1", endpoint: "shipments" },
      { accountId: "account-1", endpoint: "shipments" },
    ]);
  });

  it("busca custos sequencialmente e converte falha permanente em zero", async () => {
    const { service, requests } = createService({
      proxy: ({ url }) => {
        if (url.includes("bad")) throw axiosError(404, { message: "not found" });
        if (!url.endsWith("/costs")) {
          return {
            destination: {
              shipping_address: {
                state: { id: url.includes("one") ? "BR-SP" : "BR-RJ" },
              },
            },
          };
        }
        return { senders: [{ cost: url.includes("one") ? 1.5 : 2.5 }] };
      },
    });

    assert.equal(await service.getShipmentCost("token", "bad", "account-1"), 0);
    const costs = await service.getShipmentCostBatch(
      "token",
      ["one", "two"],
      "account-1",
    );
    assert.deepEqual([...costs], [
      ["one", { cost: 1.5, destinationStateCode: "SP" }],
      ["two", { cost: 2.5, destinationStateCode: "RJ" }],
    ]);
    assert.deepEqual(
      requests.filter((request) => request.url.includes("/costs")).map((request) => {
        const parts = request.url.split("/");
        return parts[parts.length - 2];
      }),
      ["bad", "one", "two"],
    );
  });

  it("prioriza a UF do formato novo e mantém compatibilidade com o formato legado", async () => {
    const { service } = createService({
      proxy: ({ url }) => {
        if (url.includes("new-format")) {
          return {
            destination: {
              shipping_address: { state: { id: "BR-MG" } },
            },
            receiver_address: { state: { id: "BR-SP" } },
          };
        }
        return {
          receiver_address: { state: { name: "Rio Grande do Sul" } },
        };
      },
    });

    assert.equal(
      await service.getShipmentDestinationStateCode(
        "token",
        "new-format",
        "account-1",
      ),
      "MG",
    );
    assert.equal(
      await service.getShipmentDestinationStateCode(
        "token",
        "legacy-format",
        "account-1",
      ),
      "RS",
    );
  });

  it("preserva o custo quando a UF de destino não está disponível", async () => {
    const { service } = createService({
      proxy: ({ url }) => {
        if (url.endsWith("/costs")) {
          return { senders: [{ cost: 12.5 }] };
        }
        throw axiosError(404, { message: "shipment destination unavailable" });
      },
    });

    const costs = await service.getShipmentCostBatch(
      "token",
      ["shipment-1"],
      "account-1",
    );

    assert.deepEqual(costs.get("shipment-1"), {
      cost: 12.5,
      destinationStateCode: null,
    });
  });

  it("preserva as categorias de retry e autenticação ao buscar a UF", async () => {
    const { service } = createService();
    const mutableService = service as unknown as {
      withRetry: () => Promise<never>;
    };

    mutableService.withRetry = async () => {
      throw axiosError(503, { message: "temporarily unavailable" });
    };
    await assert.rejects(
      service.getShipmentDestinationStateCode("token", "one", "account-1"),
      (error) => statusOf(error) === 502,
    );

    mutableService.withRetry = async () => {
      throw axiosError(401, { message: "invalid token" });
    };
    await assert.rejects(
      service.getShipmentDestinationStateCode("token", "one", "account-1"),
      (error) => statusOf(error) === 401,
    );

    mutableService.withRetry = async () => {
      throw axiosError(404, "not found", "");
    };
    assert.equal(
      await service.getShipmentDestinationStateCode(
        "token",
        "one",
        "account-1",
      ),
      null,
    );

    mutableService.withRetry = async () => {
      throw Object.assign(new Error("provider contract"), { code: "EINVALID" });
    };
    assert.equal(
      await service.getShipmentDestinationStateCode(
        "token",
        "one",
        "account-1",
      ),
      null,
    );

    mutableService.withRetry = async () => {
      throw new MlRateLimitError("shipments");
    };
    await assert.rejects(
      service.getShipmentDestinationStateCode("token", "one", "account-1"),
      (error) => (error as Error).name === "MlRateLimitError",
    );
  });

  it("normaliza item único e exige marketplaceAccountId", async () => {
    const { service, throttles } = createService({ proxy: () => baseItem });
    const item = await service.getSingleItem("token", "MLB1", "account-1");
    assert.equal(item.externalId, "MLB1");
    assert.equal(item.listingPackage?.heightMm, 100);
    assert.deepEqual(throttles, [{ accountId: "account-1", endpoint: "items_multiget" }]);

    await assert.rejects(service.getSingleItem("token", "MLB1"), (error) => {
      assert.equal(statusOf(error), 503);
      return true;
    });
  });

  it("normaliza advertiser e métricas diárias agregadas", async () => {
    const { service } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getAdvertiserId") {
          return { advertisers: [{ advertiser_id: 321, site_id: "MLA" }] };
        }
        return {
          paging: { total: 3, offset: 0, limit: 100 },
          results: [
            { date: "2026-08-01", cost: 10, clicks: 5, prints: 100, direct_amount: 40, total_amount: 50 },
            { date: "2026-08-01", cost: 5, clicks: 5, prints: 100, indirect_amount: 10, total_amount: 25 },
            { date: "2026-08-02", cost: 0, clicks: 0, prints: 0 },
          ],
        };
      },
    });

    assert.deepEqual(await service.getAdvertiserId("token", "account-1"), {
      advertiserId: "321",
      siteId: "MLA",
    });
    const metrics = await service.getAdsDailyMetrics(
      "token",
      "321",
      "MLA",
      {
        sellerId: "seller-1",
        marketplaceAccountId: "account-1",
        dateFrom: new Date("2026-08-01T00:00:00Z"),
        dateTo: new Date("2026-08-02T00:00:00Z"),
      },
      "account-1",
    );
    assert.equal(metrics.length, 2);
    assert.equal(metrics[0]!.cost, 15);
    assert.equal(metrics[0]!.ctr, 0.05);
    assert.equal(metrics[0]!.totalAmount, 75);
    assert.equal(metrics[0]!.acos, 20);
    assert.equal(metrics[0]!.roas, 5);
  });

  it("trata ausência válida de advertiser e campanhas", async () => {
    const notFound = axiosError(404, {
      error_code: "advertiser_campaigns_not_found",
      description: "campaigns not found",
    });
    const { service } = createService({ proxy: () => Promise.reject(notFound) });
    assert.equal(await service.getAdvertiserId("token", "account-1"), null);
    assert.deepEqual(
      await service.getAdsCampaignList("token", "321", "MLB", "account-1"),
      [],
    );
    assert.deepEqual(
      await service.getAdsCampaignAttributes("token", "321", "MLB", "account-1"),
      new Map(),
    );
  });

  it("pagina campanhas e converte atributos numéricos", async () => {
    let calls = 0;
    const { service } = createService({
      proxy: ({ context }) => {
        calls += 1;
        if (context?.requestName === "getAdsCampaignList") {
          return {
            paging: { total: 2 },
            results: [{ id: 1, name: "A" }, { name: "sem id" }],
          };
        }
        return {
          paging: { total: 2 },
          results: [
            { id: 1, strategy: "profitability", budget: "100.5", roas_target: "3" },
            { id: 2 },
          ],
        };
      },
    });

    const campaigns = await service.getAdsCampaignList(
      "token",
      "321",
      "MLB",
      "account-1",
    );
    assert.deepEqual(campaigns.map((campaign) => campaign.id), [1]);
    const attributes = await service.getAdsCampaignAttributes(
      "token",
      "321",
      "MLB",
      "account-1",
    );
    assert.deepEqual(attributes.get("1"), {
      strategy: "profitability",
      budget: 100.5,
      roasTarget: 3,
    });
    assert.deepEqual(attributes.get("2"), {
      strategy: null,
      budget: null,
      roasTarget: null,
    });
    assert.equal(calls, 2);
  });

  it("atualiza SKUs, lê automação e altera preço com token da conta", async () => {
    let pricingPage = 0;
    const { service, requests, throttles } = createService({
      proxy: ({ context, method }) => {
        if (context?.requestName === "listAutomatedPricingItemIds") {
          pricingPage += 1;
          return pricingPage === 1
            ? { items: [" MLB1 ", "", 123], paging: { offset: 0, limit: 1, total: 2 } }
            : { items: ["MLB2"], paging: { offset: 1, limit: 1, total: 2 } };
        }
        if (context?.requestName === "getListingPriceState") {
          return { price: "99.9", tags: ["dynamic_standard_price"], variations: [{ id: 1 }] };
        }
        if (context?.requestName === "updateItemListingPrice" && method === "put") {
          return { price: 109.9 };
        }
        return {};
      },
    });

    await service.updateItemSellerSkus("account-1", "MLB1", {
      variations: [
        { externalVariationId: "7", updateSku: true, sku: " SKU-7 " },
        { externalVariationId: "8", updateSku: false, sku: "ignored" },
      ],
    });
    const skuRequest = requests.find((request) => request.context?.requestName === "updateItemSellerSkus");
    assert.deepEqual(skuRequest?.body, {
      variations: [
        { id: "7", attributes: [{ id: "SELLER_SKU", value_name: "SKU-7" }] },
        { id: "8" },
      ],
    });
    assert.deepEqual(
      [...await service.listAutomatedPricingItemIds("account-1", "seller-1")],
      ["MLB1", "MLB2"],
    );
    assert.deepEqual(await service.getListingPriceState("account-1", "MLB1"), {
      price: 99.9,
      hasPriceAutomation: true,
      hasVariations: true,
    });
    assert.deepEqual(
      await service.updateItemListingPrice("account-1", "MLB1", 109.9),
      { price: 109.9 },
    );
    assert.equal(throttles.every((entry) => entry.accountId === "account-1"), true);
  });

  it("executa contratos de leitura e mutação de promoções", async () => {
    const { service, requests } = createService({
      proxy: ({ context }) => {
        switch (context?.requestName) {
          case "listUserPromotions":
            return { results: [{ id: "promo-1" }], paging: { total: 1 } };
          case "getPromotionDetails":
            return { id: "promo-1", type: "SELLER_CAMPAIGN" };
          case "getPromotionCandidate":
            return { id: "candidate-1", item_id: "MLB1" };
          case "getPromotionOffer":
            return { id: "offer-1", item_id: "MLB1" };
          case "getPromotionItems":
            return { results: [{ id: "MLB1" }], paging: { offset: 0, limit: 50 } };
          case "createSellerCampaign":
          case "updateSellerCampaign":
            return { id: "promo-1", type: "SELLER_CAMPAIGN" };
          case "addItemToPromotion":
          case "updateItemInPromotion":
            return { price: 80, original_price: 100 };
          default:
            return {};
        }
      },
    });

    assert.equal((await service.listUserPromotions("account-1", "seller-1")).results.length, 1);
    assert.equal((await service.getPromotionDetails("account-1", "promo-1", "SELLER_CAMPAIGN")).id, "promo-1");
    assert.equal((await service.getPromotionCandidate("account-1", "candidate-1")).id, "candidate-1");
    assert.equal((await service.getPromotionOffer("account-1", "offer-1")).id, "offer-1");
    assert.equal((await service.getPromotionItems(
      "account-1",
      "promo-1",
      "SELLER_CAMPAIGN",
      { searchAfter: "cursor", statusItem: "active" },
    )).results.length, 1);
    await service.createSellerCampaign("account-1", {
      name: "Campanha",
      start_date: "2026-08-01",
      finish_date: "2026-08-31",
    });
    await service.updateSellerCampaign("account-1", "promo-1", { name: "Nova" });
    await service.deleteSellerCampaign("account-1", "promo-1");
    assert.equal((await service.addItemToPromotion("account-1", "MLB1", {
      promotion_id: "promo-1",
      promotion_type: "SELLER_CAMPAIGN",
      deal_price: 80,
    })).price, 80);
    await service.updateItemInPromotion("account-1", "MLB1", {
      promotion_id: "promo-1",
      promotion_type: "SELLER_CAMPAIGN",
      deal_price: 75,
    });
    await service.removeItemFromPromotion("account-1", "MLB1", {
      promotionId: "promo-1",
      promotionType: "SELLER_CAMPAIGN",
      offerId: "offer-1",
    });
    assert.equal(requests.some((request) => request.method === "post"), true);
    assert.equal(requests.some((request) => request.method === "put"), true);
    assert.equal(requests.some((request) => request.method === "delete"), true);
    assert.equal(requests.every((request) => request.context?.marketplaceAccountId === "account-1"), true);
  });

  it("libera claim após falha transitória de refresh sem invalidar a conta", async () => {
    const failure = new Error("network failure");
    let update: Record<string, unknown> | undefined;
    const { service } = createService({
      account: {
        id: "account-1",
        isActive: true,
        accessToken: "expired-token",
        refreshToken: "old-refresh",
        tokenExpiresAt: new Date(Date.now() + 1_000),
      },
      accounts: {
        update: async (_id: string, data: Record<string, unknown>) => {
          update = data;
        },
      },
      oauth: { refreshAccessToken: async () => Promise.reject(failure) },
    });

    await assert.rejects(service.getValidToken("account-1"), (error) => error === failure);
    assert.deepEqual(update, { isRefreshing: false });
  });

  it("normaliza devoluções e descarta pedidos sem identidade", async () => {
    const { service } = createService({
      proxy: () => ({
        id: "return-1",
        claim_id: "claim-1",
        resource_type: "order",
        resource_id: 10,
        subtype: "return_total",
        status: "closed",
        status_money: "refunded",
        refund_at: "2026-08-02T10:00:00Z",
        date_created: "2026-08-01T10:00:00Z",
        date_closed: "2026-08-02T10:00:00Z",
        last_updated: "2026-08-02T11:00:00Z",
        orders: [
          {
            order_id: 10,
            item_id: "MLB1",
            variation_id: 7,
            context_type: "claim",
            total_quantity: "2",
            return_quantity: "1,5",
          },
          { order_id: "" },
        ],
      }),
    });

    const rows = await service.getPostPurchaseClaimReturns(
      "token",
      "claim-1",
      "account-1",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.orders.length, 1);
    assert.equal(rows[0]!.orders[0]!.returnQuantity, 1.5);
    assert.equal(rows[0]!.dateClosed instanceof Date, true);
  });

  it("mantém retornos vazios de catálogo e visitas sem identidade", async () => {
    const emptyCatalog = createService({
      proxy: () => ({ results: [], paging: { total: 0 } }),
    });
    assert.deepEqual(
      await emptyCatalog.service.getItems("token", "seller-1", "account-1"),
      [],
    );
    assert.deepEqual(
      await emptyCatalog.service.getItemsBatchDetailed("token", [], "account-1"),
      { rows: [], failures: [] },
    );
    assert.deepEqual(
      await emptyCatalog.service.getItemVisitsTimeWindow(
        "token",
        [],
        { last: 1, unit: "day" },
        "account-1",
      ),
      [],
    );

    const missingVisit = createService({ proxy: () => ({ results: [] }) });
    assert.deepEqual(
      await missingVisit.service.getItemVisitsTimeWindow(
        "token",
        ["MLB1"],
        { last: 1, unit: "day" },
        "account-1",
      ),
      [],
    );
  });

  it("aceita contexto logístico conhecido e sinaliza custo não autoritativo", async () => {
    const { service, requests } = createService({
      proxy: ({ context }) => {
        if (context?.requestName?.startsWith("getShipmentDetails")) {
          return { id: "30", dimensions: null };
        }
        return { receiver: {}, senders: [{ user_id: "other", cost: 10 }] };
      },
    });
    const evidence = await service.getShipmentEvidence("account-1", "30", {
      items: [
        {
          externalItemId: "MLB1",
          variationId: null,
          quantity: 1,
          orderExternalId: "10",
          dimensions: null,
        },
      ],
    });
    assert.equal(evidence.sellerCostAuthoritative, false);
    assert.equal(evidence.sellerCostCents, null);
    assert.equal(evidence.grossCostCents, null);
    assert.equal(requests.some((request) => request.url.endsWith("/items")), false);
    assert.equal(requests.some((request) => request.url.endsWith("/orders")), false);
  });

  it("repete falha transitória de shipment e traduz falha de autenticação", async () => {
    let attempts = 0;
    const recovered = createService({
      proxy: () => {
        attempts += 1;
        if (attempts === 1) throw axiosError(503, { message: "temporary" });
        return { senders: [{ cost: 7.5 }] };
      },
    });
    assert.equal(
      await recovered.service.getShipmentCost("token", "30", "account-1"),
      7.5,
    );
    assert.equal(attempts, 2);

    const unauthorized = createService({
      proxy: () => Promise.reject(axiosError(401, { message: "invalid token" })),
    });
    await assert.rejects(
      unauthorized.service.getShipmentCost("token", "30", "account-1"),
      (error) => {
        assert.equal(statusOf(error), 401);
        return true;
      },
    );
  });

  it("aplica defaults e estados vazios de Ads e preço", async () => {
    const { service } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getAdvertiserId") {
          return { advertisers: [{ advertiser_id: 12 }] };
        }
        if (context?.requestName === "getListingPriceState") {
          return { price: null, tags: null, variations: [] };
        }
        return { advertisers: [] };
      },
    });
    assert.deepEqual(await service.getAdvertiserId("token", "account-1"), {
      advertiserId: "12",
      siteId: "MLB",
    });
    assert.deepEqual(await service.getListingPriceState("account-1", "MLB1"), {
      price: 0,
      hasPriceAutomation: false,
      hasVariations: false,
    });
  });

  it("omite promotion_id ao remover oferta DOD", async () => {
    const { service, requests } = createService();
    await service.removeItemFromPromotion("account-1", "MLB1", {
      promotionId: "promo-1",
      promotionType: "DOD",
    });
    const request = requests[0]!;
    const params = request.config?.params as Record<string, unknown>;
    assert.equal(params.promotion_type, "DOD");
    assert.equal("promotion_id" in params, false);
    assert.equal("offer_id" in params, false);
  });

  it("usa token e cache da conta ao buscar descontos do pedido", async () => {
    let cached: unknown = null;
    const { service, requests } = createService({
      proxy: () => ({ coupon: { amount: 12.5 } }),
      cache: {
        get: async () => cached,
        set: async (_key: string, value: unknown) => {
          cached = value;
        },
      },
    });
    assert.deepEqual(await service.getOrderDiscounts("account-1", "10"), {
      orderId: "10",
      raw: { coupon: { amount: 12.5 } },
    });
    assert.deepEqual(await service.getOrderDiscounts("account-1", "10"), {
      orderId: "10",
      raw: { coupon: { amount: 12.5 } },
    });
    assert.equal(requests.length, 1);

    const absent = createService({
      proxy: () => Promise.reject(axiosError(404, { message: "not found" })),
    });
    assert.equal(await absent.service.getOrderDiscounts("account-1", "missing"), null);
  });

  it("normaliza métricas de campanha por search, detalhe e summary", async () => {
    const { service, cacheWrites } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getAdsCampaignMetricsSearchPage") {
          return {
            paging: { total: 2 },
            results: [
              {
                id: 1,
                name: "Campanha A",
                status: "active",
                acos_target: 20,
                strategy: "profitability",
                budget: "100",
                roas_target: 4,
                metrics: {
                  cost: "10",
                  clicks: 5,
                  prints: 100,
                  direct_amount: 30,
                  indirect_amount: 20,
                  total_amount: 50,
                  units_quantity: 2,
                },
              },
              { name: "sem identidade" },
            ],
          };
        }
        if (context?.requestName === "getAdsCampaignMetricsSummary") {
          return {
            paging: { total: 3 },
            metrics_summary: {
              total_cost: "12.5",
              total_clicks: "6",
              total_prints: 120,
              directAmount: 40,
              indirectAmount: 10,
              totalAmount: 50,
            },
          };
        }
        if (context?.requestName === "getAdsCampaignList") {
          return {
            paging: { total: 1 },
            results: [
              {
                id: 1,
                name: "Campanha A",
                status: "active",
                strategy: "profitability",
                budget: 100,
                roas_target: 4,
              },
            ],
          };
        }
        if (context?.requestName === "getAdsCampaignDailyMetrics:1") {
          return {
            results: [
              {
                date: "2026-08-01",
                cost: 5,
                clicks: 2,
                prints: 20,
                cpc: 2.5,
                acos: 10,
                roas: 10,
                cvr: 0.1,
                sov: 0.2,
                direct_amount: 30,
                indirect_amount: 20,
                total_amount: 50,
                units_quantity: 2,
                organic_units_quantity: 1,
                organic_units_amount: 25,
                organic_items_quantity: 1,
                advertising_items_quantity: 1,
              },
            ],
          };
        }
        return {};
      },
    });
    const sameDay = {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00Z"),
      dateTo: new Date("2026-08-01T00:00:00Z"),
    };
    const searchRows = await service.getAdsCampaignMetrics(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
    );
    assert.equal(searchRows.length, 1);
    assert.equal(searchRows[0]!.campaignId, "1");
    assert.equal(searchRows[0]!.ctr, 0.05);
    assert.equal(searchRows[0]!.totalAmount, 50);
    const page = await service.getAdsCampaignMetricsPage(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
      { limit: 25, offset: 0 },
    );
    assert.equal(page.rows.length, 1);
    assert.equal(page.nextOffset, null);
    const summary = await service.getAdsCampaignMetricsSummary(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
    );
    assert.equal(summary.rowCount, 3);
    assert.equal(summary.cost, 12.5);
    assert.equal(summary.clicks, 6);

    const dailyRows = await service.getAdsCampaignMetrics(
      "token",
      "321",
      "MLB",
      { ...sameDay, dateTo: new Date("2026-08-02T00:00:00Z") },
      "account-1",
    );
    assert.equal(dailyRows.length, 1);
    assert.equal(dailyRows[0]!.prints, 20);
    assert.equal(dailyRows[0]!.strategy, "profitability");
    assert.equal(cacheWrites.length, 2);
  });

  it("normaliza métricas de item por search, detalhe e summary", async () => {
    const { service, cacheWrites } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getAdsItemMetricsSearchPage") {
          return {
            paging: { total: 2 },
            results: [
              {
                item_id: "MLB1",
                campaign_id: 1,
                metrics: {
                  cost: "8",
                  clicks: 4,
                  prints: 80,
                  direct_amount: 20,
                  indirect_amount: 10,
                  total_amount: 30,
                },
              },
              { campaign_id: 2 },
            ],
          };
        }
        if (context?.requestName === "getAdsItemMetricsSummary") {
          return {
            paging: { total: 1 },
            results: [{ metrics: { cost: 8, clicks: 4, prints: 80, total_amount: 30 } }],
          };
        }
        if (context?.requestName === "getAdsItemMetrics") {
          return {
            paging: { total: 2 },
            results: [
              { item_id: "MLB1", campaign_id: 1 },
              { item_id: "MLB1", campaign_id: 2 },
            ],
          };
        }
        if (context?.requestName === "getAdsItemDailyMetrics:MLB1") {
          return {
            results: [
              {
                date: "2026-08-01",
                cost: 8,
                clicks: 4,
                prints: 80,
                cpc: 2,
                acos: 20,
                roas: 5,
                cvr: 0.1,
                direct_amount: 20,
                indirect_amount: 10,
                total_amount: 30,
                units_quantity: 2,
                organic_units_quantity: 1,
                organic_units_amount: 15,
                organic_items_quantity: 1,
                advertising_items_quantity: 1,
              },
              { cost: 99 },
            ],
          };
        }
        return {};
      },
    });
    const sameDay = {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00Z"),
      dateTo: new Date("2026-08-01T00:00:00Z"),
    };
    const search = await service.getAdsItemMetrics(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
    );
    assert.equal(search.rows.length, 1);
    assert.equal(search.rows[0]!.externalId, "MLB1");
    assert.equal(search.rows[0]!.ctr, 0.05);
    const page = await service.getAdsItemMetricsPage(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
      { limit: 50 },
    );
    assert.equal(page.rows.length, 1);
    const summary = await service.getAdsItemMetricsSummary(
      "token",
      "321",
      "MLB",
      sameDay,
      "account-1",
    );
    assert.equal(summary.rowCount, 1);
    assert.equal(summary.totalAmount, 30);

    const daily = await service.getAdsItemMetrics(
      "token",
      "321",
      "MLB",
      { ...sameDay, dateTo: new Date("2026-08-02T00:00:00Z") },
      "account-1",
    );
    assert.equal(daily.rows.length, 1);
    assert.equal(daily.rows[0]!.campaignId, "1");
    assert.equal(daily.failures.length, 0);
    const item = await service.getAdsItemMetricsForItem(
      "token",
      "MLB",
      "MLB1",
      sameDay,
      "account-1",
      "1",
    );
    assert.equal(item.rows.length, 1);
    assert.equal(cacheWrites.length, 2);
  });

  it("converte 404 de Product Ads em respostas vazias", async () => {
    const notFound = axiosError(404, {
      error: "not_found",
      message: "error getting ad information for item",
    });
    const { service } = createService({ proxy: () => Promise.reject(notFound) });
    const params = {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00Z"),
      dateTo: new Date("2026-08-01T00:00:00Z"),
    };
    assert.deepEqual(
      await service.getAdsItemMetricsPage(
        "token",
        "321",
        "MLB",
        params,
        "account-1",
      ),
      { rows: [], total: 0, limit: 100, offset: 0, nextOffset: null },
    );
    assert.deepEqual(
      await service.getAdsItemMetricsSummary(
        "token",
        "321",
        "MLB",
        params,
        "account-1",
      ),
      {
        rowCount: 0,
        cost: 0,
        clicks: 0,
        prints: 0,
        directAmount: 0,
        indirectAmount: 0,
        totalAmount: 0,
        unitsQuantity: 0,
        organicUnitsQuantity: 0,
        organicUnitsAmount: 0,
        organicItemsQuantity: 0,
        advertisingItemsQuantity: 0,
      },
    );
    assert.deepEqual(
      await service.getAdsItemMetricsForItem(
        "token",
        "MLB",
        "MLB1",
        params,
        "account-1",
      ),
      { rows: [] },
    );
  });

  it("valida parsers e normalizadores de borda do provider", async () => {
    let cached: unknown = "cached";
    const { service, requests } = createService({ cache: {
      get: async () => cached,
      set: async () => undefined,
    } });
    const internal = service as any;

    assert.equal(internal.withProviderErrorMessage(new Error("old"), "new").message, "new");
    assert.equal(internal.withProviderErrorMessage("plain", "new"), "plain");
    assert.equal(internal.stringifyProviderError("orders", { a: 1 }), '{"a":1}');
    assert.equal(internal.stringifyProviderError("getShipment", null), '{"message":""}');
    assert.equal(internal.stringifyProviderError("getShipment", [1]), '{"message":"1"}');
    assert.equal(internal.stringifyProviderError("getShipment", { error: "e", message: "m", status: 400, secret: "x" }), '{"error":"e","message":"m","status":400}');
    assert.equal(internal.stringifyProviderError("getShipment", { error: 1, message: {}, status: "400" }), '{}');

    assert.equal(await internal.getCachedOrFetch("key", 10, async () => "fresh"), "cached");
    cached = undefined;
    assert.equal(await internal.getCachedOrFetch("key", 10, async () => "fresh"), "fresh");
    await internal.mlGet("https://api", {}, "request", "account", { auditResponseMode: "metadata" });
    assert.equal(requests[0]?.context?.marketplaceAccountId, "account");
    assert.equal(internal.requireMarketplaceAccountId("account", "test"), "account");
    assert.throws(() => internal.requireMarketplaceAccountId(undefined, "test"), (error: unknown) => statusOf(error) === 503);

    assert.deepEqual(internal.describeAxiosError("offline"), { status: null, code: null, body: "", message: "offline" });
    assert.deepEqual(internal.describeAxiosError(axiosError(400, { message: "bad" })), { status: 400, code: null, body: '{"message":"bad"}', message: "bad" });
    const noResponse = Object.assign(new Error("network"), { isAxiosError: true, code: "ECONNRESET" });
    assert.deepEqual(internal.describeAxiosError(noResponse), { status: null, code: "ECONNRESET", body: "network", message: "network" });

    const valid = "2026-08-01T10:00:00.000-03:00";
    assert.equal(internal.parseRequiredMlDate(valid, "date", "ctx") instanceof Date, true);
    for (const value of [undefined, null, " "]) assert.throws(() => internal.parseRequiredMlDate(value, "date", "ctx"));
    assert.throws(() => internal.parseRequiredMlDate("invalid", "date", "ctx"));
    assert.equal(internal.parseOptionalMlDate(undefined, "date", "ctx"), null);
    assert.equal(internal.parseOptionalMlDate(valid, "date", "ctx") instanceof Date, true);
    assert.throws(() => internal.parseOptionalMlDate("invalid", "date", "ctx"));
    assert.equal(internal.hydrateNormalizedOrderDate(new Date(valid), "date", "ctx") instanceof Date, true);
    assert.equal(internal.hydrateNormalizedOrderDate(valid, "date", "ctx") instanceof Date, true);
    assert.throws(() => internal.hydrateNormalizedOrderDate(1, "date", "ctx"));
    const hydrated = internal.hydrateNormalizedOrderDates({ dateCreated: valid, dateClosed: valid, dateLastUpdated: valid, financialSyncedAt: valid }, "ctx");
    assert.equal(hydrated.financialSyncedAt instanceof Date, true);
    assert.equal(internal.hydrateNormalizedOrderDates({ dateCreated: valid, dateClosed: null, dateLastUpdated: valid }, "ctx").dateClosed, null);

    assert.deepEqual([internal.optionalString(null), internal.optionalString("  "), internal.optionalString(12)], [null, null, "12"]);
    assert.deepEqual([internal.optionalNumber(null), internal.optionalNumber(""), internal.optionalNumber("1,5"), internal.optionalNumber("bad")], [null, null, 1.5, null]);
    assert.throws(() => internal.mapPostPurchaseClaim({}), /sem id/);
    const claim = internal.mapPostPurchaseClaim({ resource_id: " r ", players: [], date_created: valid, last_updated: valid }, "claim-1");
    assert.equal(claim.externalClaimId, "claim-1");
    assert.equal(internal.isSellerRespondentClaim({}, "seller"), true);
    assert.equal(internal.isSellerRespondentClaim({ players: [] }, "seller"), true);
    assert.equal(internal.isSellerRespondentClaim({ players: [{ user_id: "seller", role: " Respondent " }] }, "seller"), true);
    assert.equal(internal.isSellerRespondentClaim({ players: [{ user_id: "other", role: "respondent" }] }, "seller"), false);

    assert.throws(() => internal.mapPostPurchaseReturn({}, "claim"), /sem id/);
    const returned = internal.mapPostPurchaseReturn({ id: "return", orders: [
      { order_id: " ", total_quantity: "bad" },
      { order_id: 10, item_id: "i", variation_id: 2, context_type: "sale", total_quantity: "2", return_quantity: 1 },
    ], date_created: valid, date_closed: valid, last_updated: valid }, "claim");
    assert.equal(returned.orders.length, 1);
    assert.equal(returned.orders[0].totalQuantity, 2);
    assert.deepEqual(internal.mapPostPurchaseReturn({ id: "r", orders: null }, "c").orders, []);

    assert.throws(() => internal.mapOrderItems(null, "ctx"), /order_items ausente/);
    const itemBase = { item: { id: "MLB", title: "T", listing_type_id: "free" }, quantity: 1, unit_price: 10, currency_id: "BRL", sale_fee: 1 };
    const mapped = internal.mapOrderItems([
      { ...itemBase, full_unit_price: 12, listing_type_id: "gold_pro" },
      { ...itemBase, quantity: 2, gross_price: 30, listing_type_id: "gold_special" },
      { ...itemBase, quantity: 0 },
      { ...itemBase, listing_type_id: "custom" },
    ], "ctx");
    assert.deepEqual(mapped.map((row: any) => row.listingTypeLabel), ["Premium", "Clássico", "Grátis", "custom"]);
    assert.equal(mapped[0].discountAmount, 2);
    assert.equal(mapped[1].fullUnitPrice, 15);
    assert.deepEqual(internal.resolveOrderItemPriceSignal({ quantity: Number.NaN, unit_price: 1 }), { discountAmount: 0 });

    assert.equal(internal.resolveSingleOrderLastUpdated({ id: 1, last_updated: valid }, "ctx") instanceof Date, true);
    assert.equal(internal.resolveSingleOrderLastUpdated({ id: 1, date_closed: valid }, "ctx") instanceof Date, true);
    assert.equal(internal.resolveSingleOrderLastUpdated({ id: 1, date_created: valid }, "ctx") instanceof Date, true);
    assert.throws(() => internal.resolveSingleOrderLastUpdated({ id: 1 }, "ctx"), /datas insuficientes/);
    assert.deepEqual([internal.mapListingTypeLabel(null), internal.mapListingTypeLabel("gold_pro"), internal.mapListingTypeLabel("gold_special"), internal.mapListingTypeLabel("free"), internal.mapListingTypeLabel("other")], [null, "Premium", "Clássico", "Grátis", "other"]);
  });

  it("normaliza todas as formas de métricas Ads e resumos", () => {
    const internal = createService().service as any;
    assert.equal(internal.adsMetricsFields({ includeSov: true }).includes("sov"), true);
    assert.equal(internal.adsMetricsFields({ includeSov: false }).includes("sov"), false);
    for (const id of [undefined, null, ""]) assert.equal(internal.normalizeCampaignSearchRow({ id }, "2026-08-01"), null);
    const campaign = internal.normalizeCampaignSearchRow({ campaign_id: 10, budget: "20", metrics: { total_cost: "5", total_clicks: "2", total_prints: "10", directAmount: 3, indirectAmount: 4, totalAmount: 7, unitsQuantity: 1, organicUnitsQuantity: 2, organicUnitsAmount: 3, organicItemsQuantity: 4, advertisingItemsQuantity: 5 } }, "2026-08-01");
    assert.equal(campaign.campaignId, "10"); assert.equal(campaign.ctr, 0.2); assert.equal(campaign.budget, 20); assert.equal(campaign.status, "unknown");
    assert.equal(internal.normalizeCampaignSearchRow({ id: 1, prints: 0 }, "2026-08-01").ctr, 0);
    assert.equal(internal.normalizeItemSearchRow({}, "2026-08-01"), null);
    const item = internal.normalizeItemSearchRow({ item_id: "MLB", campaign_id: 2, metrics: { clicks: 1, prints: 2 } }, "2026-08-01");
    assert.equal(item.ctr, 0.5); assert.equal(item.campaignId, "2");
    assert.equal(internal.normalizeItemSearchRow({ item_id: "MLB", metrics: {} }, "2026-08-01").ctr, 0);
    assert.deepEqual(internal.unwrapAdsMetrics(null), null); assert.equal(internal.unwrapAdsMetrics("x"), "x");
    assert.deepEqual(internal.unwrapAdsMetrics({ metrics: { cost: 1 } }), { cost: 1 }); assert.deepEqual(internal.unwrapAdsMetrics({ metrics: "bad", cost: 2 }), { metrics: "bad", cost: 2 });
    assert.deepEqual([internal.metricNumber(null, "x"), internal.metricNumber({ x: Number.NaN, y: "bad", z: "3" }, "x", "y", "z")], [0, 3]);
    const sum = internal.sumAdsMetricPayloads([{ metrics: { cost: 1, clicks: 2 } }, { metrics: { cost: "3", total_prints: 4 } }]);
    assert.equal(sum.cost, 4); assert.equal(sum.clicks, 2); assert.equal(sum.prints, 4);
    const fromSummary = internal.normalizeAdsAuditSummary({ metrics_summary: { cost: 1 }, paging: { total: 4 }, results: [] }); assert.equal(fromSummary.rowCount, 4);
    const fromLegacy = internal.normalizeAdsAuditSummary({ summary: { clicks: 2 }, results: [{}] }); assert.equal(fromLegacy.rowCount, 1);
    const fromMetrics = internal.normalizeAdsAuditSummary({ metrics: { prints: 3 } }); assert.equal(fromMetrics.rowCount, 0);
    const fromRows = internal.normalizeAdsAuditSummary({ results: [{ metrics: { cost: 2 } }, { cost: 3 }] }); assert.equal(fromRows.cost, 5);
    assert.deepEqual(internal.emptyAdsAuditSummary(), { rowCount: 0, cost: 0, clicks: 0, prints: 0, directAmount: 0, indirectAmount: 0, totalAmount: 0, unitsQuantity: 0, organicUnitsQuantity: 0, organicUnitsAmount: 0, organicItemsQuantity: 0, advertisingItemsQuantity: 0 });
  });

  it("preserva retry, cancelamento e rate limit no executor central", async () => {
    const internal = createService().service as any;
    internal._sleep = async (ms: number) => ms;

    let attempts = 0;
    const recovered = await internal.withRetry(
      async () => {
        attempts += 1;
        if (attempts === 1) throw axiosError(503, { message: "service unavailable" });
        return "ok";
      },
      "transient",
      "orders",
      "account-1",
    );
    assert.equal(recovered, "ok");
    assert.equal(attempts, 2);

    const canceled = { __CANCEL__: true };
    await assert.rejects(
      internal.withRetry(async () => { throw canceled; }, "cancel", "orders", "account-1"),
      (error: unknown) => error === canceled,
    );
    const plain = new Error("regra local");
    await assert.rejects(
      internal.withRetry(async () => { throw plain; }, "plain", "orders", "account-1"),
      (error: unknown) => error === plain,
    );

    const limited = axiosError(429, { message: "too many requests" });
    limited.response.headers = { "retry-after": "0" };
    await assert.rejects(
      internal.withRetry(async () => { throw limited; }, "limited", "orders", "account-1"),
      (error: unknown) => (error as Error).name === "MlRateLimitError",
    );

    const limitedFallback = axiosError(429, undefined);
    let slept = false;
    internal._sleep = async () => { slept = true; };
    await assert.rejects(
      internal.withRetry(async () => { throw limitedFallback; }, "limited-fallback", "orders", "account-1"),
    );
    assert.equal(slept, true);
  });

  it("normaliza pacotes, descontos, SKU e variações em todos os formatos", () => {
    const internal = createService().service as any;
    assert.deepEqual(internal._buildSkuUpdateRequest({ sku: " SKU " }), {
      attributes: [{ id: "SELLER_SKU", value_name: "SKU" }],
    });
    assert.deepEqual(internal._buildSkuUpdateRequest({}), {
      attributes: [{ id: "SELLER_SKU", value_name: "" }],
    });
    assert.deepEqual(internal._buildSkuUpdateRequest({ variations: [{ externalVariationId: "1", updateSku: true }] }), {
      variations: [{ id: "1", attributes: [{ id: "SELLER_SKU", value_name: "" }] }],
    });

    assert.deepEqual(internal._normalizeListingPackage({ shipping: { dimensions: "1,5x2x3,25,400" } }), {
      heightMm: 15, widthMm: 20, lengthMm: 33, weightGrams: 400,
    });
    assert.deepEqual(internal._normalizeListingPackage({ shipping: { dimensions: { height: 2, width: 3, length: 4, weight: 5 } } }), {
      heightMm: 20, widthMm: 30, lengthMm: 40, weightGrams: 5,
    });
    assert.equal(internal._normalizeListingPackage({ shipping: { dimensions: "bad" }, attributes: [] }), null);
    assert.deepEqual(internal._normalizeListingPackage({ attributes: [
      { id: "PACKAGE_HEIGHT", value_struct: { number: 2, unit: "m" } },
      { id: "PACKAGE_WIDTH", value_name: "3 mm" },
      { id: "PACKAGE_LENGTH", value_name: "4" },
      { id: "PACKAGE_WEIGHT", value_name: "1,5 kg" },
    ] }), { heightMm: 2000, widthMm: 3, lengthMm: 40, weightGrams: 1500 });

    assert.equal(internal._packageAttributeValue(undefined, ["X"], "length"), null);
    assert.equal(internal._packageAttributeValue([{ id: "X", value_name: " " }], ["X"], "length"), null);
    assert.equal(internal._packageAttributeValue([{ id: "X", value_name: "invalid" }], ["X"], "length"), null);
    assert.equal(internal._packageAttributeValue([{ id: "X", value_name: "NaN cm" }], ["X"], "length"), null);
    assert.deepEqual([
      internal._normalizePackageUnit(-1, "cm", "length"),
      internal._normalizePackageUnit(2, "kg", "weight"),
      internal._normalizePackageUnit(2, "g", "weight"),
      internal._normalizePackageUnit(2, "mm", "length"),
      internal._normalizePackageUnit(2, "m", "length"),
      internal._normalizePackageUnit(2, undefined, "length"),
    ], [null, 2000, 2, 2, 2000, 20]);
    assert.equal(internal._normalizeShipmentDimensions(null), null);
    assert.equal(internal._normalizeShipmentDimensions({ height: -1 }), null);
    assert.deepEqual(internal._normalizeShipmentDimensions({ height: -1, width: 2 }), {
      heightMm: null, widthMm: 20, lengthMm: null, weightGrams: null,
    });

    assert.deepEqual(internal._normalizeShipmentDiscounts(null), []);
    assert.deepEqual(internal._normalizeShipmentDiscounts([
      { type: 10, rate: "2", promoted_amount: "3.45" },
      { type: " ", rate: Number.NaN, promoted_amount: null },
    ]), [
      { type: "10", rate: 2, promotedAmountCents: 345 },
      { type: null, rate: null, promotedAmountCents: null },
    ]);
    assert.deepEqual([
      internal._finiteNumber(1), internal._finiteNumber(Number.NaN), internal._finiteNumber(" 2 "), internal._finiteNumber(""), internal._finiteNumber({}),
    ], [1, null, 2, null, null]);
    assert.deepEqual([
      internal._nullableString(" x "), internal._nullableString(" "), internal._nullableString(2), internal._nullableString(Number.NaN), internal._nullableString({}),
    ], ["x", null, "2", null, null]);
    assert.equal(internal._nullableProviderDate(null), null);
    assert.equal(internal._nullableProviderDate("invalid"), null);
    assert.equal(internal._nullableProviderDate("2026-08-01T00:00:00Z") instanceof Date, true);

    const variations = internal._normalizeItemVariations({ variations: [{
      id: 1,
      seller_custom_field: "fallback",
      attribute_combinations: [{}, { id: "A", name: "Nome", value_id: "1", value_name: "Valor" }],
    }, { id: 2 }] });
    assert.equal(variations[0].sku, "fallback");
    assert.deepEqual(variations[0].attributeCombinations[0], { id: null, name: null, valueId: null, valueName: null });
    assert.equal(variations[0].availableQty, 0);
    assert.equal(variations[1].sku, null);
    assert.deepEqual(internal._normalizeItemVariations({}), []);
  });

  it("classifica ausências e falhas de métricas de Product Ads", () => {
    const internal = createService().service as any;
    const notFound = axiosError(404, { error: "not_found" });
    const campaignMissing = axiosError(404, { error_code: "advertiser_campaigns_not_found" });
    const transient = axiosError(503, undefined, "service unavailable");
    const validation = axiosError(400, { message: "validation" });
    assert.equal(internal.isProductAdsReadNotFound("plain"), false);
    assert.equal(internal.isProductAdsReadNotFound(axiosError(500, {})), false);
    assert.equal(internal.isProductAdsReadNotFound(campaignMissing), true);
    assert.equal(internal.isProductAdsReadNotFound(notFound), true);
    assert.equal(internal.isProductAdsReadNotFound(axiosError(404, { description: "error getting ad information for item" })), true);
    assert.equal(internal.isProductAdsReadNotFound(axiosError(404, { message: 10 })), false);

    const ad = { itemId: "MLB1", campaignId: "1" };
    assert.equal(internal._classifyAdsItemMetricFailure("plain", ad, "ctx"), null);
    assert.equal(internal._classifyAdsItemMetricFailure(validation, ad, "ctx"), null);
    assert.equal(internal._classifyAdsItemMetricFailure(notFound, ad, "ctx").retryable, false);
    assert.equal(internal._classifyAdsItemMetricFailure(transient, ad, "ctx").retryable, true);
    assert.match(internal._classifyAdsItemMetricFailure(axiosError(404, "missing"), ad, "ctx").error, /missing/);
  });

  it("normaliza linhas diárias mínimas de campanhas e anúncios", async () => {
    const { service } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getAdsCampaignList") {
          return { results: [{ id: 1 }] };
        }
        if (context?.requestName === "getAdsCampaignDailyMetrics:1") {
          return [{ date: "2026-08-01" }, {}];
        }
        if (context?.requestName === "getAdsItemMetrics") {
          return { results: [{ item_id: "MLB1" }, { campaign_id: 2 }] };
        }
        if (context?.requestName === "getAdsItemDailyMetrics:MLB1") {
          return { results: [{ date: "2026-08-01" }, {}] };
        }
        return {};
      },
    });
    const params = {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
      dateFrom: new Date("2026-08-01T00:00:00Z"),
      dateTo: new Date("2026-08-02T00:00:00Z"),
    };

    const campaigns = await service.getAdsCampaignMetrics(
      "token",
      "321",
      "MLB",
      params,
      "account-1",
    );
    assert.deepEqual(
      {
        campaignName: campaigns[0]!.campaignName,
        status: campaigns[0]!.status,
        cost: campaigns[0]!.cost,
        ctr: campaigns[0]!.ctr,
        strategy: campaigns[0]!.strategy,
        budget: campaigns[0]!.budget,
      },
      { campaignName: "", status: "unknown", cost: 0, ctr: 0, strategy: null, budget: null },
    );

    const items = await service.getAdsItemMetrics(
      "token",
      "321",
      "MLB",
      params,
      "account-1",
    );
    assert.equal(items.rows.length, 1);
    assert.equal(items.rows[0]!.campaignId, "");
    assert.equal(items.rows[0]!.cost, 0);
    assert.equal(items.rows[0]!.ctr, 0);

    const item = await service.getAdsItemMetricsForItem(
      "token",
      "MLB",
      "MLB1",
      params,
      "account-1",
      null,
    );
    assert.equal(item.rows.length, 1);
    assert.equal(item.rows[0]!.campaignId, "");
    assert.equal(item.rows[0]!.advertisingItemsQuantity, 0);
  });

  it("recupera claim de refresh perdido antes de reutilizar o token renovado", async () => {
    let reads = 0;
    let released = false;
    const expiredAccount = {
      id: "account-1",
      externalId: "seller-1",
      isActive: true,
      accessToken: "expired-token",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(Date.now() + 1_000),
    };
    const { service } = createService({
      accounts: {
        findById: async () => {
          reads += 1;
          return reads === 1
            ? expiredAccount
            : {
                ...expiredAccount,
                accessToken: "renewed-by-peer",
                tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1_000),
              };
        },
        tryClaimTokenRefresh: async () => false,
        releaseStaleTokenRefreshClaim: async () => {
          released = true;
          return true;
        },
      },
    });
    (service as any).waitForRefresh = async () => false;

    assert.equal(await service.getValidToken("account-1"), "renewed-by-peer");
    assert.equal(released, true);
    assert.equal(reads, 2);
  });

  it("aplica defaults em seller e lote de pedidos mínimos", async () => {
    const { service, requests } = createService({
      proxy: ({ context }) => {
        if (context?.requestName === "getSellerInfo") {
          return { id: 1, nickname: "Loja", seller_reputation: {} };
        }
        return {
          paging: { total: 1 },
          results: [
            {
              id: 10,
              status: "paid",
              total_amount: 0,
              currency_id: "BRL",
              order_items: [],
              date_created: "2026-08-01T10:00:00Z",
              date_last_updated: "2026-08-01T11:00:00Z",
            },
          ],
        };
      },
    });

    const seller = await service.getSellerInfo("token");
    assert.deepEqual(seller.reputation, {
      level: "",
      powerSellerStatus: null,
      positiveRatings: undefined,
      negativeRatings: undefined,
      neutralRatings: undefined,
      totalTransactions: undefined,
      completedTransactions: undefined,
      canceledTransactions: undefined,
      claimsRate: undefined,
      delayedHandlingTimeRate: undefined,
      cancellationsRate: undefined,
      salesCompleted60d: undefined,
    });

    const result = await service.getOrdersDetailed("token", {
      sellerId: "seller-1",
      marketplaceAccountId: "account-1",
    });
    assert.equal(result.rows[0]!.taxesAmount, 0);
    assert.equal(result.rows[0]!.shippingCost, 0);
    assert.equal(result.rows[0]!.shippingId, undefined);
    assert.equal(result.rows[0]!.dateClosed, null);
    const params = requests.find((request) => request.context?.requestName === "getOrders")!
      .config?.params as Record<string, unknown>;
    assert.equal("order.date_closed.to" in params, false);
  });

  it("normaliza pedido unitário mínimo sem cache permanente", async () => {
    const { service, cacheWrites } = createService({
      proxy: () => ({
        id: 10,
        status: "confirmed",
        total_amount: 0,
        currency_id: "BRL",
        order_items: [],
        date_created: "2026-08-01T10:00:00Z",
      }),
    });

    const order = await service.getSingleOrder("token", "10", "account-1");
    assert.equal(order.buyerId, undefined);
    assert.equal(order.shippingId, undefined);
    assert.equal(order.dateClosed, null);
    assert.equal(order.dateLastUpdated.toISOString(), "2026-08-01T10:00:00.000Z");
    assert.equal(cacheWrites[0]!.ttl, 300);
  });

  it("preserva evidência logística mínima e itens defensivos", async () => {
    const { service } = createService({
      proxy: ({ context }) => {
        if (context?.requestName?.startsWith("getShipmentDetails")) return {};
        if (context?.requestName?.startsWith("getShipmentOrders")) {
          return [
            { item_id: null, order_id: "10", seller_id: "seller-1" },
            { item_id: "MLB1", order_id: 10, seller_id: "seller-1", requested_quantity: undefined },
            { item_id: "MLB2", order_id: null, seller_id: "seller-1", requested_quantity: 1 },
            { item_id: "MLB3", order_id: "11", seller_id: null, requested_quantity: 1 },
          ];
        }
        return {};
      },
    });

    const evidence = await service.getShipmentEvidence("account-1", "30");
    assert.equal(evidence.shipmentExternalId, "30");
    assert.equal(evidence.status, null);
    assert.equal(evidence.items.length, 1);
    assert.equal(evidence.items[0]!.quantity, 1);
    assert.equal(evidence.grossCostCents, null);
    assert.equal(evidence.receiverCostCents, null);
    assert.equal(evidence.sellerCostCents, null);
    assert.deepEqual(evidence.sellerDiscounts, []);

    const emptyOrders = createService({
      proxy: ({ context }) => {
        if (context?.requestName?.startsWith("getShipmentOrders")) return undefined;
        return {};
      },
    });
    const emptyEvidence = await emptyOrders.service.getShipmentEvidence(
      "account-1",
      "31",
    );
    assert.deepEqual(emptyEvidence.items, []);

    const missing = createService({ account: null });
    await assert.rejects(
      missing.service.getShipmentEvidence("account-1", "30"),
      (error) => statusOf(error) === 404,
    );
  });

  it("agrega linhas Ads mínimas duplicadas e ignora data ausente", async () => {
    const { service } = createService({
      proxy: () => ({
        paging: { total: 3, offset: 0, limit: 100 },
        results: [
          { date: "2026-08-01" },
          { date: "2026-08-01" },
          {},
        ],
      }),
    });

    const rows = await service.getAdsDailyMetrics(
      "token",
      "321",
      "MLB",
      { sellerId: "seller-1", marketplaceAccountId: "account-1" },
      "account-1",
    );
    assert.equal(rows.length, 1);
    assert.deepEqual(
      {
        cost: rows[0]!.cost,
        clicks: rows[0]!.clicks,
        prints: rows[0]!.prints,
        ctr: rows[0]!.ctr,
        cpc: rows[0]!.cpc,
        acos: rows[0]!.acos,
        roas: rows[0]!.roas,
        totalAmount: rows[0]!.totalAmount,
      },
      { cost: 0, clicks: 0, prints: 0, ctr: 0, cpc: 0, acos: 0, roas: 0, totalAmount: 0 },
    );

    const emptyCost = createService({ proxy: () => ({ senders: [] }) });
    assert.equal(
      await emptyCost.service.getShipmentCost("token", "30", "account-1"),
      0,
    );
  });
});
