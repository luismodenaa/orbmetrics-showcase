import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ItemRepository } from "@orbmetrics/core/items/item.repository";

type Options = {
  findMany?: (...args: any[]) => unknown;
  findFirst?: (...args: any[]) => unknown;
  count?: (...args: any[]) => unknown;
};

function createRepository(options: Options = {}) {
  const calls: Array<{ model: string; method: string; args: unknown[] }> = [];
  const invoke = async (
    model: string,
    method: string,
    args: unknown[],
    fallback: unknown,
    override?: (...args: any[]) => unknown,
  ) => {
    calls.push({ model, method, args });
    return override ? override(...args) : fallback;
  };
  const item = {
    upsert: (...args: unknown[]) => invoke("item", "upsert", args, { id: "item-1" }),
    findMany: (...args: unknown[]) => invoke("item", "findMany", args, [], options.findMany),
    findUnique: (...args: unknown[]) => invoke("item", "findUnique", args, { id: "item-1" }),
    findFirst: (...args: unknown[]) => invoke("item", "findFirst", args, null, options.findFirst),
    count: (...args: unknown[]) => invoke("item", "count", args, 0, options.count),
    update: (...args: unknown[]) => invoke("item", "update", args, { id: "item-1" }),
    updateMany: (...args: unknown[]) => invoke("item", "updateMany", args, { count: 2 }),
    deleteMany: (...args: unknown[]) => invoke("item", "deleteMany", args, { count: 1 }),
  };
  const itemVariation = {
    findMany: (...args: unknown[]) => invoke("itemVariation", "findMany", args, [
      { externalVariationId: "var-1", cost: 12 },
    ]),
    deleteMany: (...args: unknown[]) => invoke("itemVariation", "deleteMany", args, { count: 1 }),
    createMany: (...args: unknown[]) => invoke("itemVariation", "createMany", args, { count: 1 }),
    updateMany: (...args: unknown[]) => invoke("itemVariation", "updateMany", args, { count: 1 }),
  };
  const itemVisitCollectionState = {
    upsert: (...args: unknown[]) => invoke("itemVisitCollectionState", "upsert", args, { coverageStartDate: new Date("2026-10-20T00:00:00.000Z"), cursor: null }),
    findMany: (...args: unknown[]) => invoke("itemVisitCollectionState", "findMany", args, [{ marketplaceAccountId: "account-1", coverageStartDate: new Date("2026-10-20T00:00:00.000Z") }]),
    update: (...args: unknown[]) => invoke("itemVisitCollectionState", "update", args, {}),
  };
  const prisma = {
    item,
    itemVariation,
    itemVisitCollectionState,
    $transaction: async (work: unknown) => {
      calls.push({ model: "prisma", method: "$transaction", args: [work] });
      return typeof work === "function"
        ? (work as (tx: { item: typeof item; itemVariation: typeof itemVariation }) => unknown)({ item, itemVariation })
        : Promise.all(work as Promise<unknown>[]);
    },
  };
  return { calls, repository: new ItemRepository(prisma as never) };
}

const itemRow = {
  id: "item-1",
  externalId: "MLB1",
  title: "Produto",
  sku: null,
  variations: [{
    externalVariationId: "var-1",
    sku: " SKU-1 ",
    sellerCustomField: " custom ",
    attributeCombinations: [
      { id: "COLOR", name: "Cor", valueId: "BLUE", valueName: "Azul" },
      null,
      "invalid",
    ],
    availableQty: 2,
    soldQty: 1,
    price: 50,
    cost: 12,
  }],
  _count: { variations: 1 },
};

