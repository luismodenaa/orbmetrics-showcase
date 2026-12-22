export interface ProductItem {
  id: string;
  externalId: string;
  marketplace: string;
  title: string;
  thumbnail: string | null;
  price: number;
  currencyId: string;
  status: string;
  soldQty: number;
  availableQty: number;
  permalink: string | null;
  sku: string | null;
  cost: number | null;
  hasVariations?: boolean;
  variationCount?: number;
  variationSkusPreview?: string[];
}

export interface ProductVariationEditor {
  externalVariationId: string;
  sku: string | null;
  cost: number | null;
  attributeCombinations: Array<{ valueName?: string | null; name?: string | null }>;
  price: number | null;
}

export interface ProductSkuEditor {
  item: ProductItem;
  variations: ProductVariationEditor[];
}

export interface ProductStats {
  withoutSku: number;
  withoutCost: number;
}

export interface PaginatedProducts {
  items: ProductItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: ProductStats;
}

export type ProductListingStatusFilter = "active" | "paused" | "all";

export interface ProductFilters {
  companyId?: string;
  search?: string;
  minCost?: string;
  maxCost?: string;
  noCost?: boolean;
  /** Situação do anúncio (ex.: ativo ou pausado no marketplace). */
  listingStatus?: ProductListingStatusFilter;
  marketplace?: string;
  marketplaceAccountId?: string;
}

// ── Analytics ──────────────────────────────────────────────────────────────────

export type ItemTag =
  | 'campiao'
  | 'estrela_emergente'
  | 'em_queda_rentavel'
  | 'em_queda_risco'
  | 'estavel'
  | 'vendendo_prejuizo';

export interface ItemAnalyticsRow {
  externalId: string;
  marketplace: string;
  marketplaceAccountId: string;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  revenue: number;
  revenueDelta: number;
  soldQty: number;
  soldQtyDelta: number;
  margin: number;
  marginDelta: number;
  tag: ItemTag;
  fees: number;
  shipping: number;
  cmv: number;
  tax: number;
  adSpend: number;
  profit: number;
  hasCost: boolean;
}

export interface ItemAnalyticsSummary {
  revenue: number;
  revenueDelta: number;
  totalUnits: number;
  unitsDelta: number;
  profit: number;
  profitDelta: number;
  contributionMargin: number;
  contributionMarginDelta: number;
  avgMargin: number;
  avgMarginDelta: number;
}

export interface ItemTagDistribution {
  tag: ItemTag;
  count: number;
  revenueShare: number;
}

export interface ItemAnalyticsInsightsSummary {
  activeListings: number;
  soldListings: number;
  highPerformanceListings: number;
  highPerformanceRevenueShare: number;
}

export interface ItemAnalyticsResult {
  items: ItemAnalyticsRow[];
  total: number;
  page: number;
  totalPages: number;
  summary: ItemAnalyticsSummary;
  tagDistribution: ItemTagDistribution[];
  insights: ItemAnalyticsInsightsSummary;
}

export interface AnalyticsFilters {
  period?: string;
  dateFrom?: string;
  dateTo?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  sku?: string;
  tag?: string;
}
