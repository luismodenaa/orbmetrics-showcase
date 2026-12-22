import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarketplaceAccountTaxService } from "@orbmetrics/core/marketplace-accounts/marketplace-account-tax.service";

function createService(histories: Record<string, unknown>[] = [], rate?: number) {
  const repository = {
    findTaxHistoriesByAccountIds: async () => histories,
    findById: async () => rate === undefined ? null : { taxRatePercent: rate },
  };
  return new MarketplaceAccountTaxService(repository as never);
}

const histories = [
  { marketplaceAccountId: "account-1", effectiveFrom: new Date("2026-01-01T00:00:00.000Z"), taxRatePercent: 5 },
  { marketplaceAccountId: "account-1", effectiveFrom: new Date("2026-07-01T00:00:00.000Z"), taxRatePercent: 10 },
  { marketplaceAccountId: "account-zero", effectiveFrom: new Date("2026-01-01T00:00:00.000Z"), taxRatePercent: 0 },
];

describe("MarketplaceAccountTaxService", () => {
  it("resolve alíquota pela data de fechamento e arredonda total", async () => {
    const service = createService(histories);
    const orders = [
      { marketplaceAccountId: "account-1", totalAmount: 100.05, dateCreated: new Date("2026-02-01T00:00:00.000Z") },
      { marketplaceAccountId: "account-1", totalAmount: 50, dateCreated: new Date("2026-06-01T00:00:00.000Z"), dateClosed: new Date("2026-08-01T00:00:00.000Z") },
      { marketplaceAccountId: "missing", totalAmount: 999, dateCreated: new Date() },
    ];
    assert.equal(await service.sumTaxesForOrders(orders), 10);
    const resolve = await service.createTaxAmountResolver(orders);
    assert.equal(resolve(orders[0]), 5.0025);
    assert.equal(resolve(orders[2]), 0);
  });

  it("usa alíquota mais antiga retroativamente e ignora taxa zero", async () => {
    const service = createService(histories);
    const before = { marketplaceAccountId: "account-1", totalAmount: 100, dateCreated: new Date("2025-01-01T00:00:00.000Z") };
    const zero = { marketplaceAccountId: "account-zero", totalAmount: 100, dateCreated: new Date("2026-02-01T00:00:00.000Z") };
    assert.equal(await service.sumTaxesForOrders([before, zero]), 5);
  });

  it("indexa imposto por pedido", async () => {
    const service = createService(histories);
    assert.deepEqual(await service.sumTaxesByOrderId([
      { id: "o1", marketplaceAccountId: "account-1", totalAmount: 19.99, dateCreated: new Date("2026-08-01T00:00:00.000Z") },
      { id: "o2", marketplaceAccountId: "missing", totalAmount: 100, dateCreated: new Date() },
    ]), new Map([["o1", 2], ["o2", 0]]));
  });

  it("rateia imposto por item, variação e acumula chaves", async () => {
    const service = createService(histories);
    const result = await service.sumTaxesByItem([{
      marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", totalAmount: 100,
      dateCreated: new Date("2026-08-01T00:00:00.000Z"),
      orderItems: [
        { itemId: "MLB1", variationId: "V1", unitPrice: 60, quantity: 1 },
        { itemId: "MLB2", unitPrice: 20, quantity: 2 },
      ],
    }, {
      marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE", totalAmount: 50,
      dateCreated: new Date("2026-08-01T00:00:00.000Z"),
      orderItems: [{ itemId: "MLB1", variationId: "V1", unitPrice: 50 }],
    }] as never);
    assert.equal([...result.values()].reduce((sum, value) => sum + value, 0), 15);
    assert.equal(result.size, 2);
  });

  it("ignora pedidos e itens sem base alocável ou identidade", async () => {
    const service = createService(histories);
    assert.equal((await service.sumTaxesByItem([
      { marketplaceAccountId: "missing", totalAmount: 100, dateCreated: new Date(), orderItems: [] },
      { marketplaceAccountId: "account-1", totalAmount: 100, dateCreated: new Date(), orderItems: null },
      { marketplaceAccountId: "account-1", totalAmount: 100, dateCreated: new Date(), orderItems: [] },
      { marketplaceAccountId: "account-1", totalAmount: 100, dateCreated: new Date(), orderItems: [{ unitPrice: 0 }] },
      { marketplaceAccountId: "account-1", totalAmount: 100, dateCreated: new Date(), orderItems: [{ unitPrice: 100 }] },
    ] as never)).size, 0);
  });

  it("retorna alíquota atual ou zero para conta ausente", async () => {
    assert.equal(await createService([], 8.5).getCurrentTaxRatePercent("account-1"), 8.5);
    assert.equal(await createService().getCurrentTaxRatePercent("missing"), 0);
    assert.equal(await createService().sumTaxesForOrders([]), 0);
  });
});
