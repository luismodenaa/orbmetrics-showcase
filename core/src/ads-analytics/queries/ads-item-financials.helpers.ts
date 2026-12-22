import { SnapshotRepository } from "../../snapshots/snapshot.repository";
import { type ItemCostAggregate } from "../../snapshots/interfaces/i-snapshot.repository";
import { Marketplace } from "@prisma/client";

export interface AdsOrderFinancials {
  revenue: number;
  fees: number | null;
  shipping: number | null;
  accountTax: number | null;
}

export interface AdsItemFinancials {
  totalRevenue: number;
  productCost: number;
  adSpend: number;
  fees: number | null;
  shipping: number | null;
  accountTax: number | null;
  netProfit: number | null;
  netMargin: number | null;
  missingCost: boolean;
  missingFinancials: boolean;
}

export function resolveAdsAttributedProductCost(input: {
  units: number;
  dailyCost?: ItemCostAggregate;
  periodCost?: ItemCostAggregate;
}): { productCost: number; hasAllCostData: boolean } {
  if (input.units === 0) {
    return { productCost: 0, hasAllCostData: true };
  }
  const dailyUnitCost = input.dailyCost?.hasAllCostData
    ? input.dailyCost.weightedUnitCost
    : null;
  const periodUnitCost = input.periodCost?.hasAllCostData
    ? input.periodCost.weightedUnitCost
    : null;
  const unitCost = dailyUnitCost ?? periodUnitCost;
  return {
    productCost: unitCost === null ? 0 : unitCost * input.units,
    hasAllCostData: unitCost !== null,
  };
}

export async function loadSnapshotFinancialsByItem(input: {
  userId: string;
  dateFrom: Date;
  dateTo: Date;
  marketplace?: Marketplace;
  accountIds?: string[];
  snapshotRepository: SnapshotRepository;
}): Promise<Map<string, AdsOrderFinancials>> {
  const rows = await input.snapshotRepository.getItemSalesFinancialAggregates(
    input.userId,
    {
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      marketplace: input.marketplace,
      accountIds: input.accountIds,
    },
  );
  return new Map(
    [...rows].map(([key, row]) => [
      key,
      {
        revenue: row.revenue,
        fees: row.marketplaceFees,
        shipping: row.shippingCost,
        accountTax: row.accountTax,
      },
    ]),
  );
}

export function calculateAdsItemFinancials(input: {
  marketplace?: Marketplace;
  adRevenue: number;
  /** Mantido na assinatura para compatibilidade; não entra no Lucro/Margem. */
  organicRevenue: number;
  adSpend: number;
  unitsAds: number;
  /** Mantido na assinatura para compatibilidade; não entra no CMV do Lucro Ads. */
  unitsOrganic: number;
  unitCost: number | null;
  /** CMV já ponderado pela composição diária das variações vendidas. */
  resolvedProductCost?: number;
  hasAllCostData?: boolean;
  orderFinancials?: AdsOrderFinancials;
}): AdsItemFinancials {
  // Análise de mídia paga: Lucro/Margem refletem apenas desempenho Ads.
  const totalRevenue = input.adRevenue;
  const totalUnits = input.unitsAds;
  const missingCost =
    input.hasAllCostData === false ||
    (input.resolvedProductCost === undefined &&
      input.unitCost === null &&
      totalUnits > 0);
  const productCost =
    input.resolvedProductCost ??
    (input.unitCost !== null ? input.unitCost * totalUnits : 0);

  const orderFinancials = input.orderFinancials;
  const ratio =
    orderFinancials && orderFinancials.revenue > 0
      ? Math.min(1, totalRevenue / orderFinancials.revenue)
      : 0;
  const feesValue = orderFinancials?.fees;
  const shippingValue = orderFinancials?.shipping;
  const accountTaxValue = orderFinancials?.accountTax;
  const canEstimateWithoutShipping = input.marketplace === Marketplace.SHOPEE;
  const missingFinancials =
    feesValue == null ||
    (!canEstimateWithoutShipping && shippingValue == null) ||
    accountTaxValue == null;
  const fees = feesValue == null ? null : feesValue * ratio;
  const shipping = shippingValue == null ? null : shippingValue * ratio;
  const shippingForProfit = shipping ?? (canEstimateWithoutShipping ? 0 : null);
  const accountTax = accountTaxValue == null ? null : accountTaxValue * ratio;
  const netProfit =
    missingCost ||
    missingFinancials ||
    fees === null ||
    shippingForProfit === null ||
    accountTax === null
      ? null
      : totalRevenue -
        productCost -
        input.adSpend -
        fees -
        shippingForProfit -
        accountTax;
  const netMargin =
    netProfit !== null && totalRevenue > 0
      ? (netProfit / totalRevenue) * 100
      : null;

  return {
    totalRevenue: roundMoney(totalRevenue),
    productCost: roundMoney(productCost),
    adSpend: roundMoney(input.adSpend),
    fees: fees === null ? null : roundMoney(fees),
    shipping: shipping === null ? null : roundMoney(shipping),
    accountTax: accountTax === null ? null : roundMoney(accountTax),
    netProfit: netProfit === null ? null : roundMoney(netProfit),
    netMargin: netMargin !== null ? roundPercent(netMargin) : null,
    missingCost,
    missingFinancials,
  };
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}
