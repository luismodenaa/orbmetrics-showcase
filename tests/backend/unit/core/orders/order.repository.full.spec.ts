import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OrderRepository } from "@orbmetrics/core/orders/order.repository";

function createRepository(options: {
  findMany?: (...args: any[]) => unknown;
  groupBy?: (...args: any[]) => unknown;
  count?: (...args: any[]) => unknown;
  queryRaw?: (...args: any[]) => unknown;
  aggregate?: unknown;
  itemIds?: string[];
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const order = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ method, args });
      if (method === "findMany") return options.findMany?.(...args) ?? [];
      if (method === "groupBy") return options.groupBy?.(...args) ?? [];
      if (method === "count") return options.count?.(...args) ?? 0;
      if (method === "aggregate") return options.aggregate ?? { _sum: { shippingCost: null } };
      if (method === "upsert") return { id: "order-1" };
      if (method === "updateMany" || method === "deleteMany") return { count: 1 };
      return null;
    },
  });
  const prisma: any = {
    order,
    // Forma de função: a escrita do pedido roda dentro da transação do ledger (o cliente transacional expõe order).
    $transaction: async (work: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) => {
      if (typeof work === "function") return work({ order });
      calls.push({ method: "$transaction", args: [work] });
      return Promise.all(work);
    },
    $queryRaw: async (...args: unknown[]) => {
      calls.push({ method: "$queryRaw", args });
      return options.queryRaw?.(...args) ?? [];
    },
  };
  const itemRepository = {
    findExternalIdsByCatalogSearch: async (...args: unknown[]) => {
      calls.push({ method: "findExternalIdsByCatalogSearch", args });
      return options.itemIds ?? [];
    },
  };
  return { calls, repository: new OrderRepository(prisma as never, itemRepository as never, { lockOwner: async () => undefined, recordOrderInTransaction: async () => undefined } as never) };
}

