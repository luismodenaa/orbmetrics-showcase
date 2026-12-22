import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareItemDiagnostics } from "@orbmetrics/api/items/queries/item-diagnostics-benchmark";

const candidate = {
  marketplaceAccountId: "account-1",
  categoryId: "category-1",
  availableQty: 1,
  kind: "no_issue" as const,
  visits: 30,
  ordersCount: 3,
  ordersPerVisitPercent: 10,
};

function makePeers(count: number, overrides: Partial<typeof candidate> = {}) {
  return Array.from({ length: count }, () => ({
    ...candidate,
    visits: 100,
    ordersCount: 5,
    ordersPerVisitPercent: 5,
    ...overrides,
  }));
}

describe("referência de diagnóstico por categoria", () => {
  it("não mistura contas ou categorias e exige cobertura, estoque e tráfego", () => {
    const peers = makePeers(19);
    const results = compareItemDiagnostics([
      candidate, ...peers,
      { ...candidate, marketplaceAccountId: "account-2" },
      { ...candidate, categoryId: "category-2" },
      { ...candidate, categoryId: null },
      { ...candidate, availableQty: 0 },
      { ...candidate, kind: "insufficient_data" },
      { ...candidate, visits: 0 },
      { ...candidate, ordersCount: null },
      { ...candidate, ordersPerVisitPercent: null },
    ]);
    assert.equal(results.comparable.size, 0);
    assert.equal(results.opportunities.size, 0);
  });

  it("exclui o próprio anúncio e zeros provisórios da amostra de conversão", () => {
    const recent = makePeers(11, { ordersCount: 0, ordersPerVisitPercent: 0 });
    const valid = makePeers(10);
    const unavailable = compareItemDiagnostics([candidate, ...valid.slice(1), ...recent]);
    assert.equal(unavailable.comparable.has(candidate), false);
    assert.equal(unavailable.opportunities.has(candidate), false);
    const available = compareItemDiagnostics([candidate, ...valid, ...recent]);
    assert.deepEqual(available.opportunities.get(candidate), { maximumVisits: 100, conversionPercentile: 5 });
  });

  it("aceita empate no limite de visitas e exige taxa estritamente acima da referência", () => {
    const peers = makePeers(20);
    const atTrafficLimit = { ...candidate, visits: 100, ordersCount: 10 };
    assert.equal(compareItemDiagnostics([...peers, atTrafficLimit]).opportunities.has(atTrafficLimit), true);
    const tiedRate = { ...atTrafficLimit, ordersCount: 5, ordersPerVisitPercent: 5 };
    const highTraffic = { ...atTrafficLimit, visits: 101 };
    const smallSample = { ...candidate, visits: 29 };
    const fewOrders = { ...candidate, ordersCount: 2, ordersPerVisitPercent: 6.67 };
    const lowConversion = { ...candidate, visits: 400, kind: "low_conversion" as const, ordersPerVisitPercent: 0.75 };
    assert.equal(compareItemDiagnostics([...peers, tiedRate, highTraffic, fewOrders, smallSample, lowConversion]).opportunities.size, 0);
  });
});
