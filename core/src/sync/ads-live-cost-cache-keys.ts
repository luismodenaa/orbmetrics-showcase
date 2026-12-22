export function adsLiveCostCurrentKey(
  marketplaceAccountId: string,
  sourceDate?: string,
): string {
  return `ads-live-cost:current:${marketplaceAccountId}${sourceDate ? `:${sourceDate}` : ""}`;
}

export function adsLiveCostHistoryKey(
  marketplaceAccountId: string,
  sourceDate?: string,
): string {
  return `ads-live-cost:history:${marketplaceAccountId}${sourceDate ? `:${sourceDate}` : ""}`;
}

export function adsLiveCostSourceDateKey(marketplaceAccountId: string): string {
  return `ads-live-cost:source-date:${marketplaceAccountId}`;
}