describe("OrderRepository | superfície completa", () => {
  it("faz upsert normalizando valores financeiros e comprador", async () => {
    const { calls, repository } = createRepository();
    const financialSyncedAt = new Date("2026-08-24T12:00:00.000Z");
    await repository.upsert({
      externalId: "order-1", marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
      userId: "user-1", buyerId: 123, status: "paid", totalAmount: 100,
      orderItems: [], dateCreated: new Date(), dateLastUpdated: new Date(),
      financialSyncedAt, financialDetails: { fee: 10 }, marketplaceFeeAmount: 10,
    } as never);
    const input = calls[0].args[0] as any;
    assert.equal(input.create.buyerId, "123");
    assert.equal(input.create.shippingCost, 0);
    assert.equal(input.create.shippingCostSyncedAt, null);
    assert.equal(input.create.destinationStateCode, null);
    assert.equal(input.update.financialDetails.fee, 10);
    assert.equal(input.update.shippingCostSyncedAt, undefined);

    await repository.upsert({
      externalId: "order-2", marketplaceAccountId: "account-1", marketplace: "SHOPEE",
      buyerId: null, orderItems: [], dateLastUpdated: new Date(),
    } as never);
    assert.equal((calls[1].args[0] as any).update.financialDetails, undefined);
    assert.equal((calls[1].args[0] as any).create.shippingCostSyncedAt, null);
    await repository.upsert({
      externalId: "order-shopee-financial",
      marketplaceAccountId: "account-1",
      marketplace: "SHOPEE",
      orderItems: [],
      shippingCost: 0,
      financialSyncedAt,
      financialDetails: { actual_shipping_fee: 0 },
      dateLastUpdated: new Date(),
    } as never);
    assert.equal(
      (calls[2].args[0] as any).create.shippingCostSyncedAt,
      financialSyncedAt,
    );
    assert.equal(
      (calls[2].args[0] as any).update.shippingCostSyncedAt,
      financialSyncedAt,
    );
    await repository.upsert({
      externalId: "order-defaults",
      marketplaceAccountId: "account-1",
      marketplace: "MERCADO_LIVRE",
      orderItems: [],
      financialSyncedAt: new Date(),
      dateLastUpdated: new Date(),
    } as never);
    assert.equal((calls[3].args[0] as any).update.marketplaceFeeAmount, 0);
    await repository.upsertMany([{ externalId: "order-3", marketplaceAccountId: "account-1", marketplace: "SHOPEE", orderItems: [] } as never]);
  });

  it("delega consultas básicas com filtros opcionais", async () => {
    const { calls, repository } = createRepository();
    const from = new Date("2026-08-01T00:00:00.000Z");
    const to = new Date("2026-08-31T00:00:00.000Z");
    await repository.findByUserId("user-1", { marketplace: "MERCADO_LIVRE", status: "paid", dateFrom: from, dateTo: to }, 10, 5);
    await repository.findByUserId("user-1", { dateFrom: from });
    await repository.findByUserId("user-1", { dateTo: to });
    await repository.findByUserId("user-1");
    await repository.countByUserId("user-1", "SHOPEE");
    await repository.countByUserId("user-1");
    await repository.findByMarketplaceAccountId("account-1");
    await repository.findByExternalIdForUser("user-1", "account-1", "order-1");
    await repository.deleteByMarketplaceAccountId("account-1");
    assert.equal(calls.some((call) => call.method === "findFirst"), true);
  });

  it("atualiza frete individual e em lote sem transação vazia", async () => {
    const { calls, repository } = createRepository();
    await repository.updateShippingCost("account-1", "order-1", 12.5);
    await repository.updateShippingCostAllocations("account-1", []);
    await repository.updateShippingCostAllocations("account-1", [
      { externalId: "order-1", shippingCost: 5 },
      { externalId: "order-2", shippingCost: 7.5 },
    ]);
    assert.equal(calls.filter((call) => call.method === "updateMany").length, 3);
    assert.equal(calls.filter((call) => call.method === "$transaction").length, 1);
  });

  it("atualiza UF por shipment com deduplicação e ignora entradas inválidas", async () => {
    const { calls, repository } = createRepository();
    await repository.updateDestinationStates("account-1", []);
    await repository.updateDestinationStates("account-1", [
      { shippingId: "shipment-1", destinationStateCode: "SP" },
      { shippingId: "shipment-1", destinationStateCode: "RJ" },
      { shippingId: "", destinationStateCode: "MG" },
      { shippingId: "shipment-2", destinationStateCode: "invalid" },
    ]);

    const updates = calls.filter((call) => call.method === "updateMany");
    assert.equal(updates.length, 1);
    assert.equal(calls.filter((call) => call.method === "$transaction").length, 1);
    assert.deepEqual((updates[0]!.args[0] as any).data, {
      destinationStateCode: "RJ",
    });

    await repository.upsert({
      externalId: "order-with-state",
      marketplaceAccountId: "account-1",
      marketplace: "SHOPEE",
      destinationStateCode: "SP",
      orderItems: [],
    } as never);
    const upsert = calls.find(
      (call) =>
        call.method === "upsert" &&
        (call.args[0] as any).create.externalId === "order-with-state",
    );
    assert.equal((upsert?.args[0] as any).update.destinationStateCode, "SP");
  });

  it("deduplica shipping ids e descarta registros sem grupo", async () => {
    const { calls, repository } = createRepository({
      findMany: () => [
        { externalId: "o1", marketplaceAccountId: "a1", shippingId: "s1", totalAmount: 10, orderItems: [] },
        { externalId: "o2", marketplaceAccountId: "a1", shippingId: null, totalAmount: 20, orderItems: [] },
      ],
    });
    assert.deepEqual(await repository.findOrdersByShippingIds("a1", "MERCADO_LIVRE", ["", "s1", "s1"]), [{
      externalId: "o1", marketplaceAccountId: "a1", shippingId: "s1", totalAmount: 10, orderItems: [],
    }]);
    assert.deepEqual(await repository.findOrdersByShippingIds("a1", "MERCADO_LIVRE", [""]), []);
    const query = calls.find((call) => call.method === "findMany")!.args[0] as any;
    assert.deepEqual(query.where.shippingId.in, ["s1"]);
  });

  it("agrega grupos de frete por conta com arredondamento", async () => {
    const { repository } = createRepository({
      groupBy: (input) => input.where.marketplaceAccountId === "a1" ? [
        { marketplaceAccountId: "a1", shippingId: "s1", _count: { _all: 2 }, _sum: { shippingCost: 10.126 } },
        { marketplaceAccountId: "a1", shippingId: null, _count: { _all: 1 }, _sum: { shippingCost: null } },
      ] : [{ marketplaceAccountId: "a2", shippingId: "s2", _count: { _all: 1 }, _sum: { shippingCost: null } }],
    });
    const result = await repository.findShippingGroupSummaries([
      { marketplaceAccountId: "a1", shippingId: "s1" },
      { marketplaceAccountId: "a1", shippingId: "s1" },
      { marketplaceAccountId: "a2", shippingId: "s2" },
      { marketplaceAccountId: "a2", shippingId: null },
    ]);
    assert.deepEqual(result.get("a1:s1"), {
      marketplaceAccountId: "a1", shippingId: "s1", orderCount: 2, totalCost: 10.13,
    });
    assert.equal(result.get("a2:s2")!.totalCost, 0);
    assert.equal((await repository.findShippingGroupSummaries([])).size, 0);
  });

  it("seleciona somente duplicações homogêneas para backfill", async () => {
    const { repository } = createRepository({
      groupBy: () => [
        { marketplaceAccountId: "a1", marketplace: "MERCADO_LIVRE", shippingId: "s1", _count: { _all: 2 }, _sum: { shippingCost: 20.126 }, _min: { shippingCost: 10 }, _max: { shippingCost: 10 } },
        { marketplaceAccountId: "a1", marketplace: "MERCADO_LIVRE", shippingId: "s2", _count: { _all: 1 }, _sum: { shippingCost: 10 }, _min: { shippingCost: 10 }, _max: { shippingCost: 10 } },
        { marketplaceAccountId: "a1", marketplace: "MERCADO_LIVRE", shippingId: "s3", _count: { _all: 2 }, _sum: { shippingCost: 15 }, _min: { shippingCost: 5 }, _max: { shippingCost: 10 } },
        { marketplaceAccountId: "a1", marketplace: "MERCADO_LIVRE", shippingId: "s4", _count: { _all: 2 }, _sum: { shippingCost: null }, _min: { shippingCost: null }, _max: { shippingCost: null } },
      ],
    });
    assert.deepEqual(await repository.findDuplicatedShippingCostGroupsForBackfill({
      userId: "user-1", marketplaceAccountId: "a1", syncedBefore: new Date(), limit: 1,
    }), [{
      marketplaceAccountId: "a1", marketplace: "MERCADO_LIVRE", shippingId: "s1",
      orderCount: 2, shipmentTotalCost: 10, currentDuplicatedCost: 20.13,
    }]);

    await repository.findDuplicatedShippingCostGroupsForBackfill({});
  });

  it("mapeia estados de enriquecimento em estruturas indexadas", async () => {
    let findCall = 0;
    const { repository } = createRepository({
      findMany: () => {
        findCall += 1;
        if (findCall === 1) return [{ externalId: "o1", shippingId: "s1" }];
        if (findCall === 2) return [{ externalId: "o1" }];
        if (findCall === 3) return [{ externalId: "o1", status: "paid" }];
        if (findCall === 4) return [{ externalId: "o1", shippingCost: 12.5 }];
        return [{ externalId: "o1", shippingCost: 12.5, shippingCostSyncedAt: new Date(0) }];
      },
      count: () => 3,
    });
    assert.equal((await repository.findUnenrichedOrders("a1", "MERCADO_LIVRE", 10)).length, 1);
    assert.equal(await repository.countUnenrichedOrders("a1", "MERCADO_LIVRE"), 3);
    assert.deepEqual(await repository.findEnrichedShippingIds("a1", ["o1"]), new Set(["o1"]));
    assert.deepEqual(await repository.findStatusByExternalIds(["o1"], "MERCADO_LIVRE", "a1"), new Map([["o1", "paid"]]));
    assert.deepEqual(await repository.findShippingCostByExternalIds(["o1"], "MERCADO_LIVRE", "a1"), new Map([["o1", 12.5]]));
    assert.equal((await repository.findShippingCostStateByExternalIds(["o1"], "MERCADO_LIVRE", "a1")).get("o1")!.shippingCost, 12.5);
  });

  it("monta listagem com timezone, status e busca por catálogo", async () => {
    let find = 0;
    const { calls, repository } = createRepository({
      itemIds: ["MLB1"],
      queryRaw: () => [{ id: "db-order-1" }],
      findMany: () => ++find === 1 ? [{ id: "order-1" }] : [],
      count: () => 1,
    });
    const result = await repository.findPaginatedForList("user-1", {
      page: 2, limit: 10, accountIds: ["a1"], marketplace: "MERCADO_LIVRE",
      status: "revenue", dateFrom: "2026-08-01", dateTo: "2026-08-02",
      timezone: "America/Sao_Paulo", search: " SKU ",
    } as never);
    assert.equal(result.total, 1);
    const where = (calls.find((call) => call.method === "findMany")!.args[0] as any).where;
    assert.equal(where.AND[0].OR.length, 3);
    assert.equal(where.dateCreated.gte.toISOString(), "2026-08-01T03:00:00.000Z");

    await repository.findPaginatedForList("user-1", {
      marketplaceAccountId: "a1", status: "paid", search: "none",
    } as never);

    await repository.findPaginatedForList("user-1", {
      marketplace: "SHOPEE",
      status: "cancelled",
    } as never);

    const withoutCatalogMatches = createRepository({ itemIds: [] });
    await withoutCatalogMatches.repository.findPaginatedForList("user-1", {
      search: "missing-item",
    } as never);
  });

  it("pagina missingCost via SQL e preserva ordem", async () => {
    let query = 0;
    const { repository } = createRepository({
      queryRaw: () => ++query === 1 ? [{ id: "o1" }, { id: "o2" }] : [{ total: 2n }],
      findMany: () => [{ id: "o1" }, { id: "o2" }],
    });
    assert.deepEqual(await repository.findPaginatedForList("user-1", {
      missingCost: true, page: 1, limit: 20, accountIds: [], status: "revenue",
      dateFrom: "2026-08-01", dateTo: "2026-08-31", search: "50%_off\\",
    } as never), { orders: [{ id: "o1" }, { id: "o2" }], total: 2 });

    let emptyQuery = 0;
    const empty = createRepository({ queryRaw: () => ++emptyQuery === 1 ? [] : [] });
    assert.deepEqual(await empty.repository.findPaginatedForList("user-1", {
      missingCost: true, marketplaceAccountId: "a1",
    } as never), { orders: [], total: 0 });

    let marketplaceQuery = 0;
    const marketplace = createRepository({
      queryRaw: () => ++marketplaceQuery === 1 ? [] : [{ total: 0n }],
    });
    await marketplace.repository.findPaginatedForList("user-1", {
      missingCost: true,
      marketplace: "MERCADO_LIVRE",
    } as never);
  });

  it("consulta métricas canônicas e soma frete arredondado", async () => {
    const from = new Date("2026-08-01T00:00:00.000Z");
    const to = new Date("2026-08-31T00:00:00.000Z");
    const { calls, repository } = createRepository({ aggregate: { _sum: { shippingCost: 10.126 } } });
    await repository.findConfirmedOrdersForMetrics("user-1", from, to, "MERCADO_LIVRE", undefined, true);
    await repository.findConfirmedOrdersForMetrics("user-1", from, to, undefined, ["a1"]);
    await repository.findConfirmedOrdersForMetrics("user-1", from, to);
    await repository.findRecentConfirmedOrdersForMarketplaceFeeEstimate("user-1", "a1", from, to, 10);
    await repository.findRecentConfirmedOrdersForPromotionItemEstimates("a1", 5_000);
    await repository.findRecentConfirmedOrdersForPromotionItemEstimates("a1", 0);
    assert.equal(await repository.sumShippingForMetrics("user-1", from, to, "SHOPEE"), 10.13);
    await repository.findCreatedDatesForHeatmap("user-1", from, to, "MERCADO_LIVRE");
    await repository.findCreatedDatesForHeatmap("user-1", from, to, undefined, ["a1"]);
    await repository.findCreatedDatesForHeatmap("user-1", from, to);
    assert.equal(calls.filter((call) => call.method === "findMany").length >= 7, true);

    const withoutShipping = createRepository();
    assert.equal(
      await withoutShipping.repository.sumShippingForMetrics("user-1", from, to),
      0,
    );
  });
});
