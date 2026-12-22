export const ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT = 5;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculatePromotionDiscountPercent(
  originalPrice: number,
  dealPrice: number,
): number | null {
  if (originalPrice <= 0 || dealPrice <= 0 || dealPrice >= originalPrice) {
    return null;
  }

  return ((originalPrice - dealPrice) / originalPrice) * 100;
}

export function getMaximumDealPriceForMinimumPromotionDiscount(
  originalPrice: number,
): number | null {
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    return null;
  }

  const originalCents = Math.round(originalPrice * 100);
  const maxCents =
    Math.ceil(
      originalCents *
        (1 - ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT / 100),
    ) - 1;

  return maxCents > 0 ? roundMoney(maxCents / 100) : null;
}

export function validateMinimumPromotionDiscount(input: {
  originalPrice: number;
  dealPrice: number;
}): {
  valid: boolean;
  maxDealPrice: number | null;
  discountPercent: number | null;
} {
  const maxDealPrice = getMaximumDealPriceForMinimumPromotionDiscount(
    input.originalPrice,
  );
  const discountPercent = calculatePromotionDiscountPercent(
    input.originalPrice,
    input.dealPrice,
  );

  if (maxDealPrice === null) {
    return { valid: true, maxDealPrice, discountPercent };
  }

  return {
    valid: input.dealPrice <= maxDealPrice,
    maxDealPrice,
    discountPercent,
  };
}
