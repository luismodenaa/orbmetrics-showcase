/**
 * Canonical profit arithmetic shared by the dashboard queries, the snapshot materializer and the
 * customer MCP. The operand order is part of the contract (floating-point parity with the dashboard).
 */

/** Lucro após contribuição = receita − taxas − fretes − CMV − imposto (sem Ads). */
export function contributionProfit(
  revenue: number,
  fees: number,
  shipping: number,
  cmv: number,
  accountTax: number,
): number {
  return revenue - fees - shipping - cmv - accountTax;
}

/** Lucro após Ads = receita − taxas − fretes − CMV − Ads − imposto. */
export function profitAfterAds(
  revenue: number,
  fees: number,
  shipping: number,
  cmv: number,
  adSpend: number,
  accountTax: number,
): number {
  return revenue - fees - shipping - cmv - adSpend - accountTax;
}

/** Margem % sobre a receita; 0 sem receita (convenção do dashboard). */
export function marginPercent(profit: number, revenue: number): number {
  return revenue > 0 ? (profit / revenue) * 100 : 0;
}

/**
 * Same formula with unknown components: any null component makes the profit unknown (null),
 * a missing cost is never read as zero.
 */
export function contributionProfitOrNull(
  revenue: number,
  fees: number | null,
  shipping: number | null,
  cmv: number | null,
  accountTax: number | null,
): number | null {
  if (fees === null || shipping === null || cmv === null || accountTax === null) {
    return null;
  }
  return contributionProfit(revenue, fees, shipping, cmv, accountTax);
}
