export interface AdsOverviewKpiInput {
  adSpend: number;
  adsRevenue: number;
  grossRevenue: number;
  clicks: number;
  prints: number;
  unitsAds: number;
  unitsOrganic: number | null;
  sov: number | null;
}

export interface AdsOverviewKpiResult {
  adSpend: number;
  totalAmount: number;
  grossRevenue: number;
  roas: number;
  acos: number;
  tacos: number | null;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  unitsAds: number;
  unitsOrganic: number;
  unitsTotal: number | null;
  conversionRate: number;
  cacAds: number | null;
  cacTotal: number | null;
  sov: number | null;
}

export function buildAdsOverviewKpis(
  input: AdsOverviewKpiInput,
): AdsOverviewKpiResult {
  const unitsTotal = input.unitsOrganic === null
    ? null
    : input.unitsAds + input.unitsOrganic;

  return {
    adSpend: input.adSpend,
    totalAmount: input.adsRevenue,
    grossRevenue: input.grossRevenue,
    roas: input.adSpend > 0 ? input.adsRevenue / input.adSpend : 0,
    acos: input.adsRevenue > 0 ? (input.adSpend / input.adsRevenue) * 100 : 0,
    tacos:
      input.grossRevenue > 0
        ? (input.adSpend / input.grossRevenue) * 100
        : null,
    clicks: input.clicks,
    prints: input.prints,
    ctr: input.prints > 0 ? input.clicks / input.prints : 0,
    cpc: input.clicks > 0 ? input.adSpend / input.clicks : 0,
    unitsAds: input.unitsAds,
    unitsOrganic: input.unitsOrganic,
    unitsTotal,
    conversionRate:
      input.clicks > 0 ? (input.unitsAds / input.clicks) * 100 : 0,
    cacAds: input.unitsAds > 0 ? input.adSpend / input.unitsAds : null,
    cacTotal: unitsTotal !== null && unitsTotal > 0
      ? input.adSpend / unitsTotal
      : null,
    sov: input.sov === null ? null : normalizeSovPercent(input.sov),
  };
}

export function normalizeSovPercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value <= 1 ? value * 100 : value;
}
