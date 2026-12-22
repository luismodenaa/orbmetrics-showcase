import type { Order, Marketplace } from "@prisma/client";
import type { FilterOrdersDto } from "../dto/filter-orders.dto";

export type { Order };

export interface CreateOrderData {
  externalId: string; // ID externo do marketplace
  marketplaceAccountId: string;
  marketplace: Marketplace;
  userId: string;
  buyerId?: string | number | null;
  buyerNickname?: string | null;
  status: string;
  totalAmount: number;
  taxesAmount?: number;
  shippingCost?: number; // custo de frete alocado nesta order após enriquecimento com /shipments/{id}/costs
  shippingId?: string | null; // ID do envio ML para buscar custo real
  destinationStateCode?: string | null;
  currencyId?: string;
  orderItems: unknown;
  financialDetails?: unknown;
  financialSyncedAt?: Date | null;
  marketplaceFeeAmount?: number;
  sellerDiscountAmount?: number;
  marketplaceDiscountAmount?: number;
  escrowAmount?: number | null;
  dateCreated: Date;
  dateClosed?: Date | null; // data de confirmação do pagamento (date_closed da API ML)
  dateLastUpdated: Date;
}

export interface OrderQueryFilters {
  marketplace?: Marketplace;
  accountIds?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  status?: string;
}

export interface ConfirmedOrderMetricsRow {
  marketplace: Marketplace;
  marketplaceAccountId: string;
  totalAmount: number;
  shippingCost: number;
  dateCreated: Date;
  dateClosed: Date | null;
  orderItems: unknown;
}

export interface MarketplaceFeeEstimateOrderRow {
  totalAmount: number;
  orderItems: unknown;
}

export interface PromotionItemEstimateOrderRow {
  externalId: string;
  totalAmount: number;
  shippingCost: number;
  shippingCostSyncedAt: Date | null;
  orderItems: unknown;
  dateCreated: Date;
  dateClosed: Date | null;
}

export interface ShippingCostState {
  shippingCost: number;
  shippingCostSyncedAt: Date | null;
}

export interface ShippingCostAllocationOrder {
  externalId: string;
  marketplaceAccountId: string;
  shippingId: string;
  totalAmount: number;
  orderItems: unknown;
}

export interface ShippingCostAllocationUpdate {
  externalId: string;
  shippingCost: number;
}

export interface ShippingDestinationUpdate {
  shippingId: string;
  destinationStateCode: string;
}

export interface ShippingGroupLookupInput {
  marketplaceAccountId: string;
  shippingId: string;
}

export interface ShippingGroupSummary {
  marketplaceAccountId: string;
  shippingId: string;
  orderCount: number;
  totalCost: number;
}

export interface ShippingCostBackfillCandidate {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  shippingId: string;
  orderCount: number;
  shipmentTotalCost: number;
  currentDuplicatedCost: number;
}

export interface IOrderRepository {
  upsert(data: CreateOrderData): Promise<Order>;
  updateDestinationStates(
    marketplaceAccountId: string,
    updates: ShippingDestinationUpdate[],
  ): Promise<void>;
  findStatusByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, string>>;
  findShippingCostByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, number>>;
  findShippingCostStateByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, ShippingCostState>>;
  findByUserId(
    userId: string,
    filters?: OrderQueryFilters,
    limit?: number,
    offset?: number,
  ): Promise<Order[]>;
  countByUserId(userId: string, marketplace?: Marketplace): Promise<number>;
  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Order[]>;
  findByExternalIdForUser(
    userId: string,
    marketplaceAccountId: string,
    externalId: string,
  ): Promise<Order | null>;
  upsertMany(data: CreateOrderData[]): Promise<void>;
  updateShippingCost(marketplaceAccountId: string, externalId: string, shippingCost: number): Promise<void>;
  updateShippingCostAllocations(
    marketplaceAccountId: string,
    allocations: ShippingCostAllocationUpdate[],
  ): Promise<void>;
  findOrdersByShippingIds(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    shippingIds: string[],
  ): Promise<ShippingCostAllocationOrder[]>;
  findShippingGroupSummaries(
    groups: ShippingGroupLookupInput[],
  ): Promise<Map<string, ShippingGroupSummary>>;
  findDuplicatedShippingCostGroupsForBackfill(params: {
    userId?: string;
    marketplaceAccountId?: string;
    syncedBefore?: Date;
    limit?: number;
  }): Promise<ShippingCostBackfillCandidate[]>;
  findEnrichedShippingIds(marketplaceAccountId: string, externalIds: string[]): Promise<Set<string>>;
  findUnenrichedOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    limit: number,
  ): Promise<Array<{ externalId: string; shippingId: string }>>;
  countUnenrichedOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<number>;
  deleteByMarketplaceAccountId(marketplaceAccountId: string): Promise<void>;
  findPaginatedForList(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<{ orders: Order[]; total: number }>;
  findConfirmedOrdersForMetrics(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
    includeRefunded?: boolean,
  ): Promise<ConfirmedOrderMetricsRow[]>;
  findRecentConfirmedOrdersForMarketplaceFeeEstimate(
    userId: string,
    marketplaceAccountId: string,
    from: Date,
    to: Date,
    limit: number,
  ): Promise<MarketplaceFeeEstimateOrderRow[]>;
  findRecentConfirmedOrdersForPromotionItemEstimates(
    marketplaceAccountId: string,
    limit: number,
  ): Promise<PromotionItemEstimateOrderRow[]>;
  sumShippingForMetrics(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
  ): Promise<number>;
  findCreatedDatesForHeatmap(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
  ): Promise<Array<{ dateCreated: Date }>>;
}
