import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aggregateAdsProfitBreakdown } from "./ads-profit-breakdown.ts";

describe("aggregateAdsProfitBreakdown", () => {
  it("soma a composição financeira de todos os anúncios", () => {
    const result = aggregateAdsProfitBreakdown([
      {
        totalRevenue: 150,
        productCost: 45,
        adSpend: 20,
        fees: 15,
        shipping: 8,
        accountTax: 7,
        netProfit: 55,
      },
      {
        totalRevenue: 90,
        productCost: 30,
        adSpend: 12,
        fees: 9,
        shipping: 5,
        accountTax: 4,
        netProfit: 30,
      },
    ]);

    assert.deepEqual(result, {
      totalRevenue: 240,
      productCost: 75,
      adSpend: 32,
      fees: 24,
      shipping: 13,
      accountTax: 11,
      netProfit: 85,
    });
  });

  it("devolve uma composição zerada quando não existem anúncios", () => {
    assert.deepEqual(aggregateAdsProfitBreakdown([]), {
      totalRevenue: 0,
      productCost: 0,
      adSpend: 0,
      fees: 0,
      shipping: 0,
      accountTax: 0,
      netProfit: 0,
    });
  });
});