describe("ItemRepository", () => {
  it("persiste a data inicial e o cursor da coleta por conta", async () => {
    const { repository, calls } = createRepository();
    const start = new Date("2026-10-20T00:00:00.000Z");
    const state = await repository.getOrCreateItemVisitCollectionState("account-1", start);
    assert.deepEqual(state, { coverageStartDate: start, cursor: null });
    await repository.updateItemVisitCollectionCursor("account-1", "MLB-20");
    assert.deepEqual(calls.filter((call) => call.model === "itemVisitCollectionState").map((call) => call.args[0]), [
      { where: { marketplaceAccountId: "account-1" }, create: { marketplaceAccountId: "account-1", coverageStartDate: start }, update: {}, select: { coverageStartDate: true, cursor: true } },
      { where: { marketplaceAccountId: "account-1" }, data: { cursor: "MLB-20" } },
    ]);
  });
  it("lê o início da coleta apenas das contas solicitadas", async () => {
    const { repository, calls } = createRepository();
    assert.deepEqual(await repository.findItemVisitCollectionStarts([]), []);
    assert.deepEqual(await repository.findItemVisitCollectionStarts(["account-1"]), [{ marketplaceAccountId: "account-1", coverageStartDate: new Date("2026-10-20T00:00:00.000Z") }]);
    assert.deepEqual(calls.filter((call) => call.model === "itemVisitCollectionState").map((call) => call.args[0]), [
      { where: { marketplaceAccountId: { in: ["account-1"] } }, select: { marketplaceAccountId: true, coverageStartDate: true } },
    ]);
  });
  it("pagina a varredura ML por cursor e restringe catálogo ao owner e contas autorizadas", async () => {
    const { calls, repository } = createRepository({ findMany: (args) => args.take
      ? [{ externalId: "MLB-1" }, { externalId: "MLB-2" }, { externalId: "MLB-3" }]
      : [] });
    const page = await repository.findActiveVisitScanPage("account-1", "MLB-0", 2);
    assert.deepEqual(page, { itemIds: ["MLB-1", "MLB-2"], nextCursor: "MLB-2" });
    assert.deepEqual((calls[0]!.args[0] as any).where, { marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", status: "active", externalId: { gt: "MLB-0" } });
    assert.deepEqual(await repository.findActiveDiagnosticCatalog("user-1", []), []);
    await repository.findActiveDiagnosticCatalog("user-1", ["account-1"]);
    assert.deepEqual((calls[1]!.args[0] as any).where, { userId: "user-1", marketplaceAccountId: { in: ["account-1"] }, marketplace: "MERCADO_LIVRE", status: "active" });
    const { calls: terminalCalls, repository: terminalRepository } = createRepository({ findMany: () => [{ externalId: "MLB-9" }] });
    assert.deepEqual(await terminalRepository.findActiveVisitScanPage("account-1", null, 100), { itemIds: ["MLB-9"], nextCursor: null });
    assert.equal((terminalCalls[0]!.args[0] as any).take, 21);
    assert.equal((terminalCalls[0]!.args[0] as any).where.externalId, undefined);
    assert.deepEqual(await terminalRepository.findActiveVisitScanPage("account-1", null, 0), { itemIds: ["MLB-9"], nextCursor: null });
    assert.equal((terminalCalls[1]!.args[0] as any).take, 2);
  });
  it("faz upsert transacional preservando custo das variações", async () => {
    const { calls, repository } = createRepository();
    const result = await repository.upsert({
      externalId: "MLB1",
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: "account-1",
      userId: "user-1",
      title: "Produto",
      price: 100,
      status: "active",
      thumbnail: null,
      availableQty: 3,
      soldQty: 1,
      visits: 8,
      healthScore: 0.9,
      sku: "SKU",
      variations: [{
        externalVariationId: "var-1",
        sku: " SKU-1 ",
        sellerCustomField: " ",
        attributeCombinations: [],
        availableQty: 2,
        soldQty: 1,
        price: 50,
        pictureIds: ["pic-1"],
        inventoryId: "inventory-1",
        userProductId: "product-1",
      }],
    } as never);
    assert.equal(result.id, "item-1");
    const createMany = calls.find((call) => call.model === "itemVariation" && call.method === "createMany")!;
    assert.equal((createMany.args[0] as any).data[0].cost, 12);
    assert.equal((createMany.args[0] as any).data[0].sellerCustomField, null);

    await repository.upsertMany([{ externalId: "MLB2", marketplace: "SHOPEE", marketplaceAccountId: "account-1", variations: [] } as never]);
    assert.equal(calls.filter((call) => call.model === "item" && call.method === "upsert").length, 2);
  });

  it("delega leituras básicas com escopo e ordenação", async () => {
    const { calls, repository } = createRepository();
    await repository.findByUserId("user-1", "active", "MERCADO_LIVRE");
    await repository.findByUserId("user-1");
    await repository.findById("item-1");
    await repository.getTopByRevenue("user-1", 3, "SHOPEE");
    await repository.findByMarketplaceAccountId("account-1");
    await repository.deleteByMarketplaceAccountId("account-1");
    assert.equal(calls.filter((call) => call.model === "item" && call.method === "findMany").length, 4);
    assert.equal(calls.some((call) => call.method === "deleteMany"), true);
  });

  it("pagina candidatos e limita valores fora da faixa", async () => {
    let countCall = 0;
    const { repository } = createRepository({
      count: () => (++countCall === 1 ? 205 : 0),
      findMany: () => [{ id: "item-1" }],
    });
    assert.deepEqual(await repository.findPromotionCandidateItems("account-1", {
      page: 99,
      limit: 500,
      search: " produto ",
      onlyWithCost: true,
    }), { items: [{ id: "item-1" }], total: 205, page: 3, limit: 100, totalPages: 3 });
    assert.deepEqual(await repository.findPromotionCandidateItems("account-1", {
      page: -1,
      limit: 0,
      search: " ",
      onlyWithCost: false,
    }), { items: [], total: 0, page: 1, limit: 1, totalPages: 1 });
  });

  it("resolve buscas de catálogo, páginas e candidatos de visitas", async () => {
    const { calls, repository } = createRepository({
      findMany: () => [{ externalId: "MLB1" }, { externalId: "MLB2" }],
    });
    assert.deepEqual(await repository.findExternalIdsByCatalogSearch("user-1", " ", {}), []);
    assert.deepEqual(await repository.findExternalIdsByCatalogSearch("user-1", "abc", { externalIds: [] }), []);
    assert.deepEqual(await repository.findExternalIdsByCatalogSearch("user-1", " abc ", {
      accountIds: ["account-1"], marketplace: "SHOPEE", externalIds: ["MLB1"],
    }), ["MLB1", "MLB2"]);
    await repository.findExternalIdsByCatalogSearch("user-1", "abc", {
      marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
    });
    assert.deepEqual(await repository.findExternalIdsPageByMarketplaceAccountId("account-1", { skip: 2, take: 10 }), ["MLB1", "MLB2"]);
    assert.deepEqual(await repository.findItemVisitRefreshCandidates("account-1", 500), ["MLB1", "MLB2"]);
    assert.equal(calls.filter((call) => call.method === "findMany").length, 4);
  });

  it("sincroniza automação de preço em chunks e calcula totais", async () => {
    const { calls, repository } = createRepository();
    const ids = Array.from({ length: 1001 }, (_, index) => `MLB${index}`);
    const syncedAt = new Date("2026-08-21T12:00:00.000Z");
    assert.deepEqual(await repository.updatePriceAutomationStateForAccount(
      "account-1",
      [...ids, "MLB0"],
      syncedAt,
    ), { totalItems: 2, automatedItems: 4, manualItems: 0, syncedAt });
    assert.equal(calls.filter((call) => call.method === "updateMany" && call.model === "item").length, 3);
    assert.deepEqual(await repository.findExistingExternalIds(["MLB1"], "MERCADO_LIVRE", "account-1"), new Set());
  });

  it("monta filtros, estatísticas e editores de SKU sem perder variações", async () => {
    let count = 0;
    const { calls, repository } = createRepository({
      findMany: () => [itemRow],
      findFirst: () => itemRow,
      count: () => ++count,
    });
    const page = await repository.findManyWithFilters("user-1", {
      page: 2,
      limit: 10,
      listingStatus: "active",
      accountIds: ["account-1"],
      search: " Produto ",
      noCost: true,
    });
    assert.equal(page.items[0].hasVariations, true);
    assert.deepEqual(page.items[0].variationSkusPreview, [" SKU-1 "]);
    assert.deepEqual(page.stats, { withoutSku: 2, withoutCost: 3 });

    await repository.findManyWithFilters("user-1", {
      listingStatus: "paused",
      marketplaceAccountId: "account-1",
      marketplace: "MERCADO_LIVRE",
      name: "Nome",
      minCost: 10,
      maxCost: 20,
    });
    await repository.findAllWithFiltersForExport("user-1", { sku: "SKU" });
    await repository.countActiveForAnalytics("user-1", { marketplace: "SHOPEE", sku: " SKU " });
    await repository.countActiveForAnalytics("user-1", { accountIds: ["account-1"] });

    const editor = await repository.findSkuEditorById("item-1", "user-1");
    assert.equal(editor!.variations[0].attributeCombinations.length, 1);
    assert.equal((await repository.findListRowById("item-1", "user-1"))!.variationCount, 1);
    assert.equal(calls.some((call) => call.method === "findFirst"), true);
  });

  it("atualiza custos e SKUs simples, variantes e em lote", async () => {
    const { calls, repository } = createRepository({ findFirst: () => itemRow });
    assert.equal((await repository.updateCostData("item-1", "user-1", { cost: 20 })).id, "item-1");
    assert.equal((await repository.updateItemSku("item-1", "user-1", null)).id, "item-1");
    assert.equal((await repository.updateVariationSkus("item-1", "user-1", [
      { externalVariationId: "var-1", sku: " SKU-2 " },
      { externalVariationId: "var-2", sku: " " },
    ])).id, "item-1");
    assert.equal((await repository.updateVariationCosts("item-1", "user-1", [
      { externalVariationId: "var-1", cost: 15 },
      { externalVariationId: "var-2" },
    ])).id, "item-1");
    await repository.bulkUpdateBySku("user-1", Array.from({ length: 101 }, (_, index) => ({
      sku: `SKU-${index}`, marketplaceAccountId: "account-1", cost: index,
    })));
    assert.equal(calls.filter((call) => call.method === "$transaction").length >= 4, true);
  });

  it("trata listas vazias e aplica escopo às consultas financeiras", async () => {
    const { calls, repository } = createRepository({
      findMany: () => [{
        externalId: "MLB1",
        price: 100,
        priceAutomationEnabled: true,
        priceAutomationSyncedAt: new Date("2026-08-21T12:00:00.000Z"),
        _count: { variations: 2 },
      }],
    });
    assert.deepEqual(await repository.findByExternalIds([]), []);
    assert.deepEqual(await repository.findByExternalIdsForScope("user-1", [], {}), []);
    assert.deepEqual(await repository.findOrderFinancialsByExternalIdsForScope("user-1", ["MLB1"], []), []);
    assert.deepEqual(await repository.findCostsByExternalIdsForScope("user-1", [], {}), []);
    assert.deepEqual(await repository.findByExternalIdsForAccount([], "account-1"), []);
    assert.deepEqual(await repository.findPromotionPriceMutationEligibilityForAccount([], "account-1"), []);

    await repository.findByExternalIds(["MLB1"]);
    await repository.findByExternalIdsForScope("user-1", ["MLB1"], { accountIds: ["account-1"] });
    await repository.findByExternalIdsForScope("user-1", ["MLB1"], { marketplace: "SHOPEE" });
    await repository.findOrderFinancialsByExternalIdsForScope("user-1", ["MLB1"], ["account-1"]);
    await repository.findCostsByExternalIdsForScope("user-1", ["MLB1"], { accountIds: ["account-1"] });
    await repository.findCostsByExternalIdsForScope("user-1", ["MLB1"], { marketplace: "MERCADO_LIVRE" });
    await repository.findCostsByExternalIdsForScope("user-1", ["MLB1"], {});
    await repository.findByExternalIdsForAccount(["MLB1"], "account-1");
    assert.deepEqual(await repository.findPromotionPriceMutationEligibilityForAccount(["MLB1"], "account-1"), [{
      externalId: "MLB1",
      price: 100,
      priceAutomationEnabled: true,
      priceAutomationSyncedAt: new Date("2026-08-21T12:00:00.000Z"),
      variationCount: 2,
    }]);
    await repository.updatePriceByExternalIdForAccount("account-1", "MLB1", 90);
    await repository.bulkUpdateCostData("user-1", [
      { externalId: "MLB1", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "account-1", cost: 10 },
      { externalId: "MLB1", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "account-1", externalVariationId: "var-1", cost: 12 },
      { externalId: "MLB2", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "account-1" },
    ]);
    assert.equal(calls.some((call) => call.model === "itemVariation" && call.method === "updateMany"), true);
  });

  it("falha quando a releitura após mutação não encontra o item", async () => {
    const { repository } = createRepository({ findFirst: () => null });
    await assert.rejects(repository.updateCostData("missing", "user-1", {}), /not found after cost/);
    await assert.rejects(repository.updateItemSku("missing", "user-1", "SKU"), /not found after SKU/);
    await assert.rejects(repository.updateVariationSkus("missing", "user-1", []), /not found after variation SKU/);
    await assert.rejects(repository.updateVariationCosts("missing", "user-1", []), /not found after variation cost/);
    assert.equal(await repository.findSkuEditorById("missing", "user-1"), null);
    assert.equal(await repository.findListRowById("missing", "user-1"), null);
  });

  it("normaliza atributos inválidos e defaults de variações", async () => {
    const { calls, repository } = createRepository();
    const internal = repository as any;

    assert.deepEqual(internal._normalizeAttributeCombinations(null), []);
    assert.deepEqual(
      internal._normalizeAttributeCombinations([
        { id: 1, name: null, valueId: {}, valueName: false },
        [],
      ]),
      [{ id: null, name: null, valueId: null, valueName: null }],
    );

    await repository.upsert({
      externalId: "MLB-DEFAULT",
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: "account-1",
      userId: "user-1",
      title: "Produto",
      price: 10,
      status: "active",
      thumbnail: null,
      variations: [{
        externalVariationId: "var-2",
        sku: undefined,
        sellerCustomField: undefined,
        attributeCombinations: [],
        availableQty: 0,
        soldQty: 0,
      }],
    } as never);
    const createMany = calls.find((call) => call.method === "createMany")!;
    const variation = (createMany.args[0] as any).data[0];
    assert.equal(variation.price, null);
    assert.equal(variation.cost, null);
    assert.deepEqual(variation.pictureIds, []);
    assert.equal(variation.inventoryId, null);
    assert.equal(variation.userProductId, null);
  });

  it("cobre filtros parciais e custo ausente no bulk por SKU", async () => {
    const { calls, repository } = createRepository();
    const internal = repository as any;

    assert.equal(internal._resolveCatalogSearchTerm({ name: " Nome " }), "Nome");
    assert.equal(internal._resolveCatalogSearchTerm({ sku: " SKU " }), "SKU");
    assert.equal(internal._resolveCatalogSearchTerm({}), "");
    assert.deepEqual(internal._listingStatusWhere(undefined), {});
    assert.deepEqual(internal._buildWhere("user-1", { minCost: 10 }).OR.length, 2);
    assert.deepEqual(internal._buildWhere("user-1", { maxCost: 20 }).OR.length, 2);

    await repository.bulkUpdateBySku("user-1", [{
      sku: "SKU",
      marketplaceAccountId: "account-1",
    }]);
    const updates = calls.filter((call) => call.method === "updateMany");
    assert.deepEqual((updates[0]!.args[0] as any).data, {});
    assert.deepEqual((updates[1]!.args[0] as any).data, {});
  });
});
