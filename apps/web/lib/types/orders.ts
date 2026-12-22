export interface OrderItem {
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
  saleFee: number;
  discountAmount: number;
}

export interface Order {
  id: string;
  externalId: string;
  marketplaceUrl: string | null;
  marketplace: string;
  status: string;
  dateCreated: string;
  dateClosed: string | null;
  totalQty: number;
  totalAmount: number;
  currencyId: string;
  commission: number;
  commissionPct: number;
  costTotal: number;
  accountTaxTotal: number;
  taxesTotal: number;
  shippingCost: number;
  shippingId: string | null;
  shippingGroupSize: number;
  shippingTotalCost: number;
  discount: number;
  discountPct: number;
  repasse: number;
  resultado: number;
  hasAllCostData: boolean;
  items: OrderItem[];
}

export interface OrderListStats {
  confirmedOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  refundedOrders: number;
  grossRevenue: number;
  contributionProfit: number;
  contributionMarginPercent: number;
}

export interface PaginatedOrders {
  orders: Order[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface OrderFilters {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  missingCost?: boolean;
  page?: number;
  limit?: number;
}
