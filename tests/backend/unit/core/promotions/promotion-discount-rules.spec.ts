import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculatePromotionDiscountPercent,
  getMaximumDealPriceForMinimumPromotionDiscount,
  validateMinimumPromotionDiscount,
} from "@orbmetrics/core/promotions/promotion-discount-rules";

describe("PROMO-006 | desconto mínimo de promoção", () => {
  const maximumCases = [
    { originalPrice: 100, maximumDealPrice: 94.99 },
    { originalPrice: 39.9, maximumDealPrice: 37.9 },
    { originalPrice: 199.99, maximumDealPrice: 189.99 },
  ];

  for (const testCase of maximumCases) {
    it(`calcula o maior preço válido para ${testCase.originalPrice}`, () => {
      assert.equal(
        getMaximumDealPriceForMinimumPromotionDiscount(testCase.originalPrice),
        testCase.maximumDealPrice,
      );
    });
  }

  it("exige desconto estritamente maior que 5%", () => {
    assert.deepEqual(validateMinimumPromotionDiscount({
      originalPrice: 100,
      dealPrice: 95,
    }), {
      valid: false,
      maxDealPrice: 94.99,
      discountPercent: 5,
    });

    assert.equal(validateMinimumPromotionDiscount({
      originalPrice: 100,
      dealPrice: 94.99,
    }).valid, true);
  });

  it("não produz percentual para preços sem desconto real", () => {
    assert.equal(calculatePromotionDiscountPercent(0, 10), null);
    assert.equal(calculatePromotionDiscountPercent(100, 0), null);
    assert.equal(calculatePromotionDiscountPercent(100, 100), null);
    assert.equal(calculatePromotionDiscountPercent(100, 101), null);
  });

  it("calcula o percentual sem arredondar antes da validação", () => {
    const result = calculatePromotionDiscountPercent(100, 94.99);
    assert.ok(result !== null && Math.abs(result - 5.01) < 1e-9);
  });
});
