import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { ItemService } from "@orbmetrics/core/items/item.service";

type Method = (...args: any[]) => unknown;

function createHarness(options: {
  repository?: Record<string, Method>;
  editor?: Record<string, any> | null;
  integration?: Record<string, Method>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const tracked = (
    target: string,
    methods: Record<string, Method>,
    defaults: Record<string, unknown> = {},
  ) =>
    new Proxy(methods, {
      get(source, property: string) {
        if (property === "then") return undefined;
        return (...args: unknown[]) => {
          calls.push({ target, method: property, args });
          return Promise.resolve(
            property in source ? source[property](...args) : defaults[property],
          );
        };
      },
    });

  const editor = options.editor === undefined
    ? {
        item: {
          id: "item-1",
          externalId: "MLB1",
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.MERCADO_LIVRE,
          hasVariations: false,
        },
        variations: [],
      }
    : options.editor;
  const repository = tracked("repository", {
    findSkuEditorById: () => editor,
    findByUserId: () => [],
    getTopByRevenue: () => [],
    findByMarketplaceAccountId: () => [],
    findManyWithFilters: () => ({ items: [], total: 0 }),
    updateCostData: () => ({ id: "item-1" }),
    updateItemSku: (_id: string, _userId: string, sku: string | null) => ({ id: "item-1", sku }),
    updateVariationSkus: () => ({ id: "item-1" }),
    updateVariationCosts: () => ({ id: "item-1" }),
    bulkUpdateCostData: () => undefined,
    bulkUpdateBySku: () => undefined,
    findAllWithFiltersForExport: () => [],
    ...options.repository,
  });
  const integration = tracked("integration", {
    updateItemSellerSkus: () => undefined,
    ...options.integration,
  });
  const service = new ItemService(
    repository as never,
    tracked("cache", {}, { delPattern: undefined }) as never,
    tracked("scope", {}, { resolve: ["account-1"] }) as never,
    { resolve: () => integration } as never,
    tracked("snapshots", {}, { markAllStaleForUser: undefined }) as never,
  );
  return { service, calls };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("ItemService", () => {
  it("delega consultas e aplica o escopo resolvido aos filtros", async () => {
    const { service, calls } = createHarness();
    await service.getActiveItems("user-1", Marketplace.MERCADO_LIVRE);
    await service.getTopItems("user-1");
    await service.findByMarketplaceAccountId("account-1");
    await service.listWithFilters("user-1", {
      companyId: "company-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      marketplaceAccountId: "account-1",
    });
    assert.deepEqual(calls.find((call) => call.method === "findByUserId")?.args, ["user-1", "active", Marketplace.MERCADO_LIVRE]);
    assert.deepEqual(calls.find((call) => call.method === "getTopByRevenue")?.args, ["user-1", 10, undefined]);
    assert.deepEqual((calls.find((call) => call.method === "findManyWithFilters")?.args[1] as any).accountIds, ["account-1"]);
  });

  it("atualiza custo e invalida todas as visões derivadas", async () => {
    const { service, calls } = createHarness();
    assert.equal((await service.updateCostData("item-1", "user-1", { cost: 42 }) as any).id, "item-1");
    assert.deepEqual(
      calls.filter((call) => call.target === "cache").map((call) => call.args[0]),
      ["dashboard:user-1:*", "dashboard:heatmap:user-1:*", "orders-stats:user-1:*", "ads:user-1:*"],
    );
    assert.equal(calls.some((call) => call.method === "markAllStaleForUser"), true);
  });

  it("protege editor inexistente e sempre valida o escopo da conta", async () => {
    const missing = createHarness({ editor: null });
    await assert.rejects(missing.service.getSkuEditor("missing", "user-1"), (error) => statusOf(error) === 404);
    const valid = createHarness();
    const result = await valid.service.getSkuEditor("item-1", "user-1");
    assert.equal(result.item.externalId, "MLB1");
    assert.deepEqual(valid.calls.find((call) => call.target === "scope")?.args[1], {
      marketplace: Marketplace.MERCADO_LIVRE,
      marketplaceAccountId: "account-1",
    });
  });

  it("atualiza SKU simples normalizado no marketplace e no banco", async () => {
    const { service, calls } = createHarness();
    const result = await service.updateSkuData("item-1", "user-1", { sku: " SKU-1 " });
    assert.equal(result.sku, "SKU-1");
    assert.deepEqual(calls.find((call) => call.method === "updateItemSellerSkus")?.args[2], { sku: "SKU-1" });

    const cleared = createHarness();
    assert.equal((await cleared.service.updateSkuData("item-1", "user-1", { sku: " " })).sku, null);
    await assert.rejects(
      service.updateSkuData("item-1", "user-1", { variations: [{ externalVariationId: "v1", sku: "A" }] }),
      (error) => statusOf(error) === 400,
    );
  });

  it("atualiza somente variações informadas e preserva as demais", async () => {
    const editor = {
      item: {
        id: "item-1", externalId: "MLB1", marketplaceAccountId: "account-1",
        marketplace: Marketplace.MERCADO_LIVRE, hasVariations: true,
      },
      variations: [
        { externalVariationId: "v1", sku: "OLD-1" },
        { externalVariationId: "v2", sku: "OLD-2" },
      ],
    };
    const { service, calls } = createHarness({ editor });
    await service.updateSkuData("item-1", "user-1", {
      variations: [{ externalVariationId: "v1", sku: " NEW-1 " }],
    });
    assert.deepEqual(calls.find((call) => call.method === "updateItemSellerSkus")?.args[2], {
      variations: [
        { externalVariationId: "v1", sku: "NEW-1", updateSku: true },
        { externalVariationId: "v2", sku: "OLD-2", updateSku: false },
      ],
    });

    await assert.rejects(service.updateSkuData("item-1", "user-1", {}), (error) => statusOf(error) === 400);
    await assert.rejects(service.updateSkuData("item-1", "user-1", { sku: "INVALID", variations: [{ externalVariationId: "v1" }] }), (error) => statusOf(error) === 400);
    await assert.rejects(service.updateSkuData("item-1", "user-1", { variations: [{ externalVariationId: "foreign" }] }), (error) => statusOf(error) === 400);
  });

  it("atualiza custos por variação somente quando pertencem ao item", async () => {
    const editor = {
      item: { id: "item-1", externalId: "MLB1", marketplaceAccountId: "account-1", marketplace: Marketplace.MERCADO_LIVRE, hasVariations: true },
      variations: [{ externalVariationId: "v1", sku: null }],
    };
    const valid = createHarness({ editor });
    assert.equal((await valid.service.updateVariationCosts("item-1", "user-1", [{ externalVariationId: "v1", cost: 10 }]) as any).id, "item-1");
    await assert.rejects(valid.service.updateVariationCosts("item-1", "user-1", [{ externalVariationId: "foreign", cost: 10 }]), (error) => statusOf(error) === 400);
    const simple = createHarness();
    await assert.rejects(simple.service.updateVariationCosts("item-1", "user-1", []), (error) => statusOf(error) === 400);
  });

  it("valida cada conta distinta no bulk de custo e revalida marketplace divergente", async () => {
    const { service, calls } = createHarness();
    await service.bulkUpdateCostData("user-1", [
      { externalId: "1", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "a1", cost: 1 },
      { externalId: "2", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "a1", cost: 2 },
      { externalId: "3", marketplace: "SHOPEE", marketplaceAccountId: "a1", cost: 3 },
      { externalId: "4", marketplace: "SHOPEE", marketplaceAccountId: "a2", cost: 4 },
    ]);
    assert.equal(calls.filter((call) => call.target === "scope").length, 3);
    assert.equal(calls.some((call) => call.method === "bulkUpdateCostData"), true);
  });

  it("valida todas as contas do bulk por SKU e invalida caches", async () => {
    const { service, calls } = createHarness();
    await service.bulkUpdateBySku("user-1", [
      { sku: "A", marketplaceAccountId: "a1", cost: 1 },
      { sku: "B", marketplaceAccountId: "a2", cost: null },
    ]);
    assert.equal(calls.filter((call) => call.target === "scope").length, 2);
    assert.equal(calls.filter((call) => call.target === "cache").length, 4);
  });

  it("exporta produto simples e variações em XLSX válido", async () => {
    const { service } = createHarness({
      repository: {
        findAllWithFiltersForExport: () => [
          {
            externalId: "MLB1", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "a1",
            sku: "SKU-1", title: "Simples", cost: 20, variations: [],
          },
          {
            externalId: "MLB2", marketplace: "MERCADO_LIVRE", marketplaceAccountId: "a1",
            sku: null, title: "Variável", cost: null,
            variations: [{ externalVariationId: "v1", sku: "SKU-V1", cost: 30 }],
          },
        ],
      },
    });
    const buffer = await service.exportXlsx("user-1", {});
    assert.equal(Buffer.isBuffer(buffer), true);
    assert.equal(buffer.subarray(0, 2).toString(), "PK");
    assert.equal(buffer.length > 1000, true);
  });
});
