export const MINIMUM_PROMOTION_DISCOUNT_PERCENT = 5;
export const MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT = 5.1;

export function roundPromotionMoney(value: number): number {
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

export function getMaximumPromotionDealPrice(
  originalPrice: number,
): number | null {
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    return null;
  }

  const originalCents = Math.round(originalPrice * 100);
  const maxCents =
    Math.ceil(
      originalCents *
        (1 - MINIMUM_PROMOTION_DISCOUNT_PERCENT / 100),
    ) - 1;

  return maxCents > 0 ? roundPromotionMoney(maxCents / 100) : null;
}

export function isPromotionDealPriceAllowed(
  originalPrice: number,
  dealPrice: number,
): boolean {
  const maxDealPrice = getMaximumPromotionDealPrice(originalPrice);
  return maxDealPrice === null || dealPrice <= maxDealPrice;
}

export function applyPromotionDiscount(
  originalPrice: number,
  discountPercent: number,
): number {
  const factor = Math.max(0, 1 - discountPercent / 100);
  const dealPrice = roundPromotionMoney(originalPrice * factor);
  const maxDealPrice = getMaximumPromotionDealPrice(originalPrice);

  if (maxDealPrice !== null && dealPrice > maxDealPrice) {
    return maxDealPrice;
  }

  return dealPrice;
}
