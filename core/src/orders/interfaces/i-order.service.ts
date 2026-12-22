import type { Order, Marketplace } from "@prisma/client";
import type { FilterOrdersDto } from "../dto/filter-orders.dto";

// ─── Orders List Types ──────────────────────────────────────────────────────

export interface EnrichedOrderItem {
  id: string | null;
  itemId: string;
  variationId: string | null;
  title: string;
  quantity: number;
  unitPrice: number;
  cost: number | null;
  thumbnail: string | null;
  permalink: string | null;
  listingTypeId: string | null;
  listingTypeLabel: string | null;
  /** Per-unit commission from ML (sale_fee). Total for line = saleFee × quantity */
  saleFee: number;
  /** Total discount for this line */
  discountAmount: number;
}

export interface EnrichedOrder {
  id: string;
  externalId: string;
  /** Direct link to the order in the marketplace, or null if not available */
  marketplaceUrl: string | null;
  marketplace: string;
  status: string;
  dateCreated: string;
  dateClosed: string | null;
  totalQty: number;
  totalAmount: number;
  currencyId: string;
  /** Total commission = Σ(saleFee × qty) per item line */
  commission: number;
  /** commission / totalAmount × 100 */
  commissionPct: number;
  /** Σ(custo efetivo da linha × qty); produtos variáveis usam só a variação. */
  costTotal: number;
  accountTaxTotal: number;
  taxesTotal: number;
  shippingCost: number;
  shippingId: string | null;
  shippingGroupSize: number;
  shippingTotalCost: number;
  /** Σ discountAmount per item line */
  discount: number;
  /** discount / (totalAmount + discount) × 100 */
  discountPct: number;
  /** Marketplace payout when available; otherwise totalAmount - commission - shippingCost */
  repasse: number;
  /** repasse - costTotal - accountTaxTotal */
  resultado: number;
  /** false means some items have no cost configured — resultado is underestimated */
  hasAllCostData: boolean;
  items: EnrichedOrderItem[];
}

export interface PaginatedOrderList {
  orders: EnrichedOrder[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SaleProfitability {
  orderId: string;
  externalId: string;
  marketplaceAccountId: string;
  totalAmount: number;
  marketplaceFees: number;
  productCost: number;
  accountTax: number;
  shippingCost: number;
  contributionAmount: number;
  contributionMarginPercent: number;
  hasAllCostData: boolean;
}

// ─── Interface ──────────────────────────────────────────────────────────────

export interface IOrderService {
  getOrdersByUser(
    userId: string,
    marketplace?: Marketplace,
    limit?: number,
    offset?: number,
  ): Promise<Order[]>;
  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Order[]>;
  findPaginatedForList(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<PaginatedOrderList>;
  getSaleProfitability(
    userId: string,
    marketplaceAccountId: string,
    externalId: string,
  ): Promise<SaleProfitability | null>;
}
