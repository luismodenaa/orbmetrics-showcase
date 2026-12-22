import type { Marketplace } from "@prisma/client";

export const MCP_SALES_SNAPSHOT_REPOSITORY = Symbol("MCP_SALES_SNAPSHOT_REPOSITORY");

/** Tenant + explicit account scope + inclusive UTC-midnight day keys. */
export interface McpSalesSnapshotScope {
  ownerId: string;
  accountIds: string[];
  dateFrom: Date;
  dateTo: Date;
}

/**
 * One persisted DailyRevenueSnapshot row, restricted to the columns whose meaning and
 * zero-versus-absent semantics the snapshot proves. Money and visits are deliberately absent.
 */
export interface McpDailySalesRow {
  marketplaceAccountId: string;
  date: Date;
  /** All monetary values are BRL (Brazil-only product rule). */
  revenue: number;
  returnedRevenue: number;
  orders: number;
  totalUnits: number;
  cancelledOrders: number;
  returnedOrders: number;
  updatedAt: Date;
}

export interface McpItemQuantityRow {
  marketplaceAccountId: string;
  externalId: string;
  marketplace: Marketplace;
  soldQty: number;
}

export interface McpItemRevenueRow extends McpItemQuantityRow {
  revenue: number;
}

/**
 * Universe-wide state of the persisted cost estimates (ItemSalesCostSnapshot) of a scope. Rows with
 * nothing sold (no revenue and no units) are neutral and not counted. Component counts are NON-NULL
 * counts: `rows - count` rows have that component unknown (null is never a zero).
 */
export interface McpCostUniverse {
  rows: number;
  accountsWithData: number;
  sums: {
    revenue: number;
    fees: number;
    shipping: number;
    accountTax: number;
    estimatedCmv: number;
    contributionProfit: number;
  };
  known: { fees: number; shipping: number; accountTax: number; estimatedCmv: number; contributionProfit: number };
  /** Distinct estimate methods and the window in which the unit costs were read. */
  cmvBases: string[];
  cmvComputedAtFrom: Date | null;
  cmvComputedAtTo: Date | null;
  dataThrough: Date | null;
  updatedAt: Date | null;
}

/**
 * What the persisted cost estimates of a scope say about themselves (one batched read, no Item lookup):
 * counts are NON-NULL counts, so legacy rows with a null estimate, basis or instant stay visible as unknown.
 */
export interface McpCostEstimateWindow {
  rows: number;
  withEstimate: number;
  withBasis: number;
  withComputedAt: number;
  bases: string[];
  computedAtFrom: Date | null;
  computedAtTo: Date | null;
}

export interface McpItemProfitRow extends McpItemQuantityRow {
  revenue: number;
  contributionProfit: number;
}

export interface McpItemSnapshotCoverage {
  accountsWithData: number;
  /** Latest snapshot day with a row, or null when the period has no row at all. */
  dataThrough: Date | null;
  updatedAt: Date | null;
}

export interface McpItemIdentity {
  marketplaceAccountId: string;
  externalId: string;
  title: string;
  sku: string | null;
}

export interface IMcpSalesSnapshotRepository {
  /** Every persisted daily row in scope (at most accounts x days; bounded by the tool limits). */
  findDailyRows(scope: McpSalesSnapshotScope): Promise<McpDailySalesRow[]>;
  /** Global ranking: summed and ordered by the database before `limit` is applied. */
  topItemsByQuantity(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemQuantityRow[]>;
  /** Global revenue ranking: summed and ordered by the database before `limit`; call only after the universe is known. */
  topItemsByRevenue(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemRevenueRow[]>;
  costUniverse(scope: McpSalesSnapshotScope): Promise<McpCostUniverse>;
  /** Method and apuration window of the estimates behind cost-derived values of the effective scope. */
  costEstimateWindow(scope: McpSalesSnapshotScope): Promise<McpCostEstimateWindow>;
  /** Global profit ranking (contribution, no Ads): summed and ordered by the database before `limit`; call only after the universe is known. */
  topItemsByProfit(scope: McpSalesSnapshotScope, limit: number): Promise<McpItemProfitRow[]>;
  itemSnapshotCoverage(scope: McpSalesSnapshotScope): Promise<McpItemSnapshotCoverage>;
  /** Display identification only; never a source of metrics. */
  findItemIdentities(
    ownerId: string,
    items: Array<{ marketplaceAccountId: string; externalId: string }>,
  ): Promise<McpItemIdentity[]>;
}
