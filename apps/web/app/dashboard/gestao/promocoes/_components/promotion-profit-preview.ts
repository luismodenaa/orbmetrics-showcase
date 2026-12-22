"use client";

export interface PromotionProfitPreview {
  buyerPrice: number;
  realRevenue: number;
  estimatedProceedsAmount: number | null;
  totalDiscountAmount: number;
  sellerDiscountAmount: number | null;
  meliSubsidyAmount: number | null;
  profitAmount: number | null;
  marginPercent: number | null;
  marketplaceFeeAmount: number | null;
  shippingCost: number | null;
  accountTaxAmount: number;
  missingCost: boolean;
  missingMarketplaceFeeEstimate: boolean;
  missingShippingEstimate: boolean;
  missingFinancialEstimate: boolean;
}

export interface PromotionProfitPreviewOptions {
  originalPrice?: number | null;
  sellerPercent?: number | null;
  meliPercent?: number | null;
}

export function calculatePromotionProfitPreview(
  dealPrice: number,
  cost: number | null,
  accountTaxRatePercent: number,
  estimatedMarketplaceFeeRatePercent: number | null,
  estimatedShippingCost: number | null,
  options: PromotionProfitPreviewOptions = {},
): PromotionProfitPreview {
  const normalizedCost = cost ?? 0;
  const originalPrice =
    typeof options.originalPrice === "number" &&
    Number.isFinite(options.originalPrice) &&
    options.originalPrice > 0
      ? options.originalPrice
      : dealPrice;
  const sellerPercent =
    typeof options.sellerPercent === "number" &&
    Number.isFinite(options.sellerPercent)
      ? options.sellerPercent
      : null;
  const meliPercent =
    typeof options.meliPercent === "number" && Number.isFinite(options.meliPercent)
      ? options.meliPercent
      : null;
  const totalDiscountAmount = Math.max(0, originalPrice - dealPrice);
  const sellerDiscountAmount =
    sellerPercent !== null ? originalPrice * (sellerPercent / 100) : null;
  const meliSubsidyAmount =
    meliPercent !== null ? originalPrice * (meliPercent / 100) : null;
  const realRevenue = dealPrice + (meliSubsidyAmount ?? 0);
  const marketplaceFeeAmount =
    estimatedMarketplaceFeeRatePercent !== null
      ? dealPrice * (estimatedMarketplaceFeeRatePercent / 100)
      : null;
  const shippingCost = estimatedShippingCost;
  const accountTaxAmount = dealPrice * (accountTaxRatePercent / 100);
  const estimatedProceedsAmount =
    marketplaceFeeAmount !== null && shippingCost !== null
      ? realRevenue - marketplaceFeeAmount - shippingCost
      : null;
  const missingMarketplaceFeeEstimate = marketplaceFeeAmount === null;
  const missingShippingEstimate = shippingCost === null;
  const missingFinancialEstimate =
    missingMarketplaceFeeEstimate || missingShippingEstimate;
  const canCalculateProfit =
    dealPrice > 0 && estimatedProceedsAmount !== null;
  const profitAmount =
    !canCalculateProfit
      ? null
      : estimatedProceedsAmount - normalizedCost - accountTaxAmount;
  const marginPercent =
    profitAmount !== null && realRevenue > 0
      ? (profitAmount / realRevenue) * 100
      : null;

  return {
    buyerPrice: dealPrice,
    realRevenue,
    estimatedProceedsAmount,
    totalDiscountAmount,
    sellerDiscountAmount,
    meliSubsidyAmount,
    profitAmount,
    marginPercent,
    marketplaceFeeAmount,
    shippingCost,
    accountTaxAmount,
    missingCost: cost === null,
    missingMarketplaceFeeEstimate,
    missingShippingEstimate,
    missingFinancialEstimate,
  };
}

export function calculateDealPriceForTargetMargin(
  cost: number | null,
  targetMarginPercent: number,
  accountTaxRatePercent: number,
  estimatedMarketplaceFeeRatePercent: number | null,
  estimatedShippingCost: number | null,
  options: Pick<PromotionProfitPreviewOptions, "originalPrice" | "meliPercent"> = {},
): number | null {
  if (cost === null || cost <= 0) return null;
  if (
    estimatedMarketplaceFeeRatePercent === null ||
    estimatedShippingCost === null
  ) {
    return null;
  }

  const originalPrice =
    typeof options.originalPrice === "number" &&
    Number.isFinite(options.originalPrice) &&
    options.originalPrice > 0
      ? options.originalPrice
      : 0;
  const meliPercent =
    typeof options.meliPercent === "number" && Number.isFinite(options.meliPercent)
      ? options.meliPercent
      : null;
  const meliSubsidyAmount =
    originalPrice > 0 && meliPercent !== null
      ? originalPrice * (meliPercent / 100)
      : 0;
  const targetMarginRate = targetMarginPercent / 100;
  const denominator =
    1 -
    estimatedMarketplaceFeeRatePercent / 100 -
    accountTaxRatePercent / 100 -
    targetMarginRate;

  if (denominator <= 0) return null;

  const numerator =
    cost + estimatedShippingCost - meliSubsidyAmount * (1 - targetMarginRate);

  return Math.round((Math.max(0, numerator) / denominator) * 100) / 100;
}

export async function fetchAccountTaxRatePercent(
  accountId: string,
): Promise<number> {
  const response = await fetch("/api/marketplace-accounts", {
    cache: "no-store",
  });

  if (!response.ok) {
    return 0;
  }

  const accounts = (await response.json()) as Array<{
    id: string;
    taxRatePercent?: number | null;
  }>;

  const account = accounts.find((entry) => entry.id === accountId);
  return typeof account?.taxRatePercent === "number"
    ? account.taxRatePercent
    : 0;
}
