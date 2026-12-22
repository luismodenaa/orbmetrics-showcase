import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { PromotionAttributionRepository } from "@orbmetrics/core/promotions/promotion-attribution.repository";

type Call = { model: string; method: string; args: any };
type Handler = (args: any) => unknown | Promise<unknown>;

const models = [
  "promotionOfferHistory",
  "order",
  "item",
  "orderPromotionAttribution",
  "dailyPromotionPerformanceSnapshot",
  "dailyPromotionProductPerformanceSnapshot",
  "promotion",
  "marketplaceAccount",
] as const;

function createRepository(overrides: Record<string, Record<string, Handler>> = {}) {
  const calls: Call[] = [];
  const prisma: Record<string, any> = {};
  for (const model of models) {
    prisma[model] = new Proxy({}, {
      get: (_target, method: string) => (args: any) => {
        calls.push({ model, method, args });
        const handler = overrides[model]?.[method];
        if (handler) return Promise.resolve(handler(args));
        if (method === "findMany" || method === "groupBy") return Promise.resolve([]);
        if (method === "findUnique") return Promise.resolve(null);
        if (method === "createMany") return Promise.resolve({ count: args.data?.length ?? 0 });
        return Promise.resolve({});
      },
    });
  }
  prisma.$queryRaw = async (args: unknown) => {
    calls.push({ model: "$queryRaw", method: "query", args });
    return [{ lock: "ok" }];
  };
  prisma.$transaction = async (work: unknown, options: unknown) => {
    calls.push({ model: "$transaction", method: "run", args: options });
    return typeof work === "function"
      ? (work as (tx: unknown) => unknown)(prisma)
      : Promise.all(work as Promise<unknown>[]);
  };
  return {
    calls,
    prisma,
    repository: new PromotionAttributionRepository(prisma as never),
  };
}

const at = (value: string) => new Date(value);
const offer = (historyKey: string) => ({
  historyKey,
  marketplaceAccountId: "account-1",
  userId: "user-1",
  marketplace: "MERCADO_LIVRE" as never,
  promotionMlId: "promo-1",
  promotionType: "SELLER_CAMPAIGN",
  mlItemId: "MLB1",
  status: "started",
  source: "polling",
});
const attribution = (orderLineKey: string) => ({
  marketplaceAccountId: "account-1",
  userId: "user-1",
  marketplace: "MERCADO_LIVRE" as never,
  orderExternalId: "order-1",
  orderLineKey,
  mlItemId: "MLB1",
  soldAt: at("2026-08-01T12:00:00Z"),
  quantity: 2,
  unitPrice: 50,
  attributionStatus: "EXACT_OFFER",
  attributionMethod: "offer_id",
});

const performanceRow = {
  marketplaceAccountId: "account-1",
  marketplace: "MERCADO_LIVRE",
  promotionInternalId: "internal-1",
  promotionMlId: "promo-1",
  promotionType: "SELLER_CAMPAIGN",
  date: at("2026-08-01T00:00:00Z"),
  revenue: 100,
  grossProfit: 30,
  unitsCount: 2,
  ordersCount: 1,
  itemsCount: 1,
  discountTotal: 20,
  discountSeller: 10,
  discountMeli: 10,
};
const productRow = { ...performanceRow, mlItemId: "MLB1", title: "Produto" };

