export interface IAdsProfitBreakdown {
  totalRevenue: number;
  productCost: number;
  adSpend: number;
  fees: number | null;
  shipping: number | null;
  accountTax: number | null;
  netProfit: number | null;
  missingCost?: boolean;
}

export function aggregateAdsProfitBreakdown(
  items: IAdsProfitBreakdown[],
): IAdsProfitBreakdown {
  return items.reduce(
    (accumulator, item) => ({
      totalRevenue: accumulator.totalRevenue + item.totalRevenue,
      productCost: accumulator.productCost + item.productCost,
      adSpend: accumulator.adSpend + item.adSpend,
      fees: addAvailable(accumulator.fees, item.fees),
      shipping: addAvailable(accumulator.shipping, item.shipping),
      accountTax: addAvailable(accumulator.accountTax, item.accountTax),
      netProfit: addAvailable(accumulator.netProfit, item.netProfit),
    }),
    {
      totalRevenue: 0,
      productCost: 0,
      adSpend: 0,
      fees: 0,
      shipping: 0,
      accountTax: 0,
      netProfit: 0,
    },
  );
}

function addAvailable(left: number | null, right: number | null): number | null {
  return left === null || right === null ? null : left + right;
}
