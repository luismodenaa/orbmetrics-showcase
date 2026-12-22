/**
 * The canonical Ads item financials return productCost = 0 together with missingCost = true when a unit cost
 * is unknown or only partly known (the sum of the known days would understate the cost). The legacy dashboard
 * reads the flag; an AI client reads the number, so the MCP never exposes that zero: an unknown or partial
 * cost is null, while a proven zero cost (missingCost false) stays 0.
 */
export function projectAdsItemCost<T extends { productCost: number; missingCost: boolean }>(
  row: T,
): Omit<T, "productCost"> & { productCost: number | null } {
  return { ...row, productCost: row.missingCost ? null : row.productCost };
}