describe("PromotionAttributionRepository", () => {
  it("deduplica históricos e separa creates de updates", async () => {
    const { repository, calls } = createRepository({
      promotionOfferHistory: {
        findMany: async () => [{ historyKey: "existing" }],
        createMany: async ({ data }) => ({ count: data.length }),
      },
    });
    await repository.upsertOfferHistories([
      offer("existing"),
      { ...offer("new"), dealPrice: 80, rawPayload: { source: "ML" } as never },
      { ...offer("new"), dealPrice: 75 },
    ]);
    const create = calls.find((call) => call.method === "createMany")!;
    assert.equal(create.args.data.length, 1);
    assert.equal(create.args.data[0].dealPrice, 75);
    assert.equal(create.args.data[0].promotionInternalId, null);
    const upserts = calls.filter((call) => call.method === "upsert");
    assert.equal(upserts.length, 1);
    assert.equal(upserts[0]!.args.where.historyKey, "existing");
    await repository.upsertOfferHistories([]);
  });

  it("recupera corrida de createMany fazendo upsert de todas as chaves", async () => {
    const { repository, calls } = createRepository({
      promotionOfferHistory: {
        findMany: async () => [],
        createMany: async () => ({ count: 0 }),
      },
    });
    await repository.upsertOfferHistories([offer("a"), offer("b")]);
    assert.equal(calls.filter((call) => call.method === "upsert").length, 2);
  });

  it("consulta pedido, catálogo e candidatos com escopo temporal", async () => {
    const candidate = {
      id: "history-1",
      promotionInternalId: "internal-1",
      promotionMlId: "promo-1",
      promotionType: "SELLER_CAMPAIGN",
      mlItemId: "MLB1",
      variationId: null,
      offerId: "offer-1",
      status: "started",
      originalPrice: 100,
      dealPrice: 80,
      discountPercent: 20,
      startsAt: null,
      finishesAt: null,
    };
    const { repository, calls } = createRepository({
      order: { findUnique: async () => ({ id: "db-order" }) },
      item: { findMany: async () => [{ externalId: "MLB1", cost: 10, sku: "SKU", variations: [] }] },
      promotionOfferHistory: { findMany: async () => [candidate] },
    });
    assert.deepEqual(await repository.findOrderForAttribution("account-1", "order-1"), { id: "db-order" });
    assert.equal((await repository.findCatalogItems("account-1", ["MLB1", "MLB1"])).size, 1);
    assert.deepEqual(await repository.findCatalogItems("account-1", []), new Map());
    assert.equal((await repository.findOfferCandidatesByOfferId({
      marketplaceAccountId: "account-1",
      offerId: "offer-1",
      mlItemId: "MLB1",
      soldAt: at("2026-08-01T12:00:00Z"),
      promotionMlId: "promo-1",
    }))[0]!.id, "history-1");
    await repository.findPromotionItemCandidates({
      marketplaceAccountId: "account-1",
      mlItemId: "MLB1",
      variationId: "v1",
      soldAt: at("2026-08-01T12:00:00Z"),
    });
    const finds = calls.filter((call) => call.model === "promotionOfferHistory" && call.method === "findMany");
    const lastFind = finds[finds.length - 1]!;
    assert.equal(lastFind.args.where.AND.length, 2);
    assert.deepEqual(lastFind.args.where.AND[1].OR, [{ variationId: null }, { variationId: "v1" }]);
  });

  it("omite filtros opcionais ao consultar candidatos sem promoção ou variação", async () => {
    const { repository, calls } = createRepository();

    await repository.findOfferCandidatesByOfferId({
      marketplaceAccountId: "account-1",
      offerId: "offer-1",
      mlItemId: "MLB1",
      soldAt: at("2026-08-01T12:00:00Z"),
    });
    await repository.findPromotionItemCandidates({
      marketplaceAccountId: "account-1",
      mlItemId: "MLB1",
      soldAt: at("2026-08-01T12:00:00Z"),
    });

    const finds = calls.filter(
      (call) => call.model === "promotionOfferHistory" && call.method === "findMany",
    );
    assert.equal("promotionMlId" in finds[0]!.args.where, false);
    assert.equal("promotionMlId" in finds[1]!.args.where, false);
    assert.equal(finds[1]!.args.where.AND.length, 1);
  });

  it("substitui atribuições em uma transação e aplica defaults seguros", async () => {
    const { repository, calls } = createRepository();
    await repository.replaceOrderAttributions("account-1", "order-1", [
      attribution("line-1"),
      { ...attribution("line-1"), unitPrice: 60, ignoredFromCampaignMetrics: false },
      { ...attribution("line-2"), fullUnitPrice: 70, saleFee: 5, discountTotal: 10 },
    ]);
    const deletion = calls.find((call) => call.model === "orderPromotionAttribution" && call.method === "deleteMany")!;
    assert.deepEqual(deletion.args.where.orderLineKey.notIn, ["line-1", "line-2"]);
    const upserts = calls.filter((call) => call.model === "orderPromotionAttribution" && call.method === "upsert");
    assert.equal(upserts.length, 2);
    assert.equal(upserts[0]!.args.create.unitPrice, 60);
    assert.equal(upserts[0]!.args.create.ignoredFromCampaignMetrics, false);
    assert.equal(upserts[1]!.args.update.saleFee, 5);

    const empty = createRepository();
    await empty.repository.replaceOrderAttributions("account-1", "order-1", []);
    const emptyDelete = empty.calls.find((call) => call.method === "deleteMany")!;
    assert.equal("orderLineKey" in emptyDelete.args.where, false);
  });

  it("reconstrói snapshots por dia local com lock e agregação financeira", async () => {
    const attributionRows = [
      {
        ...attribution("line-1"),
        promotionInternalId: "internal-1",
        promotionMlId: "promo-1",
        promotionType: "SELLER_CAMPAIGN",
        title: "Produto",
        sellerSku: "SKU",
        discountTotal: 20,
        discountSeller: 10,
        discountMeli: 10,
        saleFee: 5,
        shippingCostAllocated: 4,
        taxAmount: 3,
        costAmount: 20,
      },
      {
        ...attribution("line-2"),
        promotionInternalId: "internal-1",
        promotionMlId: "promo-1",
        promotionType: "SELLER_CAMPAIGN",
        title: "Produto",
        sellerSku: "SKU",
        quantity: 1,
        discountTotal: 0,
        discountSeller: 0,
        discountMeli: 0,
        saleFee: 5,
        shippingCostAllocated: 2,
        taxAmount: 1,
        costAmount: 10,
      },
    ];
    const { repository, calls } = createRepository({
      marketplaceAccount: { findUnique: async () => ({ user: { timezone: "America/Sao_Paulo" } }) },
      orderPromotionAttribution: { findMany: async () => attributionRows },
    });
    await repository.rebuildDailySnapshotsForDates("account-1", [
      at("2026-08-02T02:00:00Z"),
      at("2026-08-02T12:00:00Z"),
    ]);
    assert.equal(calls.filter((call) => call.model === "$transaction").length, 2);
    assert.equal(calls.filter((call) => call.model === "$queryRaw").length, 2);
    const performance = calls.find((call) => call.model === "dailyPromotionPerformanceSnapshot" && call.method === "createMany")!;
    assert.equal(performance.args.data[0].ordersCount, 1);
    assert.equal(performance.args.data[0].revenue, 150);
    assert.equal(performance.args.data[0].grossProfit, 105);
    assert.equal(performance.args.data[0].profitMargin, 65.6);
    const products = calls.find((call) => call.model === "dailyPromotionProductPerformanceSnapshot" && call.method === "createMany")!;
    assert.equal(products.args.data[0].unitsCount, 3);
  });

  it("usa timezone padrão, ignora linha sem promoção e aceita receita zerada", async () => {
    const zeroRow = {
      ...attribution("line-zero"),
      promotionInternalId: null,
      promotionMlId: "promo-zero",
      promotionType: null,
      title: null,
      sellerSku: null,
      quantity: 1,
      unitPrice: 0,
      discountTotal: 0,
      discountSeller: 0,
      discountMeli: 0,
      saleFee: 0,
      shippingCostAllocated: 0,
      taxAmount: 0,
      costAmount: 0,
    };
    const { repository, calls } = createRepository({
      marketplaceAccount: { findUnique: async () => null },
      orderPromotionAttribution: {
        findMany: async () => [
          { ...zeroRow, orderLineKey: "ignored", promotionMlId: null },
          zeroRow,
        ],
      },
    });

    await repository.rebuildDailySnapshotsForDates("account-1", [
      at("2026-08-02T02:00:00Z"),
    ]);

    const performance = calls.find(
      (call) =>
        call.model === "dailyPromotionPerformanceSnapshot" &&
        call.method === "createMany",
    )!;
    const products = calls.find(
      (call) =>
        call.model === "dailyPromotionProductPerformanceSnapshot" &&
        call.method === "createMany",
    )!;
    assert.equal(performance.args.data.length, 1);
    assert.equal(performance.args.data[0].profitMargin, 0);
    assert.equal(products.args.data[0].profitMargin, 0);
  });

  it("repete rebuild quando a transação disputa uma chave única", async () => {
    const { repository, prisma } = createRepository({
      marketplaceAccount: {
        findUnique: async () => ({ user: { timezone: "UTC" } }),
      },
    });
    const originalTransaction = prisma.$transaction;
    let attempts = 0;
    prisma.$transaction = async (work: unknown, options: unknown) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Prisma.PrismaClientKnownRequestError("snapshot concorrente", {
          code: "P2002",
          clientVersion: "test",
        });
      }
      return originalTransaction(work, options);
    };

    await repository.rebuildDailySnapshotsForDates("account-1", [
      at("2026-08-01T12:00:00Z"),
    ]);

    assert.equal(attempts, 2);
  });

  it("calcula performance consolidada e ranking de produtos", async () => {
    const { repository } = createRepository({
      dailyPromotionPerformanceSnapshot: {
        findMany: async () => [performanceRow, { ...performanceRow, date: at("2026-08-02T00:00:00Z"), revenue: 50, grossProfit: -5 }],
      },
      dailyPromotionProductPerformanceSnapshot: {
        findMany: async () => [productRow, { ...productRow, revenue: 50, grossProfit: -5, title: null }],
      },
    });
    const result = await repository.getPromotionPerformance({
      marketplaceAccountId: "account-1",
      promotionMlId: "promo-1",
      dateFrom: at("2026-08-01T00:00:00Z"),
      dateTo: at("2026-08-02T00:00:00Z"),
    });
    assert.equal(result.summary.revenue, 150);
    assert.equal(result.summary.discountEfficiency, 1.25);
    assert.equal(result.summary.meliSharePercent, 50);
    assert.equal(result.points.length, 2);
    assert.equal(result.topProducts[0]!.title, "Produto");
    assert.equal(result.topProducts[0]!.profitMargin, 14.7);
  });

  it("aceita performance sem datas e preserva o primeiro título do produto", async () => {
    const { repository, calls } = createRepository({
      dailyPromotionProductPerformanceSnapshot: {
        findMany: async () => [
          productRow,
          { ...productRow, title: "Título posterior", revenue: 0 },
        ],
      },
    });

    const result = await repository.getPromotionPerformance({
      marketplaceAccountId: "account-1",
      promotionMlId: "promo-1",
    });

    assert.equal(result.topProducts[0]!.title, "Produto");
    assert.equal(result.summary.discountEfficiency, null);
    const finds = calls.filter((call) => call.method === "findMany");
    assert.equal("date" in finds[0]!.args.where, false);
    assert.equal("date" in finds[1]!.args.where, false);
  });

  it("monta filtros de performance com somente uma das bordas", async () => {
    const { repository, calls } = createRepository();

    await repository.getPromotionPerformance({
      marketplaceAccountId: "account-1",
      promotionMlId: "promo-1",
      dateFrom: at("2026-08-01T00:00:00Z"),
    });
    await repository.getPromotionPerformance({
      marketplaceAccountId: "account-1",
      promotionMlId: "promo-1",
      dateTo: at("2026-08-31T00:00:00Z"),
    });

    const finds = calls.filter((call) => call.method === "findMany");
    assert.deepEqual(finds[0]!.args.where.date, {
      gte: at("2026-08-01T00:00:00Z"),
    });
    assert.deepEqual(finds[2]!.args.where.date, {
      lte: at("2026-08-31T00:00:00Z"),
    });
  });

  it("calcula overview sem duplicar itens atribuídos", async () => {
    const platform = { ...performanceRow, marketplaceAccountId: "account-2", promotionMlId: "promo-2", promotionType: "DEAL", revenue: 50, grossProfit: -5 };
    const { repository } = createRepository({
      dailyPromotionPerformanceSnapshot: { findMany: async () => [performanceRow, platform] },
      dailyPromotionProductPerformanceSnapshot: { findMany: async () => [productRow, { ...productRow, ...platform, mlItemId: "MLB2", title: "Baixa margem" }] },
      promotion: { findMany: async () => [
        { marketplaceAccountId: "account-1", mlId: "promo-1", name: "Seller", type: "SELLER_CAMPAIGN", status: "started", startDate: null, finishDate: null },
        { marketplaceAccountId: "account-2", mlId: "promo-2", name: "Platform", type: "DEAL", status: "finished", startDate: null, finishDate: null },
        { marketplaceAccountId: "account-1", mlId: "promo-3", name: "Sem venda", type: "SELLER_CAMPAIGN", status: "pending", startDate: null, finishDate: null },
      ] },
      orderPromotionAttribution: { groupBy: async () => [
        { attributionStatus: "EXACT_OFFER", ignoredFromCampaignMetrics: false, _count: { _all: 3 } },
        { attributionStatus: "AMBIGUOUS", ignoredFromCampaignMetrics: false, _count: { _all: 1 } },
        { attributionStatus: "NO_MATCH", ignoredFromCampaignMetrics: true, _count: { _all: 1 } },
      ] },
    });
    const period = { key: "30d", label: "30 dias", dateFrom: at("2026-08-01T00:00:00Z"), dateTo: at("2026-08-31T00:00:00Z") };
    const result = await repository.getPromotionsPerformanceOverview({
      marketplaceAccountIds: ["account-1", "account-2"],
      period,
    });
    assert.equal(result.summary.revenue, 150);
    assert.equal(result.summary.campaignsWithSales, 2);
    assert.equal(result.summary.campaignsWithoutSales, 1);
    assert.equal(result.byOrigin.find((row) => row.origin === "seller")!.campaignsCount, 2);
    assert.equal(result.lowMarginProducts[0]!.mlItemId, "MLB2");
    assert.deepEqual(result.attributionQuality, {
      attributedItemsCount: 3,
      ambiguousItemsCount: 1,
      unattributedItemsCount: 1,
      ignoredItemsCount: 1,
      totalItemsCount: 5,
      attributionRate: 60,
    });
  });

  it("retorna overview vazio sem filtro temporal nem divisão por zero", async () => {
    const { repository, calls } = createRepository();
    const result = await repository.getPromotionsPerformanceOverview({
      marketplaceAccountIds: ["account-1"],
      period: {
        key: "all",
        label: "Todo o período",
        dateFrom: null,
        dateTo: null,
      },
    });

    assert.equal(result.summary.profitMargin, 0);
    assert.equal(result.summary.discountEfficiency, null);
    assert.equal(result.summary.meliSharePercent, 0);
    assert.equal(result.attributionQuality.attributionRate, 0);
    const promotionFind = calls.find(
      (call) => call.model === "promotion" && call.method === "findMany",
    )!;
    assert.equal(promotionFind.args.where.OR.length, 3);
    const quality = calls.find(
      (call) =>
        call.model === "orderPromotionAttribution" && call.method === "groupBy",
    )!;
    assert.equal("soldAt" in quality.args.where, false);
  });
});
